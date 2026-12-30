import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { StrKey } from '@stellar/stellar-sdk';
import { AccountNotFoundError, HorizonError } from '../core/horizon.js';
import { buildStatement, type StatementDeps, type StatementRequest } from '../core/statement.js';
import { CURRENCIES, type Currency } from '../core/types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 10_000;
const MAX_OWN_ADDRESSES = 20;

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const day = (date: Date) => date.toISOString().slice(0, 10);

function parseDay(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RequestError(`"${name}" must be a date like 2026-01-31.`);
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || day(date) !== value) {
    throw new RequestError(`"${name}" is not a real date.`);
  }
  return value;
}

function parseAddress(value: unknown): string {
  if (typeof value === 'string' && value.startsWith('S')) {
    throw new RequestError(
      'That looks like a secret key. Never share it. Paste the public address, which starts with G.',
    );
  }
  if (typeof value !== 'string' || !StrKey.isValidEd25519PublicKey(value)) {
    throw new RequestError('Enter a Stellar public address, 56 characters starting with G.');
  }
  return value;
}

export function parseRequest(body: unknown, now: Date): StatementRequest {
  if (typeof body !== 'object' || body === null) throw new RequestError('Send a JSON object.');
  const input = body as Record<string, unknown>;

  const currency = (input.currency ?? 'usd') as Currency;
  if (!CURRENCIES.includes(currency)) {
    throw new RequestError(`"currency" must be one of: ${CURRENCIES.join(', ')}.`);
  }
  const earliest = day(new Date(now.getTime() - 365 * DAY_MS));
  const to = input.to === undefined ? day(now) : parseDay(input.to, 'to');
  const from = input.from === undefined ? earliest : parseDay(input.from, 'from');
  if (from > to) throw new RequestError('"from" must not be after "to".');
  if (from < earliest) {
    throw new RequestError(`Statements cover the last 12 months, from ${earliest}.`);
  }

  const own = input.ownAddresses ?? [];
  if (!Array.isArray(own) || own.length > MAX_OWN_ADDRESSES) {
    throw new RequestError(`"ownAddresses" must be a list of at most ${MAX_OWN_ADDRESSES}.`);
  }
  return {
    address: parseAddress(input.address),
    currency,
    from,
    to,
    ownAddresses: own.map(parseAddress),
  };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new RequestError('Request is too large.', 413);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError('Send valid JSON.');
  }
}

export interface AppOptions extends StatementDeps {
  allowedOrigin?: string;
  requestsPerMinute?: number;
  /** Header in which the host puts the visitor's address, such as `cf-connecting-ip`. */
  clientIpHeader?: string;
}

export function createApp(options: AppOptions) {
  const limit = options.requestsPerMinute ?? 10;
  const origin = options.allowedOrigin ?? '*';
  const ipHeader = options.clientIpHeader?.toLowerCase();
  const now = options.now ?? (() => new Date());
  let window = 0;
  let counts = new Map<string, number>();

  function overLimit(client: string): boolean {
    const current = Math.floor(now().getTime() / 60_000);
    if (current !== window) {
      window = current;
      counts = new Map();
    }
    const count = (counts.get(client) ?? 0) + 1;
    counts.set(client, count);
    return count > limit;
  }

  function send(response: ServerResponse, status: number, body?: unknown): void {
    response.writeHead(status, {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.end(body === undefined ? '' : JSON.stringify(body));
  }

  /** Who the rate limit counts against. */
  function clientOf(request: IncomingMessage): string {
    const named = ipHeader ? request.headers[ipHeader]?.toString() : undefined;
    // Behind a single proxy the client is the last address it appended.
    const forwarded = request.headers['x-forwarded-for']?.toString().split(',').at(-1)?.trim();
    return named || forwarded || request.socket.remoteAddress || '';
  }

  // Nothing about a request is logged or stored: an address plus income is sensitive.
  return createServer(async (request, response) => {
    try {
      if (request.method === 'OPTIONS') return send(response, 204);
      if (request.method === 'GET' && request.url === '/health') {
        return send(response, 200, { ok: true });
      }
      if (request.method === 'POST' && request.url === '/statement') {
        if (overLimit(clientOf(request))) {
          return send(response, 429, { error: 'Too many requests. Wait a minute.' });
        }
        const parsed = parseRequest(await readJson(request), now());
        return send(response, 200, await buildStatement(parsed, options));
      }
      return send(response, 404, { error: 'Not found.' });
    } catch (error) {
      if (error instanceof RequestError) {
        return send(response, error.status, { error: error.message });
      }
      if (error instanceof AccountNotFoundError) {
        return send(response, 404, { error: error.message });
      }
      if (error instanceof HorizonError) {
        return send(response, 502, { error: 'Stellar Horizon is not responding. Try again soon.' });
      }
      console.error('Unexpected error:', error instanceof Error ? error.name : typeof error);
      return send(response, 500, { error: 'Something went wrong.' });
    }
  });
}

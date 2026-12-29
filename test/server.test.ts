import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, parseRequest } from '../src/server/app.js';
import { credit, ME, operation, PAYER } from './helpers.js';

const now = new Date('2026-12-29T12:00:00Z');

describe('request checks', () => {
  it('defaults to the last 12 months in US dollars', () => {
    expect(parseRequest({ address: ME }, now)).toMatchObject({
      currency: 'usd',
      from: '2025-12-29',
      to: '2026-12-29',
    });
  });

  it('rejects a secret key without repeating it', () => {
    const secret = `S${'A'.repeat(55)}`;
    let message = '';
    try {
      parseRequest({ address: secret }, now);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('secret key');
    expect(message).not.toContain(secret);
  });

  it.each([
    { address: 'GABC' },
    { address: ME, currency: 'xyz' },
    { address: ME, from: '2026-02-30' },
    { address: ME, from: '2024-01-01' },
    { address: ME, from: '2026-06-02', to: '2026-06-01' },
    { address: ME, ownAddresses: ['nope'] },
  ])('rejects %o', (body) => {
    expect(() => parseRequest(body, now)).toThrow();
  });
});

describe('API', () => {
  const app = createApp({
    now: () => now,
    requestsPerMinute: 3,
    history: {
      fetchHistory: async () => ({
        operations: [operation()],
        effects: [credit()],
        truncated: false,
      }),
    },
    prices: { dailyPrices: async () => new Map([['2026-12-01', 1.5]]) },
  });
  let url = '';

  beforeAll(async () => {
    await new Promise<void>((resolve) => app.listen(0, resolve));
    url = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  });
  afterAll(() => void app.close());

  const post = (body: unknown) =>
    fetch(`${url}/statement`, { method: 'POST', body: JSON.stringify(body) });

  it('builds a statement, then limits how often one client can ask', async () => {
    const response = await post({ address: ME });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const statement = await response.json();
    expect(statement.entries[0]).toMatchObject({
      label: 'income',
      value: 150,
      counterparty: PAYER,
    });
    expect(statement.totals).toEqual({ income: 150, incomeWithoutPrice: 0 });

    expect((await post({ address: 'no' })).status).toBe(400);
    expect((await post({ address: ME })).status).toBe(200);
    expect((await post({ address: ME })).status).toBe(429);
  });
});

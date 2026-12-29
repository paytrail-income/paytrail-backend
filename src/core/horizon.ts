import type { HorizonEffect, HorizonOperation } from './types.js';

export interface History {
  operations: HorizonOperation[];
  effects: HorizonEffect[];
  /** True when the page limit was hit before reaching the start date. */
  truncated: boolean;
}

export interface HistorySource {
  fetchHistory(address: string, since: Date): Promise<History>;
}

interface Page<T> {
  _embedded: { records: T[] };
  _links: { next: { href: string } };
}

export class AccountNotFoundError extends Error {
  constructor() {
    super('That address does not exist on this network.');
  }
}

export class HorizonError extends Error {}

export interface HorizonOptions {
  url?: string;
  /** Pages of 200 records to read per endpoint before giving up. */
  maxPages?: number;
  fetch?: typeof fetch;
  retryDelayMs?: number;
}

export function horizonSource(options: HorizonOptions = {}): HistorySource {
  const base = (options.url ?? 'https://horizon.stellar.org').replace(/\/$/, '');
  const maxPages = options.maxPages ?? 50;
  const doFetch = options.fetch ?? fetch;
  const retryDelayMs = options.retryDelayMs ?? 1000;

  async function getPage<T>(url: string): Promise<Page<T>> {
    for (let attempt = 0; ; attempt++) {
      const response = await doFetch(url, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) return (await response.json()) as Page<T>;
      if (response.status === 404) throw new AccountNotFoundError();
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === 3) {
        throw new HorizonError(`Horizon returned ${response.status}.`);
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** attempt));
    }
  }

  /** Reads newest first and stops at the first record older than `since`. */
  async function readBack<T extends { created_at: string }>(
    path: string,
    since: Date,
  ): Promise<{ records: T[]; truncated: boolean }> {
    const records: T[] = [];
    let url = `${base}${path}`;
    for (let page = 0; page < maxPages; page++) {
      const body = await getPage<T>(url);
      for (const record of body._embedded.records) {
        if (new Date(record.created_at) < since) return { records, truncated: false };
        records.push(record);
      }
      if (body._embedded.records.length < 200) return { records, truncated: false };
      url = body._links.next.href;
    }
    return { records, truncated: true };
  }

  return {
    async fetchHistory(address, since) {
      const account = `/accounts/${encodeURIComponent(address)}`;
      const operations = await readBack<HorizonOperation>(
        `${account}/operations?order=desc&limit=200&join=transactions&include_failed=true`,
        since,
      );
      const effects = await readBack<HorizonEffect>(
        `${account}/effects?order=desc&limit=200`,
        since,
      );
      return {
        operations: operations.records,
        effects: effects.records,
        truncated: operations.truncated || effects.truncated,
      };
    },
  };
}

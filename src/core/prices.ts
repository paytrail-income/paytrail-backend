import { assetKey } from './movements.js';
import type { Asset, Currency } from './types.js';

/**
 * CoinGecko ids by asset. Matched on code AND issuer, because anyone can issue
 * a token called USDC. An asset that is not listed gets "no price found".
 */
export const COIN_IDS: Readonly<Record<string, string>> = {
  XLM: 'stellar',
  'USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN': 'usd-coin',
  'EURC:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2': 'euro-coin',
  'AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA': 'aquarius',
};

export function coinIdFor(asset: Asset): string | undefined {
  return COIN_IDS[assetKey(asset)];
}

/** Day (YYYY-MM-DD, UTC) to the price of one unit. */
export type DailyPrices = ReadonlyMap<string, number>;

export interface PriceSource {
  dailyPrices(coinId: string, currency: Currency, from: Date, to: Date): Promise<DailyPrices>;
}

export interface CoinGeckoOptions {
  /** A free Demo key. Optional, but without one the rate limit is very low. */
  apiKey?: string;
  fetch?: typeof fetch;
  now?: () => number;
}

/**
 * CoinGecko's terms ask that cached data be refreshed at least every 24 hours
 * and do not allow keeping an archive, so prices are only held in memory briefly.
 */
const CACHE_MS = 12 * 60 * 60 * 1000;
const FREE_HISTORY_MS = 364 * 24 * 60 * 60 * 1000;

export function coinGeckoSource(options: CoinGeckoOptions = {}): PriceSource {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { at: number; prices: Promise<DailyPrices> }>();

  async function load(coinId: string, currency: Currency): Promise<DailyPrices> {
    const end = Math.floor(now() / 1000);
    const start = Math.floor((now() - FREE_HISTORY_MS) / 1000);
    const url =
      `https://api.coingecko.com/api/v3/coins/${coinId}/market_chart/range` +
      `?vs_currency=${currency}&from=${start}&to=${end}`;
    const headers: Record<string, string> = options.apiKey
      ? { 'x-cg-demo-api-key': options.apiKey }
      : {};
    const response = await doFetch(url, { headers, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`CoinGecko returned ${response.status}.`);
    const body = (await response.json()) as { prices: [number, number][] };
    const prices = new Map<string, number>();
    // Points arrive oldest first. Keep the first of each day, the one nearest 00:00 UTC.
    for (const [time, price] of body.prices) {
      const day = new Date(time).toISOString().slice(0, 10);
      if (!prices.has(day)) prices.set(day, price);
    }
    return prices;
  }

  return {
    async dailyPrices(coinId, currency) {
      // The whole free year is fetched once, so every date range shares it.
      const key = `${coinId}/${currency}`;
      const hit = cache.get(key);
      if (hit && now() - hit.at < CACHE_MS) return hit.prices;
      const prices = load(coinId, currency);
      cache.set(key, { at: now(), prices });
      prices.catch(() => cache.delete(key));
      return prices;
    },
  };
}

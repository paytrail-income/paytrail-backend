import type { HistorySource } from './horizon.js';
import { labelMovements } from './labels.js';
import { toMovements } from './movements.js';
import { coinIdFor, type DailyPrices, type PriceSource } from './prices.js';
import type { Currency, Statement, StatementEntry } from './types.js';

export interface StatementRequest {
  address: string;
  currency: Currency;
  /** Inclusive days, YYYY-MM-DD, UTC. */
  from: string;
  to: string;
  ownAddresses?: string[];
}

export interface StatementDeps {
  history: HistorySource;
  prices: PriceSource;
  receiptsContractId?: string;
  now?: () => Date;
}

export async function buildStatement(
  request: StatementRequest,
  deps: StatementDeps,
): Promise<Statement> {
  const { address, currency, from, to } = request;
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T23:59:59.999Z`);
  const history = await deps.history.fetchHistory(address, start);

  // Label before cutting to the end date: the rules need to see what came before.
  const labelled = labelMovements(
    toMovements(address, history.operations, history.effects, deps.receiptsContractId),
    {
      address,
      ownAddresses: new Set(request.ownAddresses ?? []),
      isPriced: (m) => coinIdFor(m.asset) !== undefined,
    },
  ).filter((m) => {
    const date = new Date(m.date);
    return date >= start && date <= end;
  });

  const warnings: string[] = [];
  if (history.truncated) {
    warnings.push(
      'This account has too much activity to read in full. The statement is INCOMPLETE: older payments in the range are missing.',
    );
  }

  const priceTables = new Map<string, DailyPrices>();
  const coinIds = new Set(labelled.map((m) => coinIdFor(m.asset)).filter((id) => id !== undefined));
  for (const coinId of coinIds) {
    try {
      priceTables.set(coinId, await deps.prices.dailyPrices(coinId, currency, start, end));
    } catch {
      warnings.push(`Prices for ${coinId} could not be loaded. Try again in a few minutes.`);
    }
  }

  const entries: StatementEntry[] = labelled.map((m) => {
    const coinId = coinIdFor(m.asset);
    const price = (coinId && priceTables.get(coinId)?.get(m.date.slice(0, 10))) || null;
    return { ...m, price, value: price === null ? null : Number(m.amount) * price };
  });

  const income = entries.filter((e) => e.label === 'income');
  return {
    address,
    currency,
    from,
    to,
    generatedAt: (deps.now?.() ?? new Date()).toISOString(),
    entries,
    totals: {
      income: income.reduce((sum, e) => sum + (e.value ?? 0), 0),
      incomeWithoutPrice: income.filter((e) => e.value === null).length,
    },
    warnings,
  };
}

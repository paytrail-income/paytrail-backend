import { describe, expect, it } from 'vitest';
import { fromStroops, toStroops } from '../src/core/amount.js';
import { horizonSource } from '../src/core/horizon.js';
import { labelMovements } from '../src/core/labels.js';
import { toMovements } from '../src/core/movements.js';
import { coinGeckoSource, coinIdFor } from '../src/core/prices.js';
import { readReceipt } from '../src/core/receipts.js';
import {
  account,
  contract,
  credit,
  ME,
  movement,
  operation,
  PAYER,
  payParameters,
  USDC,
} from './helpers.js';

describe('amounts', () => {
  it('keeps all seven decimal places', () => {
    expect(toStroops('922337203685.4775807')).toBe(9223372036854775807n);
    expect(fromStroops(toStroops('0.0000001'))).toBe('0.0000001');
    expect(fromStroops(-15_000_000n)).toBe('-1.5000000');
  });

  it('rejects anything that is not an amount', () => {
    expect(() => toStroops('1e5')).toThrow();
  });
});

describe('labels', () => {
  const context = { address: ME, ownAddresses: new Set<string>(), isPriced: () => true };
  const labelOf = (...movements: ReturnType<typeof movement>[]) =>
    labelMovements(movements, context)[0]!.label;

  it('marks money received as income and money sent as other', () => {
    expect(labelOf(movement())).toBe('income');
    expect(labelOf(movement({ direction: 'out' }))).toBe('other');
  });

  it('marks fees', () => {
    expect(labelOf(movement({ isFee: true, direction: 'out' }))).toBe('fee');
  });

  it('marks both sides of a swap', () => {
    const rows = labelMovements(
      [
        movement({ direction: 'out', asset: { code: 'XLM', issuer: null } }),
        movement({ id: '1-1' }),
      ],
      context,
    );
    expect(rows.map((r) => r.label)).toEqual(['swap', 'swap']);
  });

  it('marks payments between the user’s own addresses as transfers', () => {
    const own = { ...context, ownAddresses: new Set([PAYER]) };
    expect(labelMovements([movement()], own)[0]!.label).toBe('transfer');
  });

  it('does not call spam, unpriced tokens or a new account’s funding income', () => {
    const xlm = { code: 'XLM', issuer: null };
    expect(labelOf(movement({ asset: xlm, amount: '0.0000100' }))).toBe('other');
    expect(labelOf(movement({ operationType: 'create_account' }))).toBe('other');
    const unpriced = { ...context, isPriced: () => false };
    expect(labelMovements([movement()], unpriced)[0]!.label).toBe('other');
  });

  it('does not count money returned by a contract the account paid into', () => {
    const pool = contract('pool');
    const rows = labelMovements(
      [
        movement({ counterparty: pool }),
        movement({ id: '0', txHash: 'bb', direction: 'out', counterparty: pool }),
      ],
      context,
    );
    expect(rows[0]!.label).toBe('other');
  });
});

describe('movements', () => {
  it('charges one fee per transaction, also for failed ones', () => {
    const tx = { fee_account: ME, fee_charged: '1234' };
    const rows = toMovements(
      ME,
      [
        operation({ transaction: tx, transaction_successful: false }),
        operation({ id: '2', transaction: tx, transaction_successful: false }),
      ],
      [],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ isFee: true, amount: '0.0001234' });
  });

  it('does not count the trades inside the account’s own path payment twice', () => {
    const path = operation({ type: 'path_payment_strict_send', source_account: ME, from: ME });
    const trade = credit({
      type: 'trade',
      paging_token: '1-3',
      sold_asset_type: 'native',
      sold_amount: '5.0000000',
      bought_asset_type: 'credit_alphanum4',
      bought_asset_code: 'USDC',
      bought_amount: '1.0000000',
    });
    expect(toMovements(ME, [path], [trade])).toHaveLength(0);
  });

  it('records both sides when someone else fills the account’s offer', () => {
    const trade = credit({
      type: 'trade',
      paging_token: '9-1',
      sold_asset_type: 'native',
      sold_amount: '5.0000000',
      bought_asset_type: 'credit_alphanum4',
      bought_asset_code: 'USDC',
      bought_amount: '1.0000000',
    });
    const rows = toMovements(ME, [], [trade]);
    expect(rows.map((r) => `${r.direction} ${r.asset.code}`).sort()).toEqual([
      'in USDC',
      'out XLM',
    ]);
  });
});

describe('receipts', () => {
  const receipts = contract('receipts');
  const call = operation({
    type: 'invoke_host_function',
    parameters: payParameters(receipts, PAYER, ME, 'Logo design'),
  });

  it('reads the reason from a call to the receipts contract', () => {
    expect(readReceipt(call, receipts)).toEqual({ from: PAYER, to: ME, reason: 'Logo design' });
  });

  it('ignores other contracts and failed calls', () => {
    expect(readReceipt(call, contract('other'))).toBeNull();
    expect(readReceipt({ ...call, transaction_successful: false }, receipts)).toBeNull();
    expect(readReceipt(call, undefined)).toBeNull();
  });

  it('attaches the receipt to the payment', () => {
    const rows = toMovements(ME, [call], [credit()], receipts);
    expect(rows[0]!.receipt?.reason).toBe('Logo design');
  });
});

describe('prices', () => {
  it('knows an asset by code and issuer, never by code alone', () => {
    expect(coinIdFor(USDC)).toBe('usd-coin');
    expect(coinIdFor({ code: 'USDC', issuer: account('scammer') })).toBeUndefined();
  });

  it('keeps the first price of each day and caches for a while', async () => {
    let calls = 0;
    let time = Date.parse('2026-12-10T00:00:00Z');
    const source = coinGeckoSource({
      now: () => time,
      fetch: async () => {
        calls++;
        return Response.json({
          prices: [
            [Date.parse('2026-12-01T00:00:00Z'), 0.3],
            [Date.parse('2026-12-01T12:00:00Z'), 0.9],
          ],
        });
      },
    });
    const get = () => source.dailyPrices('stellar', 'usd', new Date(time), new Date(time));
    expect((await get()).get('2026-12-01')).toBe(0.3);
    await get();
    expect(calls).toBe(1);
    // CoinGecko's terms require refreshing within 24 hours.
    time += 24 * 60 * 60 * 1000;
    await get();
    expect(calls).toBe(2);
  });
});

describe('Horizon', () => {
  const page = (dates: string[], next: string) =>
    Response.json({
      _embedded: { records: dates.map((created_at) => ({ created_at })) },
      _links: { next: { href: next } },
    });

  it('stops at the start date', async () => {
    const source = horizonSource({
      fetch: async () => page(['2026-12-02T00:00:00Z', '2026-09-01T00:00:00Z'], 'unused'),
    });
    const history = await source.fetchHistory(ME, new Date('2026-12-01T00:00:00Z'));
    expect(history.operations).toHaveLength(1);
    expect(history.truncated).toBe(false);
  });

  it('says so when the page limit cuts the history short', async () => {
    const full = Array.from({ length: 200 }, () => '2026-12-02T00:00:00Z');
    const source = horizonSource({ maxPages: 2, fetch: async () => page(full, 'https://next') });
    const history = await source.fetchHistory(ME, new Date('2026-12-01T00:00:00Z'));
    expect(history.operations).toHaveLength(400);
    expect(history.truncated).toBe(true);
  });

  it('retries when rate limited', async () => {
    let calls = 0;
    const source = horizonSource({
      retryDelayMs: 0,
      fetch: async () => (++calls === 1 ? new Response('', { status: 429 }) : page([], '')),
    });
    await source.fetchHistory(ME, new Date());
    expect(calls).toBe(3);
  });
});

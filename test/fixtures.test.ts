/** Checks against real transaction history saved in fixtures/. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromStroops, toStroops } from '../src/core/amount.js';
import { assetKey, toMovements } from '../src/core/movements.js';
import type { HorizonEffect, HorizonOperation } from '../src/core/types.js';

interface Fixture {
  address: string;
  createdInWindow: boolean;
  balances: {
    asset_type: string;
    asset_code?: string;
    asset_issuer?: string;
    balance: string;
  }[];
  operations: HorizonOperation[];
  effects: HorizonEffect[];
}

const load = (name: string): Fixture =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));

const movementsOf = (fixture: Fixture) =>
  toMovements(fixture.address, fixture.operations, fixture.effects);

describe.each(['new-account-small', 'new-account-busy'])('%s', (name) => {
  const fixture = load(name);

  // The account was created inside the window, so its rows must explain its whole balance.
  it('rows add up to the balance of every asset', () => {
    expect(fixture.createdInWindow).toBe(true);
    const net = new Map<string, bigint>();
    for (const m of movementsOf(fixture)) {
      const sign = m.direction === 'in' ? 1n : -1n;
      const key = assetKey(m.asset);
      net.set(key, (net.get(key) ?? 0n) + sign * toStroops(m.amount));
    }
    for (const b of fixture.balances) {
      if (b.asset_type === 'liquidity_pool_shares') continue;
      const key = b.asset_type === 'native' ? 'XLM' : `${b.asset_code}:${b.asset_issuer}`;
      expect(fromStroops(net.get(key) ?? 0n), key).toBe(b.balance);
      net.delete(key);
    }
    // Assets no longer held must net to zero.
    for (const [key, total] of net) expect(total, key).toBe(0n);
  });
});

describe.each(['new-account-small', 'new-account-busy', 'older-account'])(
  '%s Soroban transfers',
  (name) => {
    const fixture = load(name);

    it('includes every Soroban transfer to or from the account', () => {
      const movements = movementsOf(fixture);
      const changes = fixture.operations
        .filter((op) => op.transaction_successful)
        .flatMap((op) => (op.asset_balance_changes ?? []).map((c) => ({ op, c })))
        .filter(({ c }) => c.to === fixture.address || c.from === fixture.address);
      expect(changes.length).toBeGreaterThan(0);
      for (const { op, c } of changes) {
        const row = movements.find(
          (m) =>
            m.operationId === op.id &&
            !m.isFee &&
            m.direction === (c.to === fixture.address ? 'in' : 'out') &&
            toStroops(m.amount) === toStroops(c.amount),
        );
        expect(row, `operation ${op.id}`).toBeDefined();
        expect(row!.counterparty).toBe(c.to === fixture.address ? c.from : c.to);
      }
    });
  },
);

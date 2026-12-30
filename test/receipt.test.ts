/**
 * Checks a real receipt: one `pay` call on the receipts contract on Stellar testnet,
 * saved in fixtures/testnet-receipt.json. Both accounts are throwaway test accounts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { labelMovements } from '../src/core/labels.js';
import { toMovements } from '../src/core/movements.js';
import type { HorizonEffect, HorizonOperation } from '../src/core/types.js';

const fixture: { contractId: string; operation: HorizonOperation; effects: HorizonEffect[] } =
  JSON.parse(
    readFileSync(new URL('../fixtures/testnet-receipt.json', import.meta.url), 'utf8'),
  );

const change = fixture.operation.asset_balance_changes![0]!;
const payer = change.from!;
const payee = change.to!;
const receipt = { from: payer, to: payee, reason: 'Testnet invoice 001: logo design' };

// Horizon lists each account's own effects, so give each side only its own.
const rowsFor = (address: string, contractId: string | undefined = fixture.contractId) =>
  labelMovements(
    toMovements(
      address,
      [fixture.operation],
      fixture.effects.filter((e) => e.account === address),
      contractId,
    ),
    { address, ownAddresses: new Set(), isPriced: () => true },
  );

describe('a real testnet receipt', () => {
  it('shows the reason to the payee and counts the payment as income', () => {
    const rows = rowsFor(payee);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      direction: 'in',
      amount: '25.0000000',
      counterparty: payer,
      label: 'income',
      labelReason: 'Paid through the receipts contract',
      receipt,
    });
  });

  it('shows the same reason to the payer, with the fee on its own row', () => {
    const rows = rowsFor(payer);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => !r.isFee)).toMatchObject({
      direction: 'out',
      amount: '25.0000000',
      counterparty: payee,
      receipt,
    });
    expect(rows.find((r) => r.isFee)).toMatchObject({ amount: '0.0008666', receipt: null });
  });

  it('reads no reason when a different contract is configured', () => {
    const rows = rowsFor(payee, 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC');
    expect(rows[0]!.receipt).toBeNull();
  });
});

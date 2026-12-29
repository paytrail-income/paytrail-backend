import { toStroops } from './amount.js';
import { assetKey } from './movements.js';
import type { Label, Movement } from './types.js';

/** XLM below this is treated as spam, not income. */
const DUST_XLM = toStroops('0.01');

export interface LabelContext {
  address: string;
  /** Other addresses the user says are theirs. */
  ownAddresses: ReadonlySet<string>;
  /** Assets with a known price source. */
  isPriced: (movement: Movement) => boolean;
}

export interface Labelled {
  label: Label;
  labelReason: string;
}

/** Transactions where one asset left the account and a different one arrived. */
function swapTransactions(movements: Movement[]): Set<string> {
  const sides = new Map<string, { in: Set<string>; out: Set<string> }>();
  for (const m of movements) {
    if (m.isFee || !m.txHash) continue;
    const entry = sides.get(m.txHash) ?? { in: new Set(), out: new Set() };
    entry[m.direction].add(assetKey(m.asset));
    sides.set(m.txHash, entry);
  }
  const swaps = new Set<string>();
  for (const [hash, side] of sides) {
    const exchanged = [...side.in].some((a) => [...side.out].some((b) => a !== b));
    if (exchanged) swaps.add(hash);
  }
  return swaps;
}

export function labelMovements(
  movements: Movement[],
  context: LabelContext,
): (Movement & Labelled)[] {
  const swaps = swapTransactions(movements);
  // Money coming back from a contract the account paid into is probably its own.
  const paidInto = new Set(
    movements
      .filter((m) => m.direction === 'out' && m.counterparty?.startsWith('C'))
      .map((m) => m.counterparty!),
  );

  function decide(m: Movement): Labelled {
    const is = (label: Label, labelReason: string) => ({ label, labelReason });
    if (m.isFee) return is('fee', 'Network fee');
    if (swaps.has(m.txHash) || m.operationType === 'offer_filled') {
      return is('swap', 'One asset was exchanged for another');
    }
    if (m.counterparty === context.address) return is('transfer', 'Sent to yourself');
    if (m.counterparty && context.ownAddresses.has(m.counterparty)) {
      return is('transfer', 'The other side is one of your addresses');
    }
    if (m.direction === 'out') return is('other', 'Money sent');
    if (m.receipt) return is('income', 'Paid through the receipts contract');
    if (m.operationType === 'create_account') {
      return is('other', 'Opening balance of a new account');
    }
    if (m.operationType === 'account_merge') return is('other', 'Another account was closed into this one');
    if (m.operationType.startsWith('liquidity_pool')) return is('other', 'Liquidity pool withdrawal');
    if (m.asset.issuer === null && toStroops(m.amount) < DUST_XLM) {
      return is('other', 'Very small amount, likely spam');
    }
    if (!context.isPriced(m)) return is('other', 'Token without a price source, check it');
    if (m.counterparty && paidInto.has(m.counterparty)) {
      return is('other', 'Returned by a contract you paid into');
    }
    // A contract that mints, such as a bridge, leaves no sender.
    if (m.operationType === 'invoke_host_function' && !m.counterparty) {
      return is('income', 'Issued by a contract such as a bridge, check it is not your own money');
    }
    if (m.counterparty?.startsWith('C')) {
      return is('income', 'Received from a contract, check it is not your own money');
    }
    return is('income', 'Money received');
  }

  return movements.map((m) => ({ ...m, ...decide(m) }));
}

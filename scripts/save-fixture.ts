/**
 * Saves a real account's history for tests, so they run without the network.
 *
 *   npm run fixture -- <name> <address>
 *
 * Only the fields Paytrail reads are kept. Addresses (other than asset issuers)
 * and transaction hashes are replaced, and memos and call arguments are dropped.
 * The amounts are real, so this is not full anonymity: use accounts with care.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { StrKey } from '@stellar/stellar-sdk';
import { horizonSource } from '../src/core/horizon.js';
import type { HorizonEffect, HorizonOperation } from '../src/core/types.js';

const [name, address] = process.argv.slice(2);
if (!name || !address) {
  console.error('Usage: npm run fixture -- <name> <address>');
  process.exit(1);
}

const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
const history = await horizonSource().fetchHistory(address, since);
const account = (await (
  await fetch(`https://horizon.stellar.org/accounts/${address}`)
).json()) as {
  balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[];
};

const digest = (value: string) => createHash('sha256').update(value).digest();
const fakeAddress = (value: string) =>
  value.startsWith('C')
    ? StrKey.encodeContract(digest(value))
    : StrKey.encodeEd25519PublicKey(digest(value));

const issuers = new Set<string>();
JSON.stringify(history, (key, value) => {
  if (key.endsWith('asset_issuer')) issuers.add(value);
  return value;
});

function scrub<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value).replace(/\b[GC][A-Z2-7]{55}\b/g, (found) =>
      issuers.has(found) ? found : fakeAddress(found),
    ),
  ) as T;
}

const hash = (value: string) => digest(value).toString('hex');

const operations: HorizonOperation[] = history.operations.map((op) => ({
  id: op.id,
  type: op.type,
  source_account: op.source_account,
  transaction_hash: hash(op.transaction_hash),
  transaction_successful: op.transaction_successful,
  created_at: op.created_at,
  transaction: op.transaction && {
    fee_account: op.transaction.fee_account,
    fee_charged: op.transaction.fee_charged,
  },
  from: op.from,
  to: op.to,
  funder: op.funder,
  account: op.account,
  into: op.into,
  asset_balance_changes: op.asset_balance_changes?.map(
    ({ asset_type, asset_code, asset_issuer, type, from, to, amount }) => ({
      asset_type,
      asset_code,
      asset_issuer,
      type,
      from,
      to,
      amount,
    }),
  ),
}));

const effects: HorizonEffect[] = history.effects.map((effect) => {
  const { _links, id, ...rest } = effect as HorizonEffect & { _links?: unknown; signer?: unknown };
  delete rest.signer;
  delete (rest as { public_key?: unknown }).public_key;
  delete (rest as { key?: unknown }).key;
  return { id: rest.paging_token, ...rest };
});

mkdirSync('fixtures', { recursive: true });
const fixture = scrub({
  address,
  since: since.toISOString(),
  createdInWindow: history.effects.some((e) => e.type === 'account_created'),
  balances: account.balances,
  operations,
  effects,
});
writeFileSync(`fixtures/${name}.json`, `${JSON.stringify(fixture, null, 1)}\n`);
console.log(`Saved fixtures/${name}.json: ${operations.length} operations, ${effects.length} effects`);

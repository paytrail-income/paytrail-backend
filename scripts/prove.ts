/**
 * Prints 12 months of payments for each address, then checks them against the
 * account's current balances.
 *
 *   npm run prove -- G... G... G...
 *
 * For an account created inside the window, everything in minus everything out
 * must equal the balance it holds today. Any difference means a payment was missed
 * or counted twice.
 */
import { fromStroops, toStroops } from '../src/core/amount.js';
import { horizonSource } from '../src/core/horizon.js';
import { assetKey, toMovements } from '../src/core/movements.js';

const addresses = process.argv.slice(2);
if (!addresses.length) {
  console.error('Usage: npm run prove -- <address> [address...]');
  process.exit(1);
}

const source = horizonSource();
const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
let failed = false;

for (const address of addresses) {
  const history = await source.fetchHistory(address, since);
  const movements = toMovements(address, history.operations, history.effects);
  console.log(`\n=== ${address}: ${movements.length} rows`);
  for (const m of movements) {
    console.log(
      [
        m.date.slice(0, 19),
        m.direction.padEnd(3),
        m.amount.padStart(18),
        m.asset.code.padEnd(8),
        m.operationType.padEnd(28),
        m.txHash.slice(0, 8),
      ].join(' '),
    );
  }

  const createdInWindow = history.effects.some((e) => e.type === 'account_created');
  if (!createdInWindow || history.truncated) {
    console.log('Balance check skipped: the account is older than the window or was cut short.');
    continue;
  }
  const net = new Map<string, bigint>();
  for (const m of movements) {
    const sign = m.direction === 'in' ? 1n : -1n;
    const key = assetKey(m.asset);
    net.set(key, (net.get(key) ?? 0n) + sign * toStroops(m.amount));
  }
  const account = (await (
    await fetch(`https://horizon.stellar.org/accounts/${address}`)
  ).json()) as {
    balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[];
  };
  for (const b of account.balances) {
    if (b.asset_type === 'liquidity_pool_shares') continue;
    const key = b.asset_type === 'native' ? 'XLM' : `${b.asset_code}:${b.asset_issuer}`;
    const expected = toStroops(b.balance);
    const got = net.get(key) ?? 0n;
    net.delete(key);
    failed ||= expected !== got;
    console.log(
      `${expected === got ? 'OK  ' : 'FAIL'} ${key.split(':')[0]}: balance ${b.balance}, rows add up to ${fromStroops(got)}`,
    );
  }
  for (const [key, got] of net) {
    failed ||= got !== 0n;
    console.log(`${got === 0n ? 'OK  ' : 'FAIL'} ${key.split(':')[0]} (no longer held): ${fromStroops(got)}`);
  }
}
process.exit(failed ? 1 : 0);

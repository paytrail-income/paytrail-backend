/** Stellar amounts have 7 decimal places. Work in whole units to avoid float error. */
const SCALE = 10_000_000n;

export function toStroops(amount: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,7}))?$/.exec(amount);
  if (!match) throw new Error(`Not a Stellar amount: ${amount}`);
  const [, sign, whole, fraction = ''] = match;
  const value = BigInt(whole!) * SCALE + BigInt(fraction.padEnd(7, '0'));
  return sign ? -value : value;
}

export function fromStroops(stroops: bigint): string {
  const sign = stroops < 0n ? '-' : '';
  const abs = stroops < 0n ? -stroops : stroops;
  return `${sign}${abs / SCALE}.${(abs % SCALE).toString().padStart(7, '0')}`;
}

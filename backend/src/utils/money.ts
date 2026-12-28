/**
 * Money is text such as "277.50" in the database and the API, and whole paise (a bigint) in calculations.
 * JavaScript numbers are never used for it, because 0.1 + 0.2 is not 0.3.
 */
export function toPaise(amount: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount);
  if (!match) throw new Error('Amount must look like "277.50"');
  const paise = BigInt(match[2]!) * 100n + BigInt((match[3] ?? '').padEnd(2, '0'));
  return match[1] ? -paise : paise;
}

export function toRupees(paise: bigint): string {
  const size = paise < 0n ? -paise : paise;
  return `${paise < 0n ? '-' : ''}${size / 100n}.${String(size % 100n).padStart(2, '0')}`;
}

/** Takes a percentage such as "18.00" of an amount and rounds half a paisa away from zero. */
export function percentOf(paise: bigint, percent: string): bigint {
  const product = paise * toPaise(percent); // percent has two decimals, so it is scaled by 100 as well
  const half = product < 0n ? -5_000n : 5_000n;
  return (product + half) / 10_000n;
}

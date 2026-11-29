export function scaledDecimal(value: unknown, scale: number): bigint {
  if (typeof value !== 'string' && typeof value !== 'number') throw new RangeError('Expected a decimal.');
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match || (match[2]?.length ?? 0) > scale || match[1].length + scale > 18) {
    throw new RangeError('Decimal exceeds supported precision.');
  }
  return BigInt(match[1] + (match[2] ?? '').padEnd(scale, '0'));
}

export function roundHalfUp(value: bigint, divisor: bigint): bigint {
  return (value + divisor / 2n) / divisor;
}

export function centsToSql(cents: bigint): string {
  if (cents < 0n || cents >= 10n ** 18n) throw new RangeError('Amount exceeds supported precision.');
  return formatCents(cents);
}

export function formatCents(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}

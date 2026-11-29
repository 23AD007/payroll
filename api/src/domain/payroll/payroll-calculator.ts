import { requiresWorkItems, type AttendanceStatus } from './attendance-rules.js';
import { roundHalfUp, scaledDecimal } from './money.js';

export function workItemEarnings(rate: string, quantity: unknown): bigint {
  return roundHalfUp(scaledDecimal(rate, 2) * scaledDecimal(quantity, 4), 10000n);
}

export function dailyEarnings(items: { subtotal: bigint; unit: string }[], status: AttendanceStatus): bigint {
  if (!requiresWorkItems(status)) return 0n;
  // Preserve flat-rate half days. Measured quantities already represent actual work.
  const doubledTotal = items.reduce((total, item) =>
    total + item.subtotal * (status === 'Half day' && ['shift', 'day'].includes(item.unit) ? 1n : 2n), 0n);
  return roundHalfUp(doubledTotal, 2n);
}

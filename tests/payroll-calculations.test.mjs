import test from 'node:test';
import assert from 'node:assert/strict';
import { workItemEarnings, dailyEarnings } from '../api/dist/src/domain/payroll/payroll-calculator.js';
import { centsToSql, scaledDecimal } from '../api/dist/src/domain/payroll/money.js';
import { allocatePayment, paymentBalance } from '../api/dist/src/domain/payroll/payment-calculator.js';

test('work-item arithmetic rounds half cents exactly and retains SQL precision', () => {
  assert.equal(workItemEarnings('0.05', '0.1000'), 1n);
  assert.equal(workItemEarnings('9999999999999999.99', '1'), 999999999999999999n);
  assert.throws(() => scaledDecimal('0.00001', 4), RangeError);
  assert.throws(() => centsToSql(1000000000000000000n), RangeError);
});

test('half-day policy scales flat rates once and keeps measured quantities', () => {
  const items = [{ subtotal: 1001n, unit: 'shift' }, { subtotal: 350n, unit: 'hour' }];
  assert.equal(dailyEarnings(items, 'Present'), 1351n);
  assert.equal(dailyEarnings(items, 'Half day'), 851n);
  assert.equal(dailyEarnings(items, 'Absent'), 0n);
  assert.equal(dailyEarnings(items, 'Unpaid leave'), 0n);
  assert.equal(dailyEarnings(items, 'Paid leave'), 1351n);
});

test('allocates payments to oldest balances and reports overpayment explicitly', () => {
  const balances = [{ id: 'old', outstanding: 1200n }, { id: 'new', outstanding: 1000n }];
  assert.deepEqual(allocatePayment(1500n, balances), {
    allocations: [{ id: 'old', amount: 1200n }, { id: 'new', amount: 300n }], unallocated: 0n
  });
  assert.equal(allocatePayment(2300n, balances).unallocated, 100n);
  assert.deepEqual(paymentBalance(1000n, 0n), { outstanding: 1000n, status: 'Unpaid' });
  assert.deepEqual(paymentBalance(1000n, 250n), { outstanding: 750n, status: 'Partially paid' });
  assert.deepEqual(paymentBalance(1000n, 1000n), { outstanding: 0n, status: 'Paid' });
});

# Payroll calculations

| Calculation | Source and function | Inputs, formula and example | Tests |
|---|---|---|---|
| Work-item earnings | api/src/domain/payroll/payroll-calculator.ts, workItemEarnings | Multiply the rate in cents by quantity at four decimal places. Round half up to cents. ₹0.05 × 0.1000 yields ₹0.01. | tests/payroll-calculations.test.mjs |
| Daily earnings | api/src/domain/payroll/payroll-calculator.ts, dailyEarnings | Sum rounded line amounts and apply attendance rules. A half day with ₹10.01 shift pay and ₹3.50 hourly pay yields ₹8.51. | tests/payroll-calculations.test.mjs |
| Currency conversion | api/src/domain/payroll/money.ts, scaledDecimal, roundHalfUp, centsToSql | Convert decimal strings to integers, round using integer division, and serialize cents for SQL. ₹12.50 becomes 1250 cents. | tests/payroll-calculations.test.mjs |
| Period earnings | api/src/index.ts, dispatch, dashboard branch | Sum recorded daily amounts across matching rows in integer cents. ₹12 + ₹13 is ₹25. | SQL integration pending |
| Paid and outstanding wages | api/src/index.ts, dispatch, dashboard branch | Paid equals the sum of unreversed allocations. Outstanding equals saved wages minus paid. ₹25 payable and ₹10 allocated yields ₹15 outstanding. | SQL integration pending |
| Payment allocation | api/src/domain/payroll/payment-calculator.ts, allocatePayment | Apply payment to the earliest positive attendance balance first. ₹15 covers a ₹12 balance and ₹3 of the next balance. Reject a nonzero unallocated remainder. | tests/payroll-calculations.test.mjs |
| Payment status | api/src/domain/payroll/payment-calculator.ts, paymentBalance | Paid if balance is zero, unpaid if nothing was allocated and wages are due, partially paid otherwise. | tests/payroll-calculations.test.mjs |
| Attendance counts and workplace grouping | src/pages/AttendanceReport.tsx, AttendanceReport | Count rows per status and distinct employee IDs per recorded workplace name. | Browser and SQL integration pending |

Rate lookup takes the active rate referenced by the client, checks its inclusive effective dates and snapshots the rate and work type. See resolveRate in api/src/domain/payroll/rate-resolver.ts and recordAttendance in api/src/index.ts. New formula versions should update the persisted policy identifier, add a regression fixture and pass staging comparisons before release. Keep prior attendance snapshots and payments intact.

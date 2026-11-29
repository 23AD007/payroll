# Maintenance reference

| Change | Implemented location | Access and release impact |
|---|---|---|
| Workplace names and availability | Workplaces page | ADMIN UI, immediate |
| Employee identity and barcodes | Employees editor and api/src/index.ts | ADMIN UI for existing fields. Schema and rebuild for new fields |
| Work rate amount, unit or date | Work Types and Rates page | ADMIN UI, new records only |
| Effective rate selection | api/src/domain/payroll/rate-resolver.ts and api/src/index.ts, addRate | API code and redeploy |
| Payroll rates, attendance rules and rounding | api/src/domain/payroll | API code, test policy version and redeploy |
| Paid balance and allocation order | api/src/domain/payroll/payment-calculator.ts and api/src/index.ts | API code and redeploy |
| Dashboard aggregation | api/src/index.ts, dashboard branch and src/pages/AttendanceReport.tsx | API redeploy or web rebuild depending on change |
| Permissions | api/src/index.ts, authorize and dispatch | API redeploy. ADMIN UI for role assignments |
| Mobile flow | StaffPayAttendance.kt, StaffPayApi.kt and StaffPaySyncWorker.kt | Android source change and rebuild |
| Deployment | .github/workflows | GitHub Actions and environment access |

Maintain schema migration order and never edit a migration already applied to an environment. Test quantity precision, payment reversals and prior payroll snapshots after rule changes.

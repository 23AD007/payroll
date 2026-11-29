# StaffPay Azure staging test and acceptance plan

## 1. Environment isolation

Create a separate staging Static Web App, linked staging Function App and staging Azure SQL Database. Use separate Entra app registration callback URLs and separate app settings. Do not point staging at the live AppDeploy service or a production database.

## 2. Technical tests

| Test | Steps | Expected result |
|---|---|---|
| Build | `npm install && npm run build` at repository root | Vite build produces `dist/` and copies `staticwebapp.config.json` |
| API build | `cd api && npm install && npm run build` | Azure Functions v4 TypeScript compiles to `api/dist/` |
| Anonymous request | Open staging app signed out; request `/.auth/me` | Returns null principal; app shows Microsoft sign-in action |
| Entra login | Sign in with allowed tenant account | Callback returns to StaffPay; `/.auth/me` returns a principal |
| Unassigned account | Sign in with a tenant user not in `StaffPay.AppUsers` | App shows no StaffPay role; API returns 403; no payroll data is returned |
| Role lookup | Sign in with ADMIN/MANAGER/PAYROLL/PRODUCTION/VIEWER test users | `GetRoles` returns the matching custom role and API role checks agree with SQL |
| SQL identity | Function App connects using managed identity | No SQL password/connection secret is required; unauthorized identity fails closed |
| Employee | Create unique employee, deactivate and refresh | Employee persists; deactivation does not remove attendance/history |
| Rates | Add a work type, create a current rate and a future rate | Rate history is effective-dated; attendance date selects the correct rate |
| Attendance | Create present, half-day, absent and unpaid-leave entries | Totals match approved rules; duplicate employee/date entry is rejected |
| Rate snapshot | Change a work type rate after an attendance day | Existing attendance line keeps its original rate and total |
| Production | Save several daily output items | Records persist without EmployeeId/AttendanceId |
| Bank details | Save optional last-four details in `EmployeeBankDetails`, then clear them | ADMIN/PAYROLL can view; other roles receive no bank payload; payroll works without bank details |
| Historical Excel | Import a multi-sheet workbook with complete and incomplete rows | Original rows/sheet metadata are retained; incomplete rows are flagged; no live attendance is created |
| Duplicate import | Import the same workbook twice | Second import skips duplicates by row fingerprint |
| AI explainer | Ask a payroll history question with AOAI configured and without AOAI configured | AOAI response is grounded in provided data; missing AOAI config returns deterministic summary |
| User management | Admin grants a role to another Entra email, changes role, disables account | Role lookup and API authorization reflect changes; disabled user is denied |
| Direct Function URL | Attempt unauthenticated request to `*.azurewebsites.net/api/...` | Linked-backend authentication prevents direct anonymous use; test this explicitly |

## 3. Reconciliation tests

For the exported source snapshot and the staging database, compare:

- employees by source `id`/`LegacyId` and `EmployeeCode`;
- rates by source rate `id`, work type, amount, unit and date range;
- attendance by source `id`, employee, date, status and total;
- work lines by attendance source id + work-line index, quantity, snapshot rate, unit and subtotal;
- production by source `id`, date, item, unit and quantity;
- import batches and historical records by LegacyId/fingerprint;
- number of incomplete and review-required historical records.

Review missing employee references and employee-code conflicts before production.

## 4. Acceptance gates

Production cutover requires all of the following:

1. Frontend and Functions builds pass; generate and commit root and API `package-lock.json` files, then use `npm ci` in both CI workflows.
2. Entra sign-in, role-source lookup, API authorization and direct Function URL protection pass.
3. All CRUD workflows pass for the relevant roles.
4. The import is repeatable without creating duplicates.
5. Reconciliation has no unexplained row or amount discrepancies.
6. Bank details are restricted to allowed roles and remain optional.
7. Backup/restore and rollback have been rehearsed.
8. Business owner approves the final snapshot and cutover window.

Do not use the Azure staging build for real payroll until these gates pass.

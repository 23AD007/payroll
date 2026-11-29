# Azure SQL schema and migration plan

## 1. Schema objects

The initial schema is in `database/migrations/001_initial_schema.sql`. It creates these objects in the `StaffPay` schema:

| Object | Purpose | Important relationships / rules |
|---|---|---|
| `AppUsers` | Entra identity allow-list and StaffPay role | Unique normalized email; roles constrained to ADMIN/MANAGER/PAYROLL/PRODUCTION/VIEWER |
| `Employees` | Employee master data | Unique `EmployeeCode`; deactivation preserves history |
| `EmployeeBankDetails` | Optional display-only bank metadata | One-to-one with employee; only account last four digits are stored; absence of a row means no bank details |
| `WorkTypes` | Configurable categories such as Packing or Loading | Unique name; one work type can have multiple rates |
| `WorkRates` | Effective-dated rate history | FK to WorkTypes; amount/unit/date range; old rate snapshots are retained |
| `Attendance` | Daily employee status and total calculated pay | FK to Employees; unique `(EmployeeId, AttendanceDate)` |
| `AttendanceWorkItems` | Per-attendance work line and rate snapshot | FK to Attendance, WorkTypes and optional WorkRates |
| `DailyProduction` | Daily item output totals | No EmployeeId or AttendanceId relationship by design |
| `HistoricalImportBatches` | Source workbook import batch metadata | One batch to many historical rows |
| `HistoricalRecords` | Original and normalized historical Excel row data | JSON validation, completeness status and row fingerprint for idempotency |
| `AuditEvents` | Admin/user-access change and important write audit | Timestamp, actor Entra email/object and action |
| `SchemaMigrations` | Applied schema-version registry | One row per version |
| `vw_PayrollHistory` | Read view joining attendance to employees | Payroll totals remain derived from saved attendance |

The current app does not have a payment-transfer ledger or payroll-finalization workflow. Salary totals are calculated from attendance and work lines. Do not invent payment transactions during migration.

## 2. AppDeploy-to-Azure field mapping

| AppDeploy snapshot collection | Azure SQL destination | Mapping |
|---|---|---|
| `employees[]` | `StaffPay.Employees` | AppDeploy `id` → `LegacyId`; employeeCode/name/department/active; optional bank fields go to `EmployeeBankDetails` (last four digits only) |
| `rates[]` | `StaffPay.WorkTypes` + `StaffPay.WorkRates` | Group by `workTypeId`; preserve rate `id` as `LegacyId`; store amount/unit/effectiveFrom/effectiveTo |
| `attendance[]` | `StaffPay.Attendance` | Resolve old employee id to new EmployeeId; preserve old attendance id as `LegacyId`; store date/status/notes/total |
| `attendance[].workItems[]` | `StaffPay.AttendanceWorkItems` | One row per work line; preserve name/rate/unit/quantity/subtotal as snapshot; link WorkRateId when source rate still exists |
| `production[]` | `StaffPay.DailyProduction` | Date/itemName/unit/quantity/notes; no employee relationship |
| `imports[]` | `StaffPay.HistoricalImportBatches` | Batch name/count/status and legacy id |
| `historicalRecords[]` | `StaffPay.HistoricalRecords` | Preserve raw JSON, normalized JSON, missing fields, status, sheet/row, batch and source metadata |
| AppDeploy local auth users | Not migrated | Create corresponding Entra user allow-list rows after tenant identity is validated |

## 3. Idempotency and preservation

- Employee, work type, rate, attendance, production and import-batch records carry a `LegacyId` from the AppDeploy record. The importer checks this key before inserting and upserts employee and rate master values on repeat runs.
- Historical rows are deduplicated by a SHA-256 fingerprint of source file, worksheet, row number and raw JSON.
- Attendance work lines use a deterministic legacy child key composed from the original attendance id and line index.
- Current attendance is unique by employee/date, so duplicate daily records are rejected by SQL even if an importer bug occurs.
- Historical rows remain history-only; only `POST /api/attendance` creates live attendance/payroll.
- Do not delete AppDeploy data after export. Keep the original service available until the final cutover and rollback window have closed.

## 4. Recommended migration sequence

### Phase A — Prepare staging

1. Create a non-production resource group and Azure SQL Database, Function App and Static Web App.
2. Configure the SQL server's Microsoft Entra administrator.
3. Enable the Function App managed identity and create a SQL database principal for it.
4. Run `001_initial_schema.sql` against the staging database.
5. Grant the Function App identity the least privilege needed for CRUD in `StaffPay`.
6. Configure Entra app registration and Static Web Apps custom Entra provider. Add the exact staging callback URL `https://<staging-host>/.auth/login/aad/callback` to the app registration.
7. Set the Entra app ID/client secret in Static Web App app settings, not in Git.
8. Link the Function App to the Static Web App under **APIs**. Ensure `api_location: ''` in the Static Web Apps deployment workflow.
9. Seed the initial administrator's Entra email with `seed-staging-admin.sql`.

### Phase B — Export source and import staging data

1. Sign in as an AppDeploy administrator.
2. Export the `/api/payroll` snapshot using `scripts/export-appdeploy-snapshot.md`.
3. Store it at `migration-input/appdeploy-snapshot.json` (excluded from Git by `.gitignore`).
4. Run the structural dry-run:

   ```bash
   node scripts/import-appdeploy-snapshot.mjs migration-input/appdeploy-snapshot.json --dry-run
   ```

5. Configure `AZURE_SQL_SERVER` and `AZURE_SQL_DATABASE`, then authenticate to Azure with `az login` using an Entra identity allowed to write the staging database.
6. Import:

   ```bash
   node scripts/import-appdeploy-snapshot.mjs migration-input/appdeploy-snapshot.json
   ```

7. Re-run the importer once to confirm it is idempotent. Review the importer counts and SQL row counts.

### Phase C — Excel history

Historical rows already in the AppDeploy snapshot are imported by the snapshot importer. New `.xlsx`/`.xls` files continue to use the app's `POST /api/import/historical` endpoint. The browser reads headers and worksheet names; the API validates/normalizes supported fields, preserves each original row and tags incomplete or review-required rows.

### Phase D — Reconciliation

Before user acceptance, compare source snapshot counts with SQL counts for employees, rates, attendance, work lines, production, import batches and historical rows. Compare samples including:

- employees with and without optional bank details;
- an employee with multiple work types on one day;
- half-day, absent, paid-leave and unpaid-leave entries;
- effective-dated rate history for a work type;
- historical imports with missing employee/date/work type/quantity/rate information;
- production entries that have no employee/attendance links.

Investigate and document every mismatch. Do not silently drop rows or fill missing historic values.

### Phase E — Final cutover

1. Keep AppDeploy as production while Azure staging undergoes user acceptance.
2. Announce a short maintenance window and stop writes to the source app.
3. Take a final AppDeploy snapshot and re-run the idempotent importer against the target database.
4. Re-run reconciliation and verify all staff Entra accounts/roles.
5. Switch the production Static Web App/URL only after sign-off.
6. Keep the AppDeploy app and its data untouched for a rollback window. If rollback is needed, route users back to AppDeploy and reconcile any writes made during Azure production before attempting a second cutover.

No production data is changed by the provided Azure code package. Azure deployment and migration execution require an Azure subscription, tenant configuration and operator approval.

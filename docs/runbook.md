# StaffPay Azure staging runbook

This runbook assumes a new staging Static Web App, a separate linked Azure Functions v4 app, a staging Azure SQL database, and a staging Entra app registration. Run these steps in order.

## A. Provision staging resources

1. Create a resource group and a supported Azure region selected by the project owner.
2. Create Azure SQL logical server and a small staging database named `StaffPay_Staging`.
3. Set the SQL server's Microsoft Entra administrator.
4. Create a Linux Node.js 24 / Functions v4 Function App with a managed identity and Application Insights (use runtime stack `node|24`).
5. Create an Azure Static Web App on the Standard plan.
6. Configure the Entra ID provider for the staging Static Web App and replace the tenant placeholder in `staticwebapp.config.json`.
7. Link the existing Function App through Static Web Apps → APIs → Link. Preserve the `Azure Static Web Apps (Linked)` auth provider on the Function App.

## B. Apply SQL and identities

1. Connect as the SQL Entra administrator and run `database/migrations/001_initial_schema.sql`.
2. Create the Function App managed-identity database user and grant `staffpay_runtime` only the required schema-level DML permissions (example in README).
3. Run `database/seed-staging-admin.sql` with the first admin's Entra work-account email.
4. Configure Function App settings for SQL server/database and Functions runtime. Do not set SQL credentials; managed identity is used.
5. Configure the Static Web App client ID and client secret as application settings, not source files.

## C. First deployment

1. Create the GitHub staging secrets and variable listed in README.
2. Push this branch to `staging` (or dispatch the two workflows manually).
3. Confirm the Vite build created `dist/` including `staticwebapp.config.json`.
4. Confirm the Functions build produced `api/dist/src/index.js` and the Function App started successfully.
5. Confirm `/api/_healthcheck` returns a healthy JSON response through the Static Web App domain.

## D. First Entra admin sign-in

1. Open the staging Static Web App URL and select Microsoft sign-in.
2. Sign in using the exact email seeded in `StaffPay.AppUsers`.
3. Confirm `/.auth/me` reports the authenticated user; confirm `/api/auth/me` resolves the same user and the `ADMIN` role.
4. Open User access and grant test users a role using their Entra work-account email.
5. Test role changes and disable actions. Check the API, not only hidden navigation.

## E. Import and reconcile

1. Export `GET /api/payroll` from AppDeploy using `scripts/export-appdeploy-snapshot.md`.
2. Save the export in `migration-input/`.
3. Run the importer with `--dry-run`; review counts and warnings.
4. Import into staging using an Entra developer identity with limited staging SQL permissions.
5. Run reconciliation queries and compare row counts and money totals using `docs/schema-and-migration.md`.
6. Run the import again; confirm no new rows were created and duplicate counts increase as expected.

## F. Test business workflows

Run all tests in `docs/staging-test-plan.md` with separate role accounts. Include employee creation, effective-dated rates, attendance calculations, duplicate attendance, rate snapshots, daily production, bank detail visibility, Excel import, user role change/disable, and AI fallback.

## G. Release gate and rollback

Do not cut over until the business owner approves reconciliation and every acceptance gate passes. Record the exact last AppDeploy export timestamp, Azure SQL backup/restore point, expected downtime, and rollback owner. For rollback, route users back to the original AppDeploy URL and keep the staging Azure database isolated. Do not attempt a reverse sync without a separately reviewed migration.

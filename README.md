# StaffPay — Azure migration and staging source

This repository is the **Azure-ready migration branch** of StaffPay. It contains a React/Vite PWA, an Azure Functions v4 API, an Azure SQL schema, a one-time AppDeploy snapshot importer, Microsoft Entra authentication configuration, staging workflows, and migration documentation.

**It is not yet an Azure deployment.** No Azure subscription, tenant, Static Web App, linked Function App, Azure SQL database, Entra app registration, or GitHub deployment secrets were supplied in this task. The migration code is prepared for staging, but it has not been deployed to or integration-tested against an Azure tenant/database. The current AppDeploy production app remains unchanged.

## Current production application

- App: StaffPay
- Existing AppDeploy URL: <https://staffpay-62vtfd.v2.appdeploy.ai/>
- Existing AppDeploy ID: `staffpay-62vtfd`
- The AppDeploy application and its database are the source of truth until the Azure staging acceptance gates pass.

## What this Azure version contains

- Employee directory and active/inactive state.
- Work types and effective-dated rates.
- Attendance and calculated pay, with immutable rate/unit/name snapshots for each work line.
- Daily production quantities as separate records, with no employee or attendance foreign key.
- Optional display-only bank details, limited to account last four digits in the UI/API model.
- Payroll history and CSV export.
- Historical Excel import for multi-sheet workbooks, preserving original rows and incomplete data separately from live attendance/payroll.
- Payroll history explainer. Azure OpenAI is optional; deterministic record-grounded fallback is used when the service is not configured.
- Microsoft Entra sign-in. StaffPay no longer owns or stores user passwords in the Azure version.
- StaffPay roles stored in SQL and enforced by the API: `ADMIN`, `MANAGER`, `PAYROLL`, `PRODUCTION`, `VIEWER`.
- Same-origin API client using `fetch('/api/...')`.

## Target Azure architecture

```text
Browser / Android PWA
    | HTTPS, same-origin fetch('/api/...')
    v
Azure Static Web Apps (Standard)
    |-- React/Vite frontend
    |-- Microsoft Entra sign-in and /.auth/me
    |-- staticwebapp.config.json route policy
    |-- rolesSource -> POST /api/GetRoles
    |
    | linked /api proxy
    v
Azure Functions v4 (Node.js 24, separate linked Function App)
    |-- preserves /api/... endpoints
    |-- validates Static Web Apps Entra principal
    |-- resolves StaffPay role from SQL for every protected call
    |-- managed identity / DefaultAzureCredential
    v
Azure SQL Database
    |-- normalized StaffPay schema
    |-- imported AppDeploy history with LegacyId/fingerprint
    |-- audit events
```

The Function App is separate and linked to Static Web Apps as a bring-your-own Function App backend. This enables Function App managed identity for passwordless Azure SQL access. The linked backend feature requires the Static Web Apps Standard plan; the link creates an `Azure Static Web Apps (Linked)` authentication provider on the Function App. Keep that provider enabled and test direct Function URL access during staging. Microsoft references are linked in `docs/architecture.md`.

## Repository layout

| Path | Purpose |
|---|---|
| `src/` | React UI, styles, Entra login/logout flows, same-origin fetch wrapper |
| `api/src/index.ts` | Azure Functions v4 HTTP API and SQL data access |
| `api/host.json` | Azure Functions host configuration |
| `database/migrations/001_initial_schema.sql` | Initial Azure SQL schema |
| `database/seed-staging-admin.sql` | First StaffPay ADMIN allow-list entry (Entra email, no password) |
| `scripts/export-appdeploy-snapshot.md` | Steps to export a consistent AppDeploy data snapshot |
| `scripts/import-appdeploy-snapshot.mjs` | Idempotent snapshot importer into Azure SQL |
| `migration-input/` | Put the approved export JSON here locally; files are git-ignored |
| `staticwebapp.config.json` | Entra auth, roles source, route protection and security headers |
| `.github/workflows/` | Staging-only frontend and Function deployment workflows |
| `docs/` | Architecture, schema, endpoint map, runbook and staging acceptance plan |
| `tests/` | Source-contract and migration tests |

## Prerequisites

- Azure subscription with permission to create Azure SQL Database, Static Web Apps Standard, Function App, App Insights and managed identities.
- Microsoft Entra tenant and permission to register an application / configure Static Web Apps Entra provider.
- GitHub repository with Actions enabled (recommended for repeatable staging deployment).
- Node.js 24 LTS and npm for local builds; Azure Functions Core Tools v4 for local API execution.
- Azure CLI, Azure Data Studio or SQL Server Management Studio for resource and SQL setup.

## Local validation

Run from repository root:

```bash
npm install
npm run check:azure
npm run build
```

Run the Azure Functions build:

```bash
cd api
npm install
npm run build
```

The migration tests and static checks in this package are offline source-contract tests. They do not replace a real Entra/SQL/Azure staging integration test.

This source bundle intentionally contains no npm lockfiles. The available environment could not reach the npm registry to resolve and verify a lockfile. Before treating the staging pipeline as release-grade, run `npm install` at the repository root and in `api/`, review and commit both generated `package-lock.json` files, then switch the workflows from `npm install` to `npm ci`.

## Azure SQL schema setup

1. Create a **new staging Azure SQL Database**. Do not point the migration at production.
2. Set a Microsoft Entra administrator on the SQL logical server.
3. Connect as that Entra administrator and run `database/migrations/001_initial_schema.sql`.
4. Create a contained database user for the Function App's managed identity and grant only required DML permissions. Example (replace the principal name):

```sql
CREATE USER [staffpay-staging-function] FROM EXTERNAL PROVIDER;
CREATE ROLE [staffpay_runtime];
GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::StaffPay TO [staffpay_runtime];
ALTER ROLE [staffpay_runtime] ADD MEMBER [staffpay-staging-function];
```

5. Run `database/seed-staging-admin.sql` after replacing the placeholder with the first administrator's Microsoft Entra work-account email.
6. Add the Function App's managed identity to the database using its actual Entra service principal name. Avoid SQL usernames/passwords and do not grant `db_owner` to the runtime identity.

## Entra ID and role setup

1. Register/configure the Entra provider for the Static Web App. Replace `REPLACE_WITH_TENANT_ID` in `staticwebapp.config.json` with the correct tenant ID.
2. Configure the corresponding client ID and secret in the Static Web App's application settings as `ENTRA_APP_CLIENT_ID` and `ENTRA_APP_CLIENT_SECRET`; never put the secret in Git.
3. Add the Entra callback/redirect URL for the staging Static Web App using the provider's configured callback requirements.
4. Seed the first administrator in `StaffPay.AppUsers` with `database/seed-staging-admin.sql`.
5. The administrator then grants StaffPay roles to other Entra work-account emails from **User access**. This does not create a Microsoft account or password; Entra controls sign-in, MFA and password recovery.
6. Verify the identity email in the `x-ms-client-principal` / `/.auth/me` payload is the expected work-account email in this tenant before production.

Role list and permissions are documented in `docs/architecture.md`. The server checks the SQL role on every protected API request. Frontend tab filtering is not the security boundary.

## Function App settings

Configure the linked staging Function App with:

| Setting | Example / value |
|---|---|
| `FUNCTIONS_WORKER_RUNTIME` | `node` |
| `FUNCTIONS_EXTENSION_VERSION` | `~4` |
| Linux Function App runtime stack | `node|24` (set in the Function App stack configuration) |
| Windows Function App Node setting | `WEBSITE_NODE_DEFAULT_VERSION=~24` |
| `AZURE_SQL_SERVER` | `your-sql-server.database.windows.net` |
| `AZURE_SQL_DATABASE` | `StaffPay_Staging` |
| `AZURE_SQL_PORT` | `1433` |
| `AzureWebJobsStorage` | Azure Storage connection/configuration required by your Function hosting plan |

The API uses `azure-active-directory-default` with Function App managed identity in Azure. For local development, use an authenticated Azure CLI/Developer CLI identity and grant that identity a database user with staging-only permissions. Do not copy production data to a developer laptop without approval.

For Linux hosting, select Node.js 24 in the Function App's runtime stack (`linuxFxVersion=node|24`). `WEBSITE_NODE_DEFAULT_VERSION=~24` applies to Windows-based Function Apps.

Optional Azure OpenAI settings:

- `AZURE_OPENAI_ENDPOINT`
- `AZURE_OPENAI_DEPLOYMENT`
- `AZURE_OPENAI_API_VERSION`

Grant the Function App identity `Cognitive Services OpenAI User` on the Azure OpenAI resource. If omitted, `/api/explain` uses the deterministic fallback.

## AppDeploy data migration

1. Follow `scripts/export-appdeploy-snapshot.md` in an authenticated AppDeploy browser session. Export only the JSON response from the existing `/api/payroll` endpoint; the script does not expose session cookies.
2. Save the file as `migration-input/appdeploy-snapshot.json`. This folder is git-ignored. Treat the file as confidential employee/payroll data.
3. Run a no-write validation:

```bash
node scripts/import-appdeploy-snapshot.mjs migration-input/appdeploy-snapshot.json --dry-run
```

4. Authenticate locally to Azure using an approved Entra identity and configure `AZURE_SQL_SERVER` and `AZURE_SQL_DATABASE` for the **staging** database.
5. Run:

```bash
node scripts/import-appdeploy-snapshot.mjs migration-input/appdeploy-snapshot.json
```

6. Reconcile employee codes, work types/rates, attendance amounts, work-line snapshots, production and historical records against the source export. Run the exact same import once more to confirm idempotency; it should not create duplicates.
7. Keep the export securely until reconciliation sign-off, then delete local working copies in line with the organisation's data-retention policy.

The importer preserves AppDeploy IDs in `LegacyId` columns. Historical records are imported as historical records only; they are not promoted into live attendance/payroll. Employee-code collisions, missing employee references and malformed legacy rows must be reviewed, not silently guessed.

## Staging deployment workflow

The GitHub workflows deploy only when the `staging` branch is pushed or manually dispatched. Configure:

**GitHub secrets**
- `AZURE_STATIC_WEB_APPS_STAGING_TOKEN`
- `AZURE_CLIENT_ID` — GitHub Actions federated deployment identity client ID
- `AZURE_TENANT_ID`
- `AZURE_SUBSCRIPTION_ID`

**GitHub variable**
- `STAFFPAY_STAGING_FUNCTION_APP` — staging Function App name

Configure GitHub OIDC federated credentials for the deployment identity. This identity is used for deployment only; the Function App's managed identity is the one granted SQL access.

The Static Web App must be Standard and linked to the BYOF staging Function App. Keep `api_location: ''` in the web deployment workflow because the API is deployed separately.

## Cutover rule

Do not move production users, change DNS, or redirect payroll traffic until every acceptance gate in `docs/staging-test-plan.md` passes, backups are available, reconciliation is signed off, and a rollback owner/date is agreed. The original AppDeploy application stays available as the rollback/reference system during staging.

## Important current limitations

- Azure resources have not been created or deployed by this package.
- The Azure staging application has not been exercised against a live Entra tenant or Azure SQL database in this environment.
- StaffPay role assignments are in `StaffPay.AppUsers`; they are an app-level allow-list/custom role source, not Entra directory groups or app-role assignments.
- First admin is seeded by a SQL script; there is no local password bootstrap/reset in the Azure edition.
- Full bank account numbers are intentionally not stored; last four digits only are supported by the current UI/API model.
- No bank payout, UPI transfer or payment gateway is implemented.
- No formal payslip, statutory tax, PF/ESI, overtime or deduction calculation is implemented unless separately added and approved.
- The current historical importer accepts the existing snapshot JSON format; it does not yet include an unattended direct AppDeploy database export connector.
- The SQL schema should be versioned with later migrations, not edited in place after staging/production data exists.
- `EmployeeBankDetails` is a separate one-to-one table; employees without optional account details have no row there.

See `docs/runbook.md` and `docs/known-limitations.md` for operational detail.

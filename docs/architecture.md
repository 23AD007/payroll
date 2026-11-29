# StaffPay Azure target architecture

## 1. Target topology

```text
Browser / Android PWA
        |
        | same-origin HTTPS + fetch('/api/...')
        v
Azure Static Web Apps (Standard)
  - React + Vite static files
  - Microsoft Entra ID sign-in
  - staticwebapp.config.json route policy
  - rolesSource -> /api/GetRoles
        |
        | linked backend proxy at /api (same origin)
        v
Azure Functions v4 (Node.js 24, linked Function App)
  - preserves /api/... endpoint paths
  - reads x-ms-client-principal from Static Web Apps
  - authorizes role against StaffPay.AppUsers on every request
  - uses system/user-assigned managed identity for Azure SQL
        |
        v
Azure SQL Database
  - normalized StaffPay schema
  - historical imports remain separate from live attendance/payroll
  - audit events for administrative changes
```

The Function App must be linked to the Static Web App through **Static Web Apps → APIs → Link**. The link proxies `/api/...` requests through the Static Web App and creates the `Azure Static Web Apps (Linked)` authentication provider on the Function App. Keep this provider enabled; removing it permits unauthenticated direct access to the Function App. The linked-backend feature requires the Static Web Apps Standard plan. See Microsoft's [bring-your-own-functions guide](https://learn.microsoft.com/en-us/azure/static-web-apps/functions-bring-your-own).

## 2. Entra identity and StaffPay roles

StaffPay no longer owns passwords. The browser signs in through `/.auth/login/aad`; Microsoft Entra ID is responsible for the user identity, password policy, MFA, conditional access and account recovery.

After sign-in, Static Web Apps calls the `rolesSource` function at `/api/GetRoles`. That function looks up the authenticated user's `userDetails` email in `StaffPay.AppUsers` and returns one custom role. The API also reads `x-ms-client-principal` and resolves the role from SQL for every request. The second check prevents authorization from depending solely on a potentially stale browser-side menu or role list.

`StaffPay.AppUsers` is an application access allow-list. Creating an account in StaffPay means granting an Entra work-account email a StaffPay role; it does not create a Microsoft account or set a password. The first administrator is seeded directly in SQL using `database/seed-staging-admin.sql`.

| StaffPay role | Permissions |
|---|---|
| `ADMIN` | All app modules; employee and rate management; bank-detail display; historical import; user/role management |
| `MANAGER` | Employee, attendance, rate, production and payroll workflows; no bank details or role management |
| `PAYROLL` | Employee/payroll/attendance workflows, optional bank details, and historical imports |
| `PRODUCTION` | Daily production records only |
| `VIEWER` | Read-only employee, production and payroll-history views; no writes |

The API enforces the role on the server. Hiding a tab in React is only a usability feature, not the security boundary.

The initial implementation identifies an Entra user by the email/UPN exposed as `userDetails`, plus the Static Web Apps identity provider. Before production, verify that `userDetails` is the intended stable work-account email claim in the tenant. If the tenant uses a different claim, adjust the `userDetailsClaim` configuration and mapping deliberately; do not fall back to display names.

## 3. Azure SQL access

The Functions app uses `azure-active-directory-default` authentication through the managed identity. There is no SQL username/password or database connection string secret in source control. The SQL logical server must have a Microsoft Entra administrator configured, and the Function App identity must be represented as a database user with only the required permissions.

Apply DDL using a migration/admin identity. Give the runtime identity DML access to `StaffPay` tables and execute rights only where required. Do not grant the runtime identity `db_owner` or schema-alter rights.

## 4. AI explainer

`POST /api/explain` remains available. It uses Azure OpenAI only when the endpoint and deployment settings are configured; the Function App managed identity authenticates to the Azure OpenAI resource. If Azure OpenAI is not configured or temporarily unavailable, the endpoint returns a deterministic, record-grounded summary instead of failing the payroll UI. Grant the Function App identity the `Cognitive Services OpenAI User` role on the Azure OpenAI resource if the optional model is enabled.

## 5. Data principles

- An employee has one or more attendance days; a unique constraint prevents duplicate employee/date attendance.
- Each attendance work line stores the rate, unit, work-type name and subtotal used at that time. Later rate changes cannot rewrite historical pay.
- A work type can have multiple effective-dated rates. Only one rate should be applicable for a given work date.
- `DailyProduction` is deliberately independent of employee and attendance records. Production totals are not allocated to employees.
- Bank details are optional and display-only in a separate one-to-one `EmployeeBankDetails` table. Only the last four account digits are stored; no full account number or transfer credential is collected.
- Historical workbook rows are kept in `HistoricalRecords`, including incomplete rows and their source sheet/row metadata. They are never silently converted into live attendance.
- AppDeploy local-password users are not migrated. Entra identities must be allow-listed in `StaffPay.AppUsers`.

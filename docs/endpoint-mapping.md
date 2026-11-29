# API endpoint mapping

The Azure Functions API is registered as one Node.js v4 HTTP catch-all function under the default `/api` route prefix. The browser calls it using same-origin `fetch` through `src/lib/api.ts`.

| Existing endpoint | Azure behavior | Access |
|---|---|---|
| `GET /api/_healthcheck` | Health/status JSON | Public health check |
| `GET /api/auth/bootstrap` | Returns Entra provider mode (no local credential bootstrap) | Protected by SWA route policy |
| `POST /api/auth/login` | `410 Gone`; direct users to `/.auth/login/aad` | Not used by new frontend |
| `GET /api/auth/me` | Resolves signed-in SWA/Entra principal to an active StaffPay role | Authenticated Entra user |
| `POST /api/auth/logout` | `410 Gone`; frontend uses `/.auth/logout` | Not used by new frontend |
| `POST /api/auth/change-password` | `410 Gone`; passwords are managed by Entra ID | Not used by new frontend |
| `GET /api/payroll` | Returns employees, rates, attendance/work lines, production and history | All roles; payload is role-scoped |
| `POST /api/employees` | Create employee | ADMIN, MANAGER |
| `DELETE /api/employees/:id` | Deactivate employee (history retained) | ADMIN, MANAGER |
| `PUT /api/employees/:id/bank-details` | Save optional masked/display-only bank data | ADMIN, PAYROLL |
| `DELETE /api/employees/:id/bank-details` | Clear optional bank data | ADMIN, PAYROLL |
| `POST /api/rates` | Create/update-by-effective-period work rate (new rate row) | ADMIN, MANAGER |
| `DELETE /api/rates/:id` | Soft-deactivate rate; referenced rates are protected | ADMIN, MANAGER |
| `POST /api/attendance` | Validate rate/date/quantity and save attendance + rate snapshots in a SQL transaction | ADMIN, MANAGER, PAYROLL |
| `POST /api/production` | Record daily production total, separate from employees | ADMIN, MANAGER, PRODUCTION |
| `POST /api/import/historical` | Save a batch of history-only records and flag incomplete data | ADMIN, PAYROLL |
| `POST /api/explain` | Azure OpenAI explanation (optional); deterministic fallback otherwise | ADMIN, MANAGER, PAYROLL, VIEWER |
| `GET /api/admin/users` | List Entra email-to-StaffPay-role mappings | ADMIN |
| `POST /api/admin/users` | Grant a role to an Entra work email | ADMIN |
| `PUT /api/admin/users/:id` | Update email/display name/role/active state | ADMIN |
| `POST /api/admin/users/:id/reset-password` | `410 Gone`; Entra handles password reset | Not used by new frontend |
| `POST /api/GetRoles` | Internal Static Web Apps `rolesSource` callback; returns custom role array | Called by Static Web Apps auth flow |

The API currently keeps the existing response contract (`{ data: ... }` is wrapped by the frontend fetch client; server responses are normal JSON). The local username/password endpoints are intentionally retired rather than silently accepting credentials outside Entra.

# Known limitations and decisions

## Identity and access

- Microsoft Entra ID authenticates people; `StaffPay.AppUsers` grants one StaffPay role to an Entra work-account email.
- These role assignments are not yet synchronized from Entra security groups or directory app roles.
- The email/UPN claim mapping must be validated in the actual tenant before allowing production sign-in.
- First administrator seeding is a privileged SQL operation. No application password is created or stored.

## Data and migration

- `scripts/export-appdeploy-snapshot.md` exports the existing AppDeploy `/api/payroll` JSON payload from an authenticated browser session.
- `scripts/import-appdeploy-snapshot.mjs` imports that snapshot, preserving source IDs. It does not extract from the private AppDeploy database directly.
- The importer intentionally stops on employee ID/code conflicts or SQL constraints rather than inventing a merge.
- Historical rows are a separate review ledger; even rows labelled `COMPLETE` are not approved payroll until explicitly reviewed by the business.
- This source package does not include the private AppDeploy database or any employee information.

## Payroll domain

- Work rate is attached to work type; attendance snapshots the applied rate, unit and work type.
- A unique `(EmployeeId, AttendanceDate)` constraint permits one attendance record per employee per date. Editing existing attendance is not yet exposed as a full UI/API workflow.
- `DailyProduction` captures overall output only and is not allocated to employees.
- Bank details are optional and display-only. The current API model stores only the last four account digits; full account numbers, OTPs, PINs and banking passwords are not collected.
- Payroll amount currently reflects rate × quantity, with half-day scaling and zero for absent/unpaid leave. Overtime, deductions, bonuses, taxes, PF/ESI and final payment lifecycle are not modelled.

## Azure operational state

- No Azure resources, Entra application settings, GitHub OIDC credentials or SQL identities are created by this source bundle.
- Build/test checks performed without an Azure tenant cannot prove managed identity, Entra callback, SQL networking, or linked-backend auth behavior.
- The staging workflows need real secrets/variables and a Standard Static Web App linked to the separate Function App.
- Use a new database for staging; never apply the schema to the live AppDeploy service.

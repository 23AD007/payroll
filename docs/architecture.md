# StaffPay integration architecture

The React website uses the existing same-origin Static Web Apps API. Android uses direct HTTPS to the linked Function App under /api/mobile. Both use the same Azure Functions dispatcher, SQL data and attendance calculation. The mobile path verifies delegated Entra access tokens and authorizes against StaffPay.AppUsers. The legacy Spring server remains available for explicit legacy builds.

An attendance write persists the workplace name, work-item rates and payroll policy identifier with the daily total in one transaction. A mobile UUID and payload hash make identical retries safe. Payments allocate to existing attendance before any payment is committed. Audit rows for attendance, corrections, workplaces and payments share their write transaction.

See [Android integration](android-integration.md), [database schema](database-schema.md) and [release procedure](azure-deployment.md).

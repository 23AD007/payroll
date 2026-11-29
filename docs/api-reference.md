# API reference

The existing same-origin /api surface remains the website entry point. Android uses /api/mobile with a delegated Bearer token. Mobile routes include GET auth/me, POST scan, GET workplaces, GET rates and POST attendance.

| Operation | Permissions | Contract |
|---|---|---|
| POST /api/scan | ADMIN, MANAGER | barcode resolves to id, employeeCode, name and active |
| GET /api/employees | ADMIN, MANAGER, PAYROLL, VIEWER | q, offset (default 0), limit (default 50, max 100) |
| PUT /api/employees/{id} | ADMIN | name, employeeCode, active, optional barcode or generateBarcode |
| GET /api/workplaces | ADMIN, MANAGER, PAYROLL, VIEWER | Active workplaces. ADMIN can use includeInactive=true |
| POST /api/workplaces | ADMIN | name |
| PUT /api/workplaces/{id} | ADMIN | name and active |
| DELETE /api/workplaces/{id} | ADMIN | Soft deactivation |
| GET /api/rates | ADMIN, MANAGER, PAYROLL, VIEWER | date in YYYY-MM-DD, returns effective active rates |
| POST /api/rates | ADMIN | name, decimal-string amount, unit and effectiveFrom |
| PUT /api/rates/{id} | ADMIN | active. Activation rejects overlapping effective windows |
| GET /api/work-types | ADMIN, MANAGER, PAYROLL, VIEWER | Lists work types available to the caller |
| POST /api/work-types | ADMIN | name |
| PUT /api/work-types/{id} | ADMIN | name and active |
| POST /api/attendance | ADMIN, MANAGER, PAYROLL | employeeId, date, status, workplaceId where required, workItems with rateId and decimal quantity, notes and optional requestId |
| PUT /api/attendance/{id} | ADMIN, MANAGER | reason, notes, optional replacement workplaceId |
| GET /api/dashboard | ADMIN, MANAGER, PAYROLL, VIEWER | from, to, optional employeeId, workplaceId and status |
| GET /api/payments | ADMIN, PAYROLL | Latest 200 payment records |
| POST /api/payments | ADMIN, PAYROLL | requestId, employeeId, from, to, paidOn, decimal-string amount, method, optional reference and notes |
| POST /api/payments/{id}/reverse | ADMIN, PAYROLL | reason |

Dates are calendar dates in YYYY-MM-DD. Attendance and payment request IDs are UUIDs. An identical attendance retry returns 200 and the saved ID. A conflicting request ID, duplicate attendance, conflicting barcode or overpayment produces 409. Invalid input produces 400, missing or invalid authentication produces 401, role denial produces 403 and missing records produce 404. Disabled legacy production and import routes return 410. Treat existing /api and /api/mobile contracts as the first release and introduce a versioned path for future incompatible changes.

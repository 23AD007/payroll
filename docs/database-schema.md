# Database schema

Apply migrations in order. Use 001 only on an empty database. Migration 002 adds WorkLocations, EmployeeBarcodeMappings, workplace and payroll snapshots, and a filtered unique request-ID index. Migration 003 adds PaymentRecords and PaymentAllocations. Migration 004 adds an optional unique immutable Entra object ID to AppUsers for mobile access. Migrations use transactions and SchemaMigrations to support reruns.

Existing employees, rate definitions, attendance, bank details, audit events and historical tables retain their original records. Historical attendance keeps null workplace and policy metadata where that information did not exist. Inactive employees, workplaces and work rates remain available through historical snapshots. A barcode is case-sensitive and is unique across employees.

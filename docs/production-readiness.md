# Release readiness

Production approval requires end-to-end Entra and Azure SQL validation, signed Android verification, migration replay and concurrent submission tests, monitoring, recovery drill and agreement on payroll policies. The dashboard and employee profile report scoped totals, attendance rows and tabular trends. Charted trends, rate reactivation, durable mobile session refresh, offline reference data, conflict remediation and payroll-affecting corrections still require work.

A read-only inspection of an isolated copy found zero live rows across seven employee, person, barcode and scan-related H2 tables. No employee values were printed. Previous Git revisions and residual file contents have not been assessed. Keep database exports out of Git, restrict access if data is found, and coordinate any history cleanup with owner approval. Do not import the H2 file into Azure SQL.

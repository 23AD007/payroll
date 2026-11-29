# Release readiness

Production approval requires end-to-end Entra and Azure SQL validation, signed Android verification, migration replay and concurrent submission tests, monitoring, recovery drill and agreement on payroll policies. The dashboard and employee profile currently report scoped totals and attendance rows. Charted trends, configurable refresh, rate reactivation, full work-type management, durable mobile session refresh, offline reference data, conflict remediation and payroll-affecting corrections still require work.

The tracked legacy H2 database contains employee, person, barcode and scan-log schema markers. Treat the file and its Git history as potentially sensitive. Verify actual row counts in an isolated copy, restrict access as appropriate and coordinate repository history cleanup only with owner approval. Do not import this file into Azure SQL.

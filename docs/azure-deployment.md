# Azure deployment

Use the existing staging Function App, Static Web Apps, Azure SQL, managed identity and monitoring. Validate GitHub OIDC and verify resource names in the staging workflow before dispatch. Stage only after authorization.

1. Confirm the target SQL server, database and restore retention. Record a timestamp for point-in-time restore and test restoring to a separate database.
2. Start with schema 001 already installed. Apply 002, 003 and 004 in order with a migration identity. Rerun them in staging and verify SchemaMigrations and foreign keys.
3. Configure Functions, Entra, Azure SQL authorization and Application Insights. Deploy the API first and the website second. Validate health, same-origin sign-in, direct mobile sign-in, authorization, duplicate submissions, payment allocation and reversals.
4. Run a staging smoke test from signed Android and browser builds against the same employee. Verify monitoring shows correlated requests and redacts credentials and sensitive fields.

Production uses the manually dispatched release workflow. Configure required reviewers on the production environment, and provide the verified recovery reference when dispatching. Apply additive SQL migrations and confirm staging results before approval. Workflow input records the release reference and does not verify Azure backup status.

For rollback, pause writes when data integrity is at risk. Redeploy the last known-good API and website as a pair when the additive schema remains compatible. If data must be recovered, restore to a separate database using the verified restore point, compare changes since that point and obtain approval for a connection cutover. Retain the current database and journal for reconciliation.

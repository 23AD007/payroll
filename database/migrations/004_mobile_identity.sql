SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF NOT EXISTS (SELECT 1 FROM StaffPay.SchemaMigrations WITH (UPDLOCK,HOLDLOCK)
               WHERE Version = N'004_mobile_identity')
BEGIN
    ALTER TABLE StaffPay.AppUsers ADD MobileEntraObjectId uniqueidentifier NULL;
    EXEC(N'CREATE UNIQUE INDEX UX_AppUsers_MobileEntraObjectId ON StaffPay.AppUsers(MobileEntraObjectId)
        WHERE MobileEntraObjectId IS NOT NULL');
    INSERT INTO StaffPay.SchemaMigrations(Version, AppliedBy) VALUES(N'004_mobile_identity', ORIGINAL_LOGIN());
END;

COMMIT;

SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF NOT EXISTS (SELECT 1 FROM StaffPay.SchemaMigrations WITH (UPDLOCK,HOLDLOCK)
               WHERE Version = N'002_workplace_and_barcode_integration')
BEGIN
    CREATE TABLE StaffPay.WorkLocations (
        WorkLocationId uniqueidentifier NOT NULL PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        Name nvarchar(100) NOT NULL UNIQUE,
        IsActive bit NOT NULL DEFAULT (1),
        CreatedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        UpdatedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );

    CREATE TABLE StaffPay.EmployeeBarcodeMappings (
        Barcode nvarchar(160) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY,
        EmployeeId uniqueidentifier NOT NULL UNIQUE REFERENCES StaffPay.Employees(EmployeeId),
        UpdatedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );

    ALTER TABLE StaffPay.Attendance ADD
        WorkLocationId uniqueidentifier NULL REFERENCES StaffPay.WorkLocations(WorkLocationId),
        WorkLocationNameSnapshot nvarchar(100) NULL,
        ClientRequestId uniqueidentifier NULL,
        ClientPayloadHash char(64) NULL,
        PayrollPolicyVersion nvarchar(40) NULL;

    EXEC(N'CREATE UNIQUE INDEX UX_Attendance_ClientRequest ON StaffPay.Attendance(ClientRequestId)
        WHERE ClientRequestId IS NOT NULL');
    EXEC(N'CREATE INDEX IX_Attendance_WorkLocation_Date ON StaffPay.Attendance(WorkLocationId,AttendanceDate)
        INCLUDE (EmployeeId, Status, TotalAmount)');

    INSERT INTO StaffPay.SchemaMigrations(Version, AppliedBy)
        VALUES(N'002_workplace_and_barcode_integration', ORIGINAL_LOGIN());
END;

COMMIT;

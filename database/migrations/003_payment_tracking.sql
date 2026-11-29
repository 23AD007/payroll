SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF NOT EXISTS (SELECT 1 FROM StaffPay.SchemaMigrations WITH (UPDLOCK,HOLDLOCK)
               WHERE Version = N'003_payment_tracking')
BEGIN
    CREATE TABLE StaffPay.PaymentRecords (
        PaymentId uniqueidentifier NOT NULL PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        RequestId uniqueidentifier NOT NULL UNIQUE,
        EmployeeId uniqueidentifier NOT NULL REFERENCES StaffPay.Employees(EmployeeId),
        PeriodFrom date NOT NULL,
        PeriodTo date NOT NULL,
        PaidOn date NOT NULL,
        Amount decimal(18,2) NOT NULL CHECK (Amount > 0),
        Method nvarchar(20) NOT NULL CHECK (Method IN ('Cash','Bank transfer','Cheque','Other')),
        Reference nvarchar(100) NULL,
        Notes nvarchar(500) NULL,
        RecordedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        ReversedAtUtc datetime2(3) NULL,
        ReversalReason nvarchar(500) NULL,
        CONSTRAINT CK_PaymentRecords_Period CHECK (PeriodTo >= PeriodFrom)
    );
    CREATE INDEX IX_PaymentRecords_Employee ON StaffPay.PaymentRecords(EmployeeId, PaidOn DESC);
    CREATE TABLE StaffPay.PaymentAllocations (
        PaymentId uniqueidentifier NOT NULL REFERENCES StaffPay.PaymentRecords(PaymentId),
        AttendanceId uniqueidentifier NOT NULL REFERENCES StaffPay.Attendance(AttendanceId),
        Amount decimal(18,2) NOT NULL CHECK (Amount > 0),
        PRIMARY KEY (PaymentId, AttendanceId)
    );
    CREATE INDEX IX_PaymentAllocations_Attendance ON StaffPay.PaymentAllocations(AttendanceId) INCLUDE (Amount);
    INSERT INTO StaffPay.SchemaMigrations(Version, AppliedBy) VALUES(N'003_payment_tracking', ORIGINAL_LOGIN());
END;

COMMIT;

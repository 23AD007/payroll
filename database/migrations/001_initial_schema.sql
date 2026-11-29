/* StaffPay Azure SQL schema. Deploy to a NEW staging database first. */
IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = N'StaffPay')
    EXEC(N'CREATE SCHEMA StaffPay');
GO

CREATE TABLE StaffPay.SchemaMigrations (
    Version        nvarchar(100) NOT NULL PRIMARY KEY,
    AppliedAtUtc   datetime2(3) NOT NULL CONSTRAINT DF_SchemaMigrations_AppliedAt DEFAULT SYSUTCDATETIME(),
    AppliedBy      nvarchar(128) NULL
);
GO

CREATE TABLE StaffPay.AppUsers (
    AppUserId          uniqueidentifier NOT NULL CONSTRAINT PK_AppUsers PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    IdentityProvider   nvarchar(40) NOT NULL,
    ExternalUserId     nvarchar(200) NULL,
    Email              nvarchar(320) NOT NULL,
    EmailNormalized    AS LOWER(LTRIM(RTRIM(Email))) PERSISTED,
    DisplayName        nvarchar(160) NOT NULL,
    RoleName           nvarchar(20) NOT NULL,
    IsActive           bit NOT NULL CONSTRAINT DF_AppUsers_IsActive DEFAULT (1),
    CreatedAtUtc       datetime2(3) NOT NULL CONSTRAINT DF_AppUsers_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAtUtc       datetime2(3) NOT NULL CONSTRAINT DF_AppUsers_UpdatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_AppUsers_Role CHECK (RoleName IN ('ADMIN','MANAGER','PAYROLL','PRODUCTION','VIEWER'))
);
GO
CREATE UNIQUE INDEX UX_AppUsers_EmailNormalized ON StaffPay.AppUsers(EmailNormalized);
CREATE UNIQUE INDEX UX_AppUsers_ProviderExternalId ON StaffPay.AppUsers(IdentityProvider, ExternalUserId)
    WHERE ExternalUserId IS NOT NULL;
GO

CREATE TABLE StaffPay.Employees (
    EmployeeId       uniqueidentifier NOT NULL CONSTRAINT PK_Employees PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    EmployeeCode     nvarchar(40) NOT NULL,
    FullName         nvarchar(120) NOT NULL,
    Department       nvarchar(80) NOT NULL CONSTRAINT DF_Employees_Department DEFAULT ('Operations'),
    IsActive         bit NOT NULL CONSTRAINT DF_Employees_IsActive DEFAULT (1),
    LegacyId         nvarchar(160) NULL,
    CreatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_Employees_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_Employees_UpdatedAt DEFAULT SYSUTCDATETIME(),
    RowVersion       rowversion NOT NULL
);
GO
CREATE UNIQUE INDEX UX_Employees_EmployeeCode ON StaffPay.Employees(EmployeeCode);
CREATE UNIQUE INDEX UX_Employees_LegacyId ON StaffPay.Employees(LegacyId) WHERE LegacyId IS NOT NULL;
GO

/* One optional bank-display record per employee; no full account number is stored. */
CREATE TABLE StaffPay.EmployeeBankDetails (
    EmployeeId          uniqueidentifier NOT NULL CONSTRAINT PK_EmployeeBankDetails PRIMARY KEY,
    AccountHolderName   nvarchar(100) NULL,
    BankName            nvarchar(100) NULL,
    AccountNumberLast4  char(4) NULL,
    IFSCCode            nvarchar(11) NULL,
    BranchName          nvarchar(100) NULL,
    UpiId               nvarchar(100) NULL,
    UpdatedAtUtc        datetime2(3) NOT NULL CONSTRAINT DF_EmployeeBankDetails_UpdatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_EmployeeBankDetails_Employees FOREIGN KEY (EmployeeId) REFERENCES StaffPay.Employees(EmployeeId) ON DELETE CASCADE,
    CONSTRAINT CK_EmployeeBankDetails_Last4 CHECK (AccountNumberLast4 IS NULL OR AccountNumberLast4 NOT LIKE '%[^0-9]%'),
    CONSTRAINT CK_EmployeeBankDetails_IFSC CHECK (IFSCCode IS NULL OR IFSCCode = UPPER(IFSCCode))
);
GO

CREATE TABLE StaffPay.WorkTypes (
    WorkTypeId       uniqueidentifier NOT NULL CONSTRAINT PK_WorkTypes PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    Name             nvarchar(100) NOT NULL,
    IsActive         bit NOT NULL CONSTRAINT DF_WorkTypes_IsActive DEFAULT (1),
    LegacyId         nvarchar(160) NULL,
    CreatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_WorkTypes_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_WorkTypes_UpdatedAt DEFAULT SYSUTCDATETIME(),
    RowVersion       rowversion NOT NULL
);
GO
CREATE UNIQUE INDEX UX_WorkTypes_Name ON StaffPay.WorkTypes(Name);
CREATE UNIQUE INDEX UX_WorkTypes_LegacyId ON StaffPay.WorkTypes(LegacyId) WHERE LegacyId IS NOT NULL;
GO

CREATE TABLE StaffPay.WorkRates (
    WorkRateId       uniqueidentifier NOT NULL CONSTRAINT PK_WorkRates PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    WorkTypeId       uniqueidentifier NOT NULL,
    RateAmount       decimal(18,2) NOT NULL,
    Unit             nvarchar(20) NOT NULL,
    EffectiveFrom    date NOT NULL,
    EffectiveTo      date NULL,
    IsActive         bit NOT NULL CONSTRAINT DF_WorkRates_IsActive DEFAULT (1),
    LegacyId         nvarchar(160) NULL,
    CreatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_WorkRates_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_WorkRates_WorkTypes FOREIGN KEY (WorkTypeId) REFERENCES StaffPay.WorkTypes(WorkTypeId),
    CONSTRAINT CK_WorkRates_RateAmount CHECK (RateAmount >= 0),
    CONSTRAINT CK_WorkRates_Unit CHECK (Unit IN ('shift','hour','piece','day','task')),
    CONSTRAINT CK_WorkRates_EffectiveDates CHECK (EffectiveTo IS NULL OR EffectiveTo >= EffectiveFrom)
);
GO
CREATE INDEX IX_WorkRates_Type_Effective ON StaffPay.WorkRates(WorkTypeId, EffectiveFrom DESC, EffectiveTo);
CREATE UNIQUE INDEX UX_WorkRates_Type_Effective ON StaffPay.WorkRates(WorkTypeId, EffectiveFrom);
CREATE UNIQUE INDEX UX_WorkRates_LegacyId ON StaffPay.WorkRates(LegacyId) WHERE LegacyId IS NOT NULL;
GO

CREATE TABLE StaffPay.Attendance (
    AttendanceId     uniqueidentifier NOT NULL CONSTRAINT PK_Attendance PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    EmployeeId       uniqueidentifier NOT NULL,
    AttendanceDate   date NOT NULL,
    Status           nvarchar(20) NOT NULL,
    Notes            nvarchar(500) NULL,
    TotalAmount      decimal(18,2) NOT NULL,
    LegacyId         nvarchar(160) NULL,
    CreatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_Attendance_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_Attendance_UpdatedAt DEFAULT SYSUTCDATETIME(),
    RowVersion       rowversion NOT NULL,
    CONSTRAINT FK_Attendance_Employees FOREIGN KEY (EmployeeId) REFERENCES StaffPay.Employees(EmployeeId),
    CONSTRAINT CK_Attendance_Status CHECK (Status IN ('Present','Half day','Absent','Paid leave','Unpaid leave')),
    CONSTRAINT CK_Attendance_Total CHECK (TotalAmount >= 0),
    CONSTRAINT UQ_Attendance_Employee_Date UNIQUE (EmployeeId, AttendanceDate)
);
GO
CREATE INDEX IX_Attendance_Date ON StaffPay.Attendance(AttendanceDate DESC);
CREATE UNIQUE INDEX UX_Attendance_LegacyId ON StaffPay.Attendance(LegacyId) WHERE LegacyId IS NOT NULL;
GO

CREATE TABLE StaffPay.AttendanceWorkItems (
    AttendanceWorkItemId uniqueidentifier NOT NULL CONSTRAINT PK_AttendanceWorkItems PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    AttendanceId         uniqueidentifier NOT NULL,
    WorkTypeId           uniqueidentifier NOT NULL,
    WorkRateId           uniqueidentifier NULL,
    WorkTypeNameSnapshot nvarchar(100) NOT NULL,
    RateAtTime           decimal(18,2) NOT NULL,
    UnitAtTime           nvarchar(20) NOT NULL,
    Quantity             decimal(18,4) NOT NULL,
    LineAmount           decimal(18,2) NOT NULL,
    LegacyId             nvarchar(160) NULL,
    CONSTRAINT FK_AttWorkItems_Attendance FOREIGN KEY (AttendanceId) REFERENCES StaffPay.Attendance(AttendanceId),
    CONSTRAINT FK_AttWorkItems_WorkTypes FOREIGN KEY (WorkTypeId) REFERENCES StaffPay.WorkTypes(WorkTypeId),
    CONSTRAINT FK_AttWorkItems_WorkRates FOREIGN KEY (WorkRateId) REFERENCES StaffPay.WorkRates(WorkRateId),
    CONSTRAINT CK_AttWorkItems_Rate CHECK (RateAtTime >= 0),
    CONSTRAINT CK_AttWorkItems_Quantity CHECK (Quantity > 0),
    CONSTRAINT CK_AttWorkItems_LineAmount CHECK (LineAmount >= 0)
);
GO
CREATE INDEX IX_AttWorkItems_Attendance ON StaffPay.AttendanceWorkItems(AttendanceId);
CREATE UNIQUE INDEX UX_AttWorkItems_LegacyId ON StaffPay.AttendanceWorkItems(LegacyId) WHERE LegacyId IS NOT NULL;
GO

/* Daily production deliberately has no EmployeeId/AttendanceId relationship. */
CREATE TABLE StaffPay.DailyProduction (
    ProductionId     uniqueidentifier NOT NULL CONSTRAINT PK_DailyProduction PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    ProductionDate   date NOT NULL,
    ItemName         nvarchar(100) NOT NULL,
    Unit             nvarchar(30) NOT NULL,
    Quantity         decimal(18,4) NOT NULL,
    Notes            nvarchar(300) NULL,
    LegacyId         nvarchar(160) NULL,
    CreatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_DailyProduction_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_DailyProduction_Quantity CHECK (Quantity > 0)
);
GO
CREATE INDEX IX_DailyProduction_Date ON StaffPay.DailyProduction(ProductionDate DESC);
CREATE UNIQUE INDEX UX_DailyProduction_LegacyId ON StaffPay.DailyProduction(LegacyId) WHERE LegacyId IS NOT NULL;
GO

CREATE TABLE StaffPay.HistoricalImportBatches (
    ImportBatchId      uniqueidentifier NOT NULL CONSTRAINT PK_HistoricalImportBatches PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    FileName           nvarchar(260) NOT NULL,
    RowCount           int NOT NULL,
    SkippedDuplicates  int NOT NULL CONSTRAINT DF_ImportBatches_Skipped DEFAULT (0),
    ImportStatus       nvarchar(40) NOT NULL,
    LegacyId           nvarchar(160) NULL,
    ImportedByEmail    nvarchar(320) NULL,
    CreatedAtUtc       datetime2(3) NOT NULL CONSTRAINT DF_ImportBatches_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_ImportBatches_RowCount CHECK (RowCount >= 0)
);
GO
CREATE UNIQUE INDEX UX_ImportBatches_LegacyId ON StaffPay.HistoricalImportBatches(LegacyId) WHERE LegacyId IS NOT NULL;
GO

CREATE TABLE StaffPay.HistoricalRecords (
    HistoricalRecordId uniqueidentifier NOT NULL CONSTRAINT PK_HistoricalRecords PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
    ImportBatchId      uniqueidentifier NOT NULL,
    SourceFile         nvarchar(260) NOT NULL,
    SheetName          nvarchar(128) NOT NULL,
    RowNumber          int NOT NULL,
    RawDataJson        nvarchar(max) NOT NULL,
    NormalizedDataJson nvarchar(max) NOT NULL,
    DataStatus         nvarchar(20) NOT NULL,
    MissingFieldsJson  nvarchar(max) NOT NULL,
    EmployeeId         uniqueidentifier NULL,
    AttendanceDate     date NULL,
    RowFingerprint     char(64) NOT NULL,
    LegacyId           nvarchar(160) NULL,
    CreatedAtUtc       datetime2(3) NOT NULL CONSTRAINT DF_HistoricalRecords_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_HistoricalRecords_Batch FOREIGN KEY (ImportBatchId) REFERENCES StaffPay.HistoricalImportBatches(ImportBatchId),
    CONSTRAINT FK_HistoricalRecords_Employee FOREIGN KEY (EmployeeId) REFERENCES StaffPay.Employees(EmployeeId),
    CONSTRAINT CK_HistoricalRecords_Status CHECK (DataStatus IN ('COMPLETE','INCOMPLETE','NEEDS_REVIEW')),
    CONSTRAINT CK_HistoricalRecords_RawJson CHECK (ISJSON(RawDataJson) = 1),
    CONSTRAINT CK_HistoricalRecords_NormalizedJson CHECK (ISJSON(NormalizedDataJson) = 1),
    CONSTRAINT CK_HistoricalRecords_MissingJson CHECK (ISJSON(MissingFieldsJson) = 1)
);
GO
CREATE UNIQUE INDEX UX_HistoricalRecords_RowFingerprint ON StaffPay.HistoricalRecords(RowFingerprint);
CREATE UNIQUE INDEX UX_HistoricalRecords_LegacyId ON StaffPay.HistoricalRecords(LegacyId) WHERE LegacyId IS NOT NULL;
CREATE INDEX IX_HistoricalRecords_Batch ON StaffPay.HistoricalRecords(ImportBatchId, SheetName, RowNumber);
GO

CREATE TABLE StaffPay.AuditEvents (
    AuditEventId     bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AuditEvents PRIMARY KEY,
    ActorEmail       nvarchar(320) NOT NULL,
    ActorExternalId  nvarchar(200) NULL,
    ActionName       nvarchar(100) NOT NULL,
    EntityType       nvarchar(80) NOT NULL,
    EntityId         nvarchar(128) NULL,
    DetailsJson      nvarchar(max) NULL,
    CreatedAtUtc     datetime2(3) NOT NULL CONSTRAINT DF_AuditEvents_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_AuditEvents_DetailsJson CHECK (DetailsJson IS NULL OR ISJSON(DetailsJson) = 1)
);
GO
CREATE INDEX IX_AuditEvents_CreatedAt ON StaffPay.AuditEvents(CreatedAtUtc DESC);
GO

CREATE OR ALTER VIEW StaffPay.vw_PayrollHistory AS
SELECT
    a.AttendanceId,
    a.AttendanceDate,
    e.EmployeeId,
    e.EmployeeCode,
    e.FullName,
    e.Department,
    a.Status,
    a.TotalAmount,
    a.Notes
FROM StaffPay.Attendance AS a
INNER JOIN StaffPay.Employees AS e ON e.EmployeeId = a.EmployeeId;
GO

INSERT INTO StaffPay.SchemaMigrations(Version, AppliedBy)
SELECT N'001_initial_schema', SUSER_SNAME()
WHERE NOT EXISTS (SELECT 1 FROM StaffPay.SchemaMigrations WHERE Version = N'001_initial_schema');
GO

import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import sql from 'mssql';
import { AzureOpenAI } from 'openai';
import { DefaultAzureCredential, getBearerTokenProvider } from '@azure/identity';
import { createHash, randomUUID } from 'node:crypto';

/*
 * StaffPay Azure API
 * - Azure Static Web Apps supplies the Entra-authenticated principal in
 *   x-ms-client-principal.
 * - StaffPay roles are allow-listed in StaffPay.AppUsers and re-read from SQL
 *   for every API request (role changes therefore take effect immediately).
 * - The API remains same-origin at /api/... through Azure Static Web Apps.
 */

type StaffRole = 'ADMIN' | 'MANAGER' | 'PAYROLL' | 'PRODUCTION' | 'VIEWER';
type ClientPrincipal = {
  identityProvider: string;
  userId: string;
  userDetails: string;
  userRoles: string[];
};
type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  role: StaffRole;
  externalUserId: string;
  identityProvider: string;
};

const STAFF_ROLES: StaffRole[] = ['ADMIN', 'MANAGER', 'PAYROLL', 'PRODUCTION', 'VIEWER'];
const ACTIVE = 'IsActive = 1';
const sqlConfig: sql.config = {
  server: requiredEnv('AZURE_SQL_SERVER'),
  port: Number(process.env.AZURE_SQL_PORT || 1433),
  database: requiredEnv('AZURE_SQL_DATABASE'),
  authentication: { type: 'azure-active-directory-default', options: {} },
  options: { encrypt: true, trustServerCertificate: false, enableArithAbort: true },
  pool: { max: 12, min: 0, idleTimeoutMillis: 30000 },
  requestTimeout: 30000,
  connectionTimeout: 30000,
};

let poolPromise: Promise<sql.ConnectionPool> | undefined;
function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment setting: ${name}`);
  return value;
}
async function pool(): Promise<sql.ConnectionPool> {
  if (!poolPromise) {
    const connection = new sql.ConnectionPool(sqlConfig);
    poolPromise = connection.connect().catch((error) => {
      poolPromise = undefined;
      throw error;
    });
  }
  return poolPromise;
}
function json(status: number, body: unknown, extraHeaders: Record<string, string> = {}): HttpResponseInit {
  return {
    status,
    jsonBody: body,
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders },
  };
}
function fail(status: number, message: string): HttpResponseInit {
  return json(status, { error: message });
}
function str(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function dateOnly(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}
function parsePrincipal(request: HttpRequest): ClientPrincipal | null {
  const encoded = request.headers.get('x-ms-client-principal');
  if (!encoded) return null;
  try {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const raw = JSON.parse(decoded) as Partial<ClientPrincipal>;
    if (!raw.userId || !raw.userDetails || !raw.identityProvider) return null;
    const userRoles = Array.isArray(raw.userRoles) ? raw.userRoles.filter((r): r is string => typeof r === 'string') : [];
    if (!userRoles.some(role => role.toLowerCase() === 'authenticated')) return null;
    return {
      identityProvider: str(raw.identityProvider, 40).toLowerCase(),
      userId: str(raw.userId, 200),
      userDetails: str(raw.userDetails, 320),
      userRoles,
    };
  } catch {
    return null;
  }
}
function normalizedEmail(value: string): string {
  return value.trim().toLowerCase();
}
async function userForPrincipal(principal: ClientPrincipal): Promise<AuthUser | null> {
  const email = normalizedEmail(principal.userDetails);
  if (!email || !email.includes('@')) return null;
  const db = await pool();
  const request = db.request();
  request.input('email', sql.NVarChar(320), email);
  request.input('provider', sql.NVarChar(40), principal.identityProvider);
  const result = await request.query<{
    AppUserId: string; Email: string; DisplayName: string; RoleName: StaffRole;
    ExternalUserId: string | null; IdentityProvider: string;
  }>(`
    SELECT TOP (1) AppUserId, Email, DisplayName, RoleName, ExternalUserId, IdentityProvider
    FROM StaffPay.AppUsers
    WHERE EmailNormalized = LOWER(@email) AND ${ACTIVE}
      AND LOWER(IdentityProvider) IN (LOWER(@provider), 'aad', 'azureactivedirectory')
  `);
  const row = result.recordset[0];
  if (!row || !STAFF_ROLES.includes(row.RoleName)) return null;

  if (!row.ExternalUserId || row.ExternalUserId !== principal.userId) {
    const update = db.request();
    update.input('id', sql.UniqueIdentifier, row.AppUserId);
    update.input('externalId', sql.NVarChar(200), principal.userId);
    update.input('provider', sql.NVarChar(40), principal.identityProvider || 'aad');
    await update.query(`
      UPDATE StaffPay.AppUsers
      SET ExternalUserId = @externalId, IdentityProvider = @provider, UpdatedAtUtc = SYSUTCDATETIME()
      WHERE AppUserId = @id
    `);
  }
  return {
    id: row.AppUserId,
    email: row.Email,
    displayName: row.DisplayName,
    role: row.RoleName,
    externalUserId: principal.userId,
    identityProvider: principal.identityProvider,
  };
}
async function authorize(request: HttpRequest, allowed: StaffRole[]): Promise<AuthUser | HttpResponseInit> {
  const principal = parsePrincipal(request);
  if (!principal) return fail(401, 'Sign in with your Microsoft work account to continue.');
  const user = await userForPrincipal(principal);
  if (!user) return fail(403, 'Your Microsoft account does not have an active StaffPay role. Ask a StaffPay administrator to grant access.');
  if (!allowed.includes(user.role)) return fail(403, 'Your StaffPay role does not allow this action.');
  return user;
}
function isResponse(value: AuthUser | HttpResponseInit): value is HttpResponseInit {
  return !('email' in value);
}
function dbGuid(value: unknown): string | null {
  const v = str(value, 64);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v) ? v : null;
}
function hashRow(fileName: string, sheetName: string, rowNumber: number, raw: unknown): string {
  return createHash('sha256').update(`${fileName}|${sheetName}|${rowNumber}|${JSON.stringify(raw)}`).digest('hex');
}
function responseUser(user: AuthUser) {
  return { id: user.id, username: user.email, email: user.email, displayName: user.displayName, role: user.role };
}

async function getSnapshot(user: AuthUser) {
  const db = await pool();
  const [employees, rates, attendance, lines, production, imports, historical] = await Promise.all([
    db.request().query(`SELECT e.EmployeeId AS id, e.EmployeeCode AS employeeCode, e.FullName AS name, e.Department AS department, e.IsActive AS active,
      ${user.role === 'ADMIN' || user.role === 'PAYROLL' ? `b.AccountHolderName, b.BankName, b.AccountNumberLast4, b.IFSCCode, b.BranchName, b.UpiId` : `CAST(NULL AS nvarchar(100)) AS AccountHolderName, CAST(NULL AS nvarchar(100)) AS BankName, CAST(NULL AS char(4)) AS AccountNumberLast4, CAST(NULL AS nvarchar(11)) AS IFSCCode, CAST(NULL AS nvarchar(100)) AS BranchName, CAST(NULL AS nvarchar(100)) AS UpiId`}
      FROM StaffPay.Employees e LEFT JOIN StaffPay.EmployeeBankDetails b ON b.EmployeeId=e.EmployeeId ORDER BY e.FullName`),
    db.request().query(`SELECT r.WorkRateId AS id, r.WorkTypeId AS workTypeId, w.Name AS name, r.RateAmount AS amount, r.Unit AS unit, CONVERT(char(10),r.EffectiveFrom,23) AS effectiveFrom, CONVERT(char(10),r.EffectiveTo,23) AS effectiveTo FROM StaffPay.WorkRates r JOIN StaffPay.WorkTypes w ON w.WorkTypeId=r.WorkTypeId WHERE r.IsActive=1 AND w.IsActive=1 ORDER BY w.Name,r.EffectiveFrom DESC`),
    db.request().query(`SELECT AttendanceId AS id, EmployeeId AS employeeId, CONVERT(char(10),AttendanceDate,23) AS date, Status AS status, TotalAmount AS total, Notes AS notes, CreatedAtUtc AS createdAt FROM StaffPay.Attendance ORDER BY AttendanceDate DESC`),
    db.request().query(`SELECT AttendanceWorkItemId AS id, AttendanceId AS attendanceId, WorkRateId AS rateId, WorkTypeId AS workTypeId, WorkTypeNameSnapshot AS name, RateAtTime AS amount, UnitAtTime AS unit, Quantity AS quantity, LineAmount AS subtotal FROM StaffPay.AttendanceWorkItems`),
    db.request().query(`SELECT ProductionId AS id, CONVERT(char(10),ProductionDate,23) AS date, ItemName AS itemName, Unit AS unit, Quantity AS quantity, Notes AS notes, CreatedAtUtc AS createdAt FROM StaffPay.DailyProduction ORDER BY ProductionDate DESC`),
    db.request().query(`SELECT ImportBatchId AS id, FileName AS fileName, RowCount AS rowCount, SkippedDuplicates AS skippedDuplicates, ImportStatus AS status, CreatedAtUtc AS createdAt FROM StaffPay.HistoricalImportBatches ORDER BY CreatedAtUtc DESC`),
    db.request().query(`SELECT TOP (250) HistoricalRecordId AS id, ImportBatchId AS importBatchId, SourceFile AS sourceFile, SheetName AS sheetName, RowNumber AS rowNumber, RawDataJson AS rawDataJson, NormalizedDataJson AS normalizedDataJson, DataStatus AS dataStatus, MissingFieldsJson AS missingFieldsJson FROM StaffPay.HistoricalRecords ORDER BY CreatedAtUtc DESC`),
  ]);
  const workByAttendance = new Map<string, unknown[]>();
  for (const line of lines.recordset) {
    const list = workByAttendance.get(line.attendanceId) || [];
    list.push({ id: line.id, rateId: line.rateId, workTypeId: line.workTypeId, name: line.name, amount: line.amount, unit: line.unit, quantity: line.quantity, subtotal: line.subtotal });
    workByAttendance.set(line.attendanceId, list);
  }
  return {
    employees: employees.recordset.map((row: any) => ({
      id: row.id, employeeCode: row.employeeCode, name: row.name, department: row.department,
      active: row.active,
      bankDetails: [row.AccountHolderName,row.BankName,row.AccountNumberLast4,row.IFSCCode,row.BranchName,row.UpiId].some(Boolean)
        ? { accountHolderName: row.AccountHolderName || '', bankName: row.BankName || '', accountNumberLast4: row.AccountNumberLast4 || '', ifscCode: row.IFSCCode || '', branchName: row.BranchName || '', upiId: row.UpiId || '' }
        : null,
    })),
    rates: rates.recordset,
    attendance: attendance.recordset.map((row: any) => ({ ...row, workItems: workByAttendance.get(row.id) || [] })),
    production: production.recordset,
    imports: imports.recordset,
    historicalRecords: historical.recordset.map((row: any) => ({
      id: row.id, importBatchId: row.importBatchId, sourceFile: row.sourceFile,
      sheetName: row.sheetName, rowNumber: row.rowNumber,
      rawData: JSON.parse(row.rawDataJson), normalizedData: JSON.parse(row.normalizedDataJson),
      dataStatus: row.dataStatus, missingFields: JSON.parse(row.missingFieldsJson),
    })),
  };
}

async function getRoles(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const body = await request.json() as { userId?: string; userDetails?: string; identityProvider?: string };
    const email = normalizedEmail(str(body.userDetails, 320));
    if (!email.includes('@')) return json(200, { roles: [] });
    const db = await pool();
    const q = db.request();
    q.input('email', sql.NVarChar(320), email);
    q.input('provider', sql.NVarChar(40), str(body.identityProvider, 40) || 'aad');
    const result = await q.query<{ RoleName: StaffRole }>(`
      SELECT TOP (1) RoleName FROM StaffPay.AppUsers
      WHERE EmailNormalized = LOWER(@email) AND IsActive = 1
        AND LOWER(IdentityProvider) IN (LOWER(@provider), 'aad', 'azureactivedirectory')
    `);
    const role = result.recordset[0]?.RoleName;
    return json(200, { roles: role && STAFF_ROLES.includes(role) ? [role.toLowerCase()] : [] });
  } catch (error) {
    context.error('Entra role lookup failed', error);
    return json(200, { roles: [] });
  }
}

async function audit(user: AuthUser, action: string, entity: string, entityId?: string, details?: unknown) {
  const db = await pool();
  const req = db.request();
  req.input('email', sql.NVarChar(320), user.email);
  req.input('externalId', sql.NVarChar(200), user.externalUserId);
  req.input('action', sql.NVarChar(100), action);
  req.input('entity', sql.NVarChar(80), entity);
  req.input('entityId', sql.NVarChar(128), entityId || null);
  req.input('details', sql.NVarChar(sql.MAX), details === undefined ? null : JSON.stringify(details));
  await req.query(`INSERT INTO StaffPay.AuditEvents(ActorEmail,ActorExternalId,ActionName,EntityType,EntityId,DetailsJson) VALUES(@email,@externalId,@action,@entity,@entityId,@details)`);
}

async function createEmployee(body: any, user: AuthUser): Promise<HttpResponseInit> {
  const name = str(body?.name, 120);
  const employeeCode = str(body?.employeeCode, 40);
  const department = str(body?.department, 80) || 'Operations';
  if (!name || !employeeCode) return fail(400, 'Employee name and ID are required.');
  const db = await pool();
  const q = db.request();
  q.input('name', sql.NVarChar(120), name);
  q.input('code', sql.NVarChar(40), employeeCode);
  q.input('department', sql.NVarChar(80), department);
  try {
    const result = await q.query(`INSERT INTO StaffPay.Employees(EmployeeCode,FullName,Department) OUTPUT inserted.EmployeeId AS id, inserted.EmployeeCode AS employeeCode, inserted.FullName AS name, inserted.Department AS department, inserted.IsActive AS active VALUES(@code,@name,@department)`);
    await audit(user, 'EMPLOYEE_CREATE', 'Employee', result.recordset[0].id);
    return json(201, result.recordset[0]);
  } catch (error: any) {
    if (error?.number === 2627 || error?.number === 2601) return fail(409, 'That employee ID already exists.');
    throw error;
  }
}

async function addRate(body: any, user: AuthUser): Promise<HttpResponseInit> {
  const name = str(body?.name, 100);
  const amount = Number(body?.amount);
  const unit = str(body?.unit, 20);
  const effectiveFrom = dateOnly(body?.effectiveFrom) || new Date().toISOString().slice(0, 10);
  if (!name || !Number.isFinite(amount) || amount < 0 || !['shift','hour','piece','day','task'].includes(unit)) return fail(400, 'Provide a valid work type, rate and supported unit.');
  const db = await pool();
  const tx = new sql.Transaction(db);
  await tx.begin();
  try {
    const find = new sql.Request(tx);
    find.input('name', sql.NVarChar(100), name);
    let workType = await find.query<{ WorkTypeId: string }>(`SELECT TOP(1) WorkTypeId FROM StaffPay.WorkTypes WHERE Name=@name`);
    let workTypeId = workType.recordset[0]?.WorkTypeId;
    if (!workTypeId) {
      const addType = new sql.Request(tx);
      addType.input('name', sql.NVarChar(100), name);
      const created = await addType.query<{ WorkTypeId: string }>(`INSERT INTO StaffPay.WorkTypes(Name) OUTPUT inserted.WorkTypeId VALUES(@name)`);
      workTypeId = created.recordset[0].WorkTypeId;
    }
    const overlap = new sql.Request(tx);
    overlap.input('typeId', sql.UniqueIdentifier, workTypeId);
    overlap.input('from', sql.Date, effectiveFrom);
    const same = await overlap.query(`SELECT TOP(1) WorkRateId FROM StaffPay.WorkRates WHERE WorkTypeId=@typeId AND EffectiveFrom=@from`);
    if (same.recordset.length) {
      await tx.rollback();
      return fail(409, 'A rate already exists for this work type and effective date. Choose a different effective date.');
    }
    const next = new sql.Request(tx);
    next.input('typeId', sql.UniqueIdentifier, workTypeId);
    next.input('from', sql.Date, effectiveFrom);
    const nextStart = await next.query<{ NextStart: Date | null }>(`SELECT MIN(EffectiveFrom) AS NextStart FROM StaffPay.WorkRates WHERE WorkTypeId=@typeId AND EffectiveFrom>@from`);
    const endDate = nextStart.recordset[0]?.NextStart ? new Date(new Date(nextStart.recordset[0].NextStart).getTime() - 86400000) : null;
    const closePrior = new sql.Request(tx);
    closePrior.input('typeId', sql.UniqueIdentifier, workTypeId);
    closePrior.input('from', sql.Date, effectiveFrom);
    await closePrior.query(`UPDATE StaffPay.WorkRates SET EffectiveTo=DATEADD(day,-1,@from) WHERE WorkTypeId=@typeId AND EffectiveFrom<@from AND (EffectiveTo IS NULL OR EffectiveTo>=@from)`);
    if (endDate) {
      const closeNew = new sql.Request(tx);
      closeNew.input('typeId', sql.UniqueIdentifier, workTypeId);
      closeNew.input('from', sql.Date, effectiveFrom);
      closeNew.input('to', sql.Date, endDate.toISOString().slice(0,10));
      await closeNew.query(`UPDATE StaffPay.WorkRates SET EffectiveTo=DATEADD(day,-1,@from) WHERE WorkTypeId=@typeId AND EffectiveFrom<@from AND (EffectiveTo IS NULL OR EffectiveTo>=@from)`);
    }
    const ins = new sql.Request(tx);
    ins.input('typeId', sql.UniqueIdentifier, workTypeId);
    ins.input('amount', sql.Decimal(18,2), amount);
    ins.input('unit', sql.NVarChar(20), unit);
    ins.input('from', sql.Date, effectiveFrom);
    ins.input('to', sql.Date, endDate ? endDate.toISOString().slice(0,10) : null);
    const saved = await ins.query(`INSERT INTO StaffPay.WorkRates(WorkTypeId,RateAmount,Unit,EffectiveFrom,EffectiveTo,IsActive) OUTPUT inserted.WorkRateId AS id, inserted.WorkTypeId AS workTypeId, inserted.RateAmount AS amount, inserted.Unit AS unit, CONVERT(char(10),inserted.EffectiveFrom,23) AS effectiveFrom VALUES(@typeId,@amount,@unit,@from,@to,1)`);
    await tx.commit();
    await audit(user, 'WORK_RATE_CREATE', 'WorkRate', saved.recordset[0].id, { name, amount, unit, effectiveFrom });
    return json(201, { ...saved.recordset[0], name });
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

async function recordAttendance(body: any, user: AuthUser): Promise<HttpResponseInit> {
  const employeeId = dbGuid(body?.employeeId);
  const date = dateOnly(body?.date);
  const status = str(body?.status, 20);
  const notes = str(body?.notes, 500);
  const items = Array.isArray(body?.workItems) ? body.workItems : [];
  const allowedStatuses = ['Present','Half day','Absent','Paid leave','Unpaid leave'];
  if (!employeeId || !date || !allowedStatuses.includes(status)) return fail(400, 'Employee, date and valid attendance status are required.');
  if (!['Absent','Unpaid leave'].includes(status) && items.length === 0) return fail(400, 'Add at least one rated work item for paid attendance.');
  if (items.length > 50) return fail(400, 'A daily attendance record can contain at most 50 work types.');

  const db = await pool();
  const tx = new sql.Transaction(db);
  await tx.begin();
  try {
    const employeeCheck = new sql.Request(tx);
    employeeCheck.input('employeeId', sql.UniqueIdentifier, employeeId);
    const employee = await employeeCheck.query(`SELECT EmployeeId FROM StaffPay.Employees WHERE EmployeeId=@employeeId AND IsActive=1`);
    if (!employee.recordset.length) { await tx.rollback(); return fail(404, 'Employee does not exist or is inactive.'); }

    const resolved: Array<{rateId:string;typeId:string;name:string;amount:number;unit:string;quantity:number;subtotal:number}> = [];
    for (const item of items) {
      const rateId = dbGuid(item?.rateId);
      const quantity = Number(item?.quantity);
      if (!rateId || !Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) { await tx.rollback(); return fail(400, 'A work item has an invalid rate or quantity.'); }
      const rateRequest = new sql.Request(tx);
      rateRequest.input('rateId', sql.UniqueIdentifier, rateId);
      rateRequest.input('workDate', sql.Date, date);
      const rateResult = await rateRequest.query<{WorkRateId:string;WorkTypeId:string;Name:string;RateAmount:number;Unit:string}>(`
        SELECT TOP(1) r.WorkRateId,r.WorkTypeId,w.Name,r.RateAmount,r.Unit
        FROM StaffPay.WorkRates r JOIN StaffPay.WorkTypes w ON w.WorkTypeId=r.WorkTypeId
        WHERE r.WorkRateId=@rateId AND r.IsActive=1 AND w.IsActive=1 AND r.EffectiveFrom<=@workDate AND (r.EffectiveTo IS NULL OR r.EffectiveTo>=@workDate)
      `);
      const rate = rateResult.recordset[0];
      if (!rate) { await tx.rollback(); return fail(400, 'No configured rate is effective for the selected work date.'); }
      const subtotal = Math.round(rate.RateAmount * quantity * 100) / 100;
      resolved.push({ rateId: rate.WorkRateId, typeId: rate.WorkTypeId, name: rate.Name, amount: rate.RateAmount, unit: rate.Unit, quantity, subtotal });
    }
    const subtotal = resolved.reduce((sum, item) => sum + item.subtotal, 0);
    const total = ['Absent','Unpaid leave'].includes(status) ? 0 : Math.round(subtotal * (status === 'Half day' ? 0.5 : 1) * 100) / 100;
    const insert = new sql.Request(tx);
    insert.input('employeeId', sql.UniqueIdentifier, employeeId);
    insert.input('date', sql.Date, date);
    insert.input('status', sql.NVarChar(20), status);
    insert.input('notes', sql.NVarChar(500), notes || null);
    insert.input('total', sql.Decimal(18,2), total);
    const attendance = await insert.query<{AttendanceId:string}>(`INSERT INTO StaffPay.Attendance(EmployeeId,AttendanceDate,Status,Notes,TotalAmount) OUTPUT inserted.AttendanceId VALUES(@employeeId,@date,@status,@notes,@total)`);
    const attendanceId = attendance.recordset[0].AttendanceId;
    for (const item of resolved) {
      const line = new sql.Request(tx);
      line.input('attendanceId', sql.UniqueIdentifier, attendanceId);
      line.input('typeId', sql.UniqueIdentifier, item.typeId);
      line.input('rateId', sql.UniqueIdentifier, item.rateId);
      line.input('name', sql.NVarChar(100), item.name);
      line.input('rate', sql.Decimal(18,2), item.amount);
      line.input('unit', sql.NVarChar(20), item.unit);
      line.input('qty', sql.Decimal(18,4), item.quantity);
      line.input('amount', sql.Decimal(18,2), item.subtotal);
      await line.query(`INSERT INTO StaffPay.AttendanceWorkItems(AttendanceId,WorkTypeId,WorkRateId,WorkTypeNameSnapshot,RateAtTime,UnitAtTime,Quantity,LineAmount) VALUES(@attendanceId,@typeId,@rateId,@name,@rate,@unit,@qty,@amount)`);
    }
    await tx.commit();
    await audit(user, 'ATTENDANCE_CREATE', 'Attendance', attendanceId, { employeeId, date, status, total });
    return json(201, { id: attendanceId, employeeId, date, status, workItems: resolved.map(item => ({ rateId: item.rateId, workTypeId: item.typeId, name: item.name, amount: item.amount, unit: item.unit, quantity: item.quantity, subtotal: item.subtotal })), total, notes });
  } catch (error: any) {
    await tx.rollback();
    if (error?.number === 2627 || error?.number === 2601) return fail(409, 'Attendance already exists for this employee and date.');
    throw error;
  }
}

async function importHistorical(body: any, user: AuthUser): Promise<HttpResponseInit> {
  const fileName = str(body?.fileName, 260) || 'Historical workbook';
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  if (!rows.length || rows.length > 300) return fail(400, 'Import 1–300 parsed historical rows per batch.');
  const db = await pool();
  const tx = new sql.Transaction(db);
  await tx.begin();
  try {
    const newRows: any[] = [];
    let duplicates = 0;
    for (const row of rows) {
      const sheetName = str(row?.sheetName, 128) || 'Sheet1';
      const rowNumber = Number(row?.rowNumber) || 0;
      const rawData = row?.data && typeof row.data === 'object' ? row.data : {};
      const fingerprint = hashRow(fileName, sheetName, rowNumber, rawData);
      const exists = new sql.Request(tx);
      exists.input('fingerprint', sql.Char(64), fingerprint);
      const present = await exists.query(`SELECT TOP(1) HistoricalRecordId FROM StaffPay.HistoricalRecords WHERE RowFingerprint=@fingerprint`);
      if (present.recordset.length) { duplicates++; continue; }
      const keys = Object.keys(rawData);
      const pick = (terms: string[]) => {
        const key = keys.find(k => terms.some(t => k.toLowerCase().replace(/[^a-z0-9]/g, '').includes(t)));
        return key ? rawData[key] : undefined;
      };
      const employeeCode = str(pick(['employeeid','empid','staffid','employeecode','staffcode']), 50);
      const workType = str(pick(['worktype','workcategory','activity','task']), 100);
      const date = dateOnly(pick(['attendancedate','workdate','date']));
      const quantity = pick(['quantity','qty','units']);
      const rate = pick(['rate','wage','unitprice']);
      const amount = pick(['amount','payment','totalpay','salary','pay']);
      const missing: string[] = [];
      if (!employeeCode) missing.push('employee ID');
      if (!date) missing.push('date');
      if (!workType) missing.push('work type');
      if (quantity === undefined || quantity === null || quantity === '') missing.push('quantity');
      if ((rate === undefined || rate === null || rate === '') && (amount === undefined || amount === null || amount === '')) missing.push('rate or amount');
      let employeeId: string | null = null;
      if (employeeCode) {
        const empQ = new sql.Request(tx);
        empQ.input('code', sql.NVarChar(40), employeeCode);
        const emp = await empQ.query<{EmployeeId:string}>(`SELECT TOP(1) EmployeeId FROM StaffPay.Employees WHERE EmployeeCode=@code`);
        employeeId = emp.recordset[0]?.EmployeeId || null;
      }
      const dataStatus = missing.length ? 'INCOMPLETE' : employeeId ? 'COMPLETE' : 'NEEDS_REVIEW';
      newRows.push({ sheetName, rowNumber, rawData, normalized: { employeeCode, date, workType, quantity: quantity ?? null, rate: rate ?? null, amount: amount ?? null }, missing, employeeId, date, dataStatus, fingerprint });
    }
    const batchId = randomUUID();
    if (newRows.length) {
      const b = new sql.Request(tx);
      b.input('id', sql.UniqueIdentifier, batchId);
      b.input('file', sql.NVarChar(260), fileName);
      b.input('count', sql.Int, newRows.length);
      b.input('duplicates', sql.Int, duplicates);
      b.input('email', sql.NVarChar(320), user.email);
      await b.query(`INSERT INTO StaffPay.HistoricalImportBatches(ImportBatchId,FileName,RowCount,SkippedDuplicates,ImportStatus,ImportedByEmail) VALUES(@id,@file,@count,@duplicates,'IMPORTED_FOR_REVIEW',@email)`);
      for (const item of newRows) {
        const record = new sql.Request(tx);
        record.input('batch', sql.UniqueIdentifier, batchId);
        record.input('file', sql.NVarChar(260), fileName);
        record.input('sheet', sql.NVarChar(128), item.sheetName);
        record.input('row', sql.Int, item.rowNumber);
        record.input('raw', sql.NVarChar(sql.MAX), JSON.stringify(item.rawData));
        record.input('normalized', sql.NVarChar(sql.MAX), JSON.stringify(item.normalized));
        record.input('status', sql.NVarChar(20), item.dataStatus);
        record.input('missing', sql.NVarChar(sql.MAX), JSON.stringify(item.missing));
        record.input('employee', sql.UniqueIdentifier, item.employeeId);
        record.input('date', sql.Date, item.date);
        record.input('fingerprint', sql.Char(64), item.fingerprint);
        await record.query(`INSERT INTO StaffPay.HistoricalRecords(ImportBatchId,SourceFile,SheetName,RowNumber,RawDataJson,NormalizedDataJson,DataStatus,MissingFieldsJson,EmployeeId,AttendanceDate,RowFingerprint) VALUES(@batch,@file,@sheet,@row,@raw,@normalized,@status,@missing,@employee,@date,@fingerprint)`);
      }
    }
    await tx.commit();
    await audit(user, 'HISTORICAL_IMPORT', 'HistoricalImportBatch', newRows.length ? batchId : undefined, { imported: newRows.length, duplicates });
    return json(201, {
      batchId: newRows.length ? batchId : null,
      imported: newRows.length,
      duplicates,
      incomplete: newRows.filter(r => r.dataStatus === 'INCOMPLETE').length,
      needsReview: newRows.filter(r => r.dataStatus === 'NEEDS_REVIEW').length,
      complete: newRows.filter(r => r.dataStatus === 'COMPLETE').length,
    });
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

function deterministicExplanation(snapshot: any, question: string): string {
  const total = snapshot.attendance.reduce((sum: number, row: any) => sum + Number(row.total || 0), 0);
  const month = new Date().toISOString().slice(0, 7);
  const monthRows = snapshot.attendance.filter((row: any) => String(row.date).startsWith(month));
  const monthTotal = monthRows.reduce((sum: number, row: any) => sum + Number(row.total || 0), 0);
  return `I can answer from StaffPay's saved data for: “${question}”.\n\n` +
    `There are ${snapshot.employees.length} employee records, ${snapshot.attendance.length} attendance records, and ${snapshot.production.length} daily production records. ` +
    `The total of saved attendance payments is ${total.toFixed(2)}. The current month's saved attendance total is ${monthTotal.toFixed(2)} across ${monthRows.length} records. ` +
    `Historical Excel rows are stored separately and are not included in these payroll totals. ` +
    `To enable a generative explanation, configure the optional Azure OpenAI settings documented in the README.`;
}
let azureOpenAIClient: AzureOpenAI | null = null;
function getAzureOpenAIClient(): AzureOpenAI | null {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT;
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT;
  if (!endpoint || !deployment) return null;
  if (!azureOpenAIClient) {
    const credential = new DefaultAzureCredential();
    azureOpenAIClient = new AzureOpenAI({
      endpoint,
      deployment,
      apiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-10-21',
      azureADTokenProvider: getBearerTokenProvider(credential, 'https://cognitiveservices.azure.com/.default'),
    });
  }
  return azureOpenAIClient;
}
async function explain(body: any, user: AuthUser): Promise<HttpResponseInit> {
  const question = str(body?.question, 1000) || 'Summarize the latest payroll history.';
  const snapshot = await getSnapshot(user);
  const fallback = deterministicExplanation(snapshot, question);
  const client = getAzureOpenAIClient();
  if (!client) return json(200, { explanation: fallback, mode: 'deterministic-fallback' });
  try {
    const compact = {
      employees: snapshot.employees,
      attendance: snapshot.attendance.slice(0, 150),
      production: snapshot.production.slice(0, 100),
      historicalRows: snapshot.historicalRecords.slice(0, 50),
    };
    const completion = await client.chat.completions.create({
      model: process.env.AZURE_OPENAI_DEPLOYMENT!,
      messages: [
        { role: 'system', content: 'You are StaffPay payroll history explainer. Use only the supplied saved records. Never invent employee, rate, date, amount, tax or legal facts. Clearly distinguish current attendance/payroll from historical Excel imports. Currency: INR. Explain calculation logic plainly.' },
        { role: 'user', content: `Question: ${question}\n\nStaffPay records (JSON): ${JSON.stringify(compact)}` },
      ],
      max_tokens: 900,
      temperature: 0.2,
    });
    const explanation = completion.choices[0]?.message?.content || fallback;
    return json(200, { explanation, mode: 'azure-openai' });
  } catch (error) {
    contextFreeLog('Azure OpenAI explainer failed; returning deterministic summary.', error);
    return json(200, { explanation: fallback, mode: 'deterministic-fallback' });
  }
}
function contextFreeLog(message: string, error: unknown) {
  // Avoid logging any payroll payload or employee data.
  console.error(message, error instanceof Error ? error.message : 'unknown error');
}

async function dispatch(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/i, '').replace(/\/$/, '');
  const method = request.method.toUpperCase();

  // The rolesSource body must be read exactly once. Handle it before the
  // dispatcher parses ordinary API payloads.
  if (path.toLowerCase() === 'getroles' && method === 'POST') return getRoles(request, context);
  let body: Record<string, unknown> = {};
  if (['POST','PUT','PATCH'].includes(method)) {
    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      return fail(400, 'Request body must be valid JSON.');
    }
    if (!isJsonObject(parsedBody)) {
      return fail(400, 'Request body must be a JSON object.');
    }
    body = parsedBody;
  }
  if (path === '_healthcheck' && method === 'GET') return json(200, { message: 'Success', service: 'StaffPay Azure Functions API' });
  if (path === 'auth/bootstrap' && method === 'GET') return json(200, { provider: 'Microsoft Entra ID', mode: 'entra' });
  if (path === 'auth/login' && method === 'POST') return fail(410, 'Local username/password login has been replaced by Microsoft Entra ID. Use /.auth/login/aad.');
  if (path === 'auth/logout' && method === 'POST') return fail(410, 'Sign out using /.auth/logout.');
  if (path === 'auth/change-password' && method === 'POST') return fail(410, 'Passwords are managed by your Microsoft Entra administrator or organization self-service password reset.');
  if (path === 'auth/me' && method === 'GET') {
    const principal = parsePrincipal(request);
    if (!principal) return json(200, { user: null });
    const user = await userForPrincipal(principal);
    if (!user) return fail(403, 'Your Microsoft account is not yet assigned a StaffPay role. Ask the administrator to grant access.');
    return json(200, { user: responseUser(user) });
  }

  if (path === 'payroll' && method === 'GET') {
    const auth = await authorize(request, STAFF_ROLES);
    if (isResponse(auth)) return auth;
    if (auth.role === 'PRODUCTION') {
      const db = await pool();
      const production = await db.request().query(`SELECT ProductionId AS id, CONVERT(char(10),ProductionDate,23) AS date, ItemName AS itemName, Unit AS unit, Quantity AS quantity, Notes AS notes, CreatedAtUtc AS createdAt FROM StaffPay.DailyProduction ORDER BY ProductionDate DESC`);
      return json(200, { employees: [], rates: [], attendance: [], production: production.recordset, imports: [], historicalRecords: [] });
    }
    const snapshot = await getSnapshot(auth);
    if (auth.role !== 'ADMIN' && auth.role !== 'PAYROLL') snapshot.employees = snapshot.employees.map((employee: any) => ({ ...employee, bankDetails: null }));
    return json(200, snapshot);
  }

  if (path === 'employees' && method === 'POST') {
    const auth = await authorize(request, ['ADMIN','MANAGER']);
    return isResponse(auth) ? auth : createEmployee(body, auth);
  }
  const bankMatch = path.match(/^employees\/([^/]+)\/bank-details$/);
  if (bankMatch && method === 'PUT') {
    const auth = await authorize(request, ['ADMIN','PAYROLL']);
    if (isResponse(auth)) return auth;
    const employeeId = dbGuid(bankMatch[1]);
    if (!employeeId) return fail(400, 'Invalid employee ID.');
    const bankDetails = {
      accountHolderName: str(body?.accountHolderName, 100),
      bankName: str(body?.bankName, 100),
      accountNumberLast4: str(body?.accountNumberLast4, 4).replace(/\D/g, '').slice(-4),
      ifscCode: str(body?.ifscCode, 20).toUpperCase(),
      branchName: str(body?.branchName, 100),
      upiId: str(body?.upiId, 100),
    };
    if (!Object.values(bankDetails).some(Boolean)) return fail(400, 'Enter at least one bank detail.');
    if (bankDetails.accountNumberLast4 && !/^\d{4}$/.test(bankDetails.accountNumberLast4)) return fail(400, 'Enter exactly the last four account digits.');
    if (bankDetails.ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankDetails.ifscCode)) return fail(400, 'Enter a valid IFSC code.');
    const db = await pool();
    const q = db.request();
    q.input('id', sql.UniqueIdentifier, employeeId);
    q.input('holder', sql.NVarChar(100), bankDetails.accountHolderName || null);
    q.input('bank', sql.NVarChar(100), bankDetails.bankName || null);
    q.input('last4', sql.Char(4), bankDetails.accountNumberLast4 || null);
    q.input('ifsc', sql.NVarChar(11), bankDetails.ifscCode || null);
    q.input('branch', sql.NVarChar(100), bankDetails.branchName || null);
    q.input('upi', sql.NVarChar(100), bankDetails.upiId || null);
    const result = await q.query(`
      IF NOT EXISTS (SELECT 1 FROM StaffPay.Employees WHERE EmployeeId=@id AND IsActive=1)
        SELECT CAST(0 AS int) AS Updated;
      ELSE IF EXISTS (SELECT 1 FROM StaffPay.EmployeeBankDetails WHERE EmployeeId=@id)
      BEGIN
        UPDATE StaffPay.EmployeeBankDetails SET AccountHolderName=@holder,BankName=@bank,AccountNumberLast4=@last4,IFSCCode=@ifsc,BranchName=@branch,UpiId=@upi,UpdatedAtUtc=SYSUTCDATETIME() WHERE EmployeeId=@id;
        SELECT CAST(1 AS int) AS Updated;
      END
      ELSE
      BEGIN
        INSERT INTO StaffPay.EmployeeBankDetails(EmployeeId,AccountHolderName,BankName,AccountNumberLast4,IFSCCode,BranchName,UpiId) VALUES(@id,@holder,@bank,@last4,@ifsc,@branch,@upi);
        SELECT CAST(1 AS int) AS Updated;
      END
    `);
    if (!result.recordset[0]?.Updated) return fail(404, 'Employee not found or inactive.');
    await audit(auth, 'EMPLOYEE_BANK_DETAILS_UPDATE', 'Employee', employeeId);
    return json(200, { success: true, bankDetails });
  }
  if (bankMatch && method === 'DELETE') {
    const auth = await authorize(request, ['ADMIN','PAYROLL']);
    if (isResponse(auth)) return auth;
    const employeeId = dbGuid(bankMatch[1]);
    if (!employeeId) return fail(400, 'Invalid employee ID.');
    const db = await pool();
    const q = db.request(); q.input('id', sql.UniqueIdentifier, employeeId);
    const employee = await q.query(`SELECT EmployeeId FROM StaffPay.Employees WHERE EmployeeId=@id`);
    if (!employee.recordset.length) return fail(404, 'Employee not found.');
    await q.query(`DELETE FROM StaffPay.EmployeeBankDetails WHERE EmployeeId=@id`);
    await audit(auth, 'EMPLOYEE_BANK_DETAILS_CLEAR', 'Employee', employeeId);
    return json(200, { success: true });
  }
  const employeeMatch = path.match(/^employees\/([^/]+)$/);
  if (employeeMatch && method === 'DELETE') {
    const auth = await authorize(request, ['ADMIN','MANAGER']);
    if (isResponse(auth)) return auth;
    const employeeId = dbGuid(employeeMatch[1]);
    if (!employeeId) return fail(400, 'Invalid employee ID.');
    const db = await pool(); const q = db.request(); q.input('id', sql.UniqueIdentifier, employeeId);
    const result = await q.query(`UPDATE StaffPay.Employees SET IsActive=0, UpdatedAtUtc=SYSUTCDATETIME() WHERE EmployeeId=@id AND IsActive=1`);
    if (!result.rowsAffected[0]) return fail(404, 'Employee not found or already inactive.');
    await audit(auth, 'EMPLOYEE_DEACTIVATE', 'Employee', employeeId);
    return json(200, { success: true });
  }

  if (path === 'rates' && method === 'POST') {
    const auth = await authorize(request, ['ADMIN','MANAGER']);
    return isResponse(auth) ? auth : addRate(body, auth);
  }
  const rateMatch = path.match(/^rates\/([^/]+)$/);
  if (rateMatch && method === 'DELETE') {
    const auth = await authorize(request, ['ADMIN','MANAGER']);
    if (isResponse(auth)) return auth;
    const rateId = dbGuid(rateMatch[1]);
    if (!rateId) return fail(400, 'Invalid rate ID.');
    const db = await pool(); const q = db.request(); q.input('id', sql.UniqueIdentifier, rateId);
    const check = await q.query(`SELECT COUNT(*) AS Count FROM StaffPay.AttendanceWorkItems WHERE WorkRateId=@id`);
    if (check.recordset[0].Count > 0) return fail(409, 'This rate is referenced by saved attendance. Mark it inactive or set an end date instead of deleting historical rate data.');
    const del = db.request(); del.input('id', sql.UniqueIdentifier, rateId);
    // Soft-deactivate without rewriting the historical effective-date interval.
    // This also works for future-dated rates where today's date precedes EffectiveFrom.
    const result = await del.query(`UPDATE StaffPay.WorkRates SET IsActive=0 WHERE WorkRateId=@id`);
    if (!result.rowsAffected[0]) return fail(404, 'Work rate not found.');
    await audit(auth, 'WORK_RATE_DEACTIVATE', 'WorkRate', rateId);
    return json(200, { success: true });
  }

  if (path === 'attendance' && method === 'POST') {
    const auth = await authorize(request, ['ADMIN','MANAGER','PAYROLL']);
    return isResponse(auth) ? auth : recordAttendance(body, auth);
  }
  if (path === 'production' && method === 'POST') {
    const auth = await authorize(request, ['ADMIN','MANAGER','PRODUCTION']);
    if (isResponse(auth)) return auth;
    const date = dateOnly(body?.date);
    const itemName = str(body?.itemName, 100);
    const unit = str(body?.unit, 30);
    const quantity = Number(body?.quantity);
    const notes = str(body?.notes, 300);
    if (!date || !itemName || !unit || !Number.isFinite(quantity) || quantity <= 0 || quantity > 100000000) return fail(400, 'Enter a valid date, item, unit and positive quantity.');
    const db = await pool(); const q = db.request();
    q.input('date', sql.Date, date); q.input('name', sql.NVarChar(100), itemName);
    q.input('unit', sql.NVarChar(30), unit); q.input('qty', sql.Decimal(18,4), quantity); q.input('notes', sql.NVarChar(300), notes || null);
    const result = await q.query(`INSERT INTO StaffPay.DailyProduction(ProductionDate,ItemName,Unit,Quantity,Notes) OUTPUT inserted.ProductionId AS id, CONVERT(char(10),inserted.ProductionDate,23) AS date, inserted.ItemName AS itemName, inserted.Unit AS unit, inserted.Quantity AS quantity, inserted.Notes AS notes VALUES(@date,@name,@unit,@qty,@notes)`);
    await audit(auth, 'DAILY_PRODUCTION_CREATE', 'DailyProduction', result.recordset[0].id);
    return json(201, result.recordset[0]);
  }
  if (path === 'import/historical' && method === 'POST') {
    const auth = await authorize(request, ['ADMIN','PAYROLL']);
    return isResponse(auth) ? auth : importHistorical(body, auth);
  }
  if (path === 'explain' && method === 'POST') {
    const auth = await authorize(request, ['ADMIN','MANAGER','PAYROLL','VIEWER']);
    return isResponse(auth) ? auth : explain(body, auth);
  }

  if (path === 'admin/users' && method === 'GET') {
    const auth = await authorize(request, ['ADMIN']);
    if (isResponse(auth)) return auth;
    const db = await pool();
    const result = await db.request().query(`SELECT AppUserId AS id, Email AS username, Email AS email, DisplayName AS displayName, RoleName AS role, IsActive AS active, CreatedAtUtc AS createdAt FROM StaffPay.AppUsers ORDER BY Email`);
    return json(200, { users: result.recordset });
  }
  if (path === 'admin/users' && method === 'POST') {
    const auth = await authorize(request, ['ADMIN']);
    if (isResponse(auth)) return auth;
    const email = normalizedEmail(str(body?.email || body?.username, 320));
    const displayName = str(body?.displayName, 160) || email;
    const role = str(body?.role, 20).toUpperCase() as StaffRole;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid Microsoft work-account email.');
    if (!STAFF_ROLES.includes(role)) return fail(400, 'Select a valid StaffPay role.');
    const db = await pool(); const q = db.request();
    q.input('provider', sql.NVarChar(40), 'aad'); q.input('email', sql.NVarChar(320), email);
    q.input('name', sql.NVarChar(160), displayName); q.input('role', sql.NVarChar(20), role);
    try {
      const result = await q.query(`INSERT INTO StaffPay.AppUsers(IdentityProvider,Email,DisplayName,RoleName,IsActive) OUTPUT inserted.AppUserId AS id, inserted.Email AS username, inserted.Email AS email, inserted.DisplayName AS displayName, inserted.RoleName AS role, inserted.IsActive AS active VALUES(@provider,@email,@name,@role,1)`);
      await audit(auth, 'APP_USER_CREATE', 'AppUser', result.recordset[0].id, { email, role });
      return json(201, result.recordset[0]);
    } catch (error: any) {
      if (error?.number === 2627 || error?.number === 2601) return fail(409, 'That Entra email already has a StaffPay access record.');
      throw error;
    }
  }
  const userMatch = path.match(/^admin\/users\/([^/]+)$/);
  if (userMatch && method === 'PUT') {
    const auth = await authorize(request, ['ADMIN']);
    if (isResponse(auth)) return auth;
    const id = dbGuid(userMatch[1]);
    if (!id) return fail(400, 'Invalid StaffPay user ID.');
    const email = normalizedEmail(str(body?.email || body?.username, 320));
    const displayName = str(body?.displayName, 160);
    const roleValue = str(body?.role, 20).toUpperCase();
    const role = roleValue ? roleValue as StaffRole : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid Microsoft work-account email.');
    if (role && !STAFF_ROLES.includes(role)) return fail(400, 'Select a valid StaffPay role.');
    const db = await pool();
    const existing = await db.request().input('id', sql.UniqueIdentifier, id).query(`SELECT RoleName,IsActive FROM StaffPay.AppUsers WHERE AppUserId=@id`);
    const target = existing.recordset[0];
    if (!target) return fail(404, 'StaffPay user not found.');
    const isActive = typeof body?.active === 'boolean' ? body.active : Boolean(target.IsActive);
    if (id === auth.id && (!isActive || (role && role !== 'ADMIN'))) return fail(400, 'You cannot remove your own active administrator access.');
    if (target.RoleName === 'ADMIN' && target.IsActive && (!isActive || (role && role !== 'ADMIN'))) {
      const activeAdmins = await db.request().query(`SELECT COUNT(*) AS ActiveAdmins FROM StaffPay.AppUsers WHERE RoleName='ADMIN' AND IsActive=1`);
      if (activeAdmins.recordset[0].ActiveAdmins <= 1) return fail(400, 'At least one active administrator must remain.');
    }
    const q = db.request();
    q.input('id', sql.UniqueIdentifier, id); q.input('email', sql.NVarChar(320), email || null);
    q.input('name', sql.NVarChar(160), displayName || null); q.input('role', sql.NVarChar(20), role || null); q.input('active', sql.Bit, isActive);
    try {
      const result = await q.query(`UPDATE StaffPay.AppUsers SET Email=COALESCE(@email,Email),DisplayName=COALESCE(@name,DisplayName),RoleName=COALESCE(@role,RoleName),IsActive=@active,UpdatedAtUtc=SYSUTCDATETIME() WHERE AppUserId=@id`);
      if (!result.rowsAffected[0]) return fail(404, 'StaffPay user not found.');
      await audit(auth, 'APP_USER_UPDATE', 'AppUser', id, { email, role, active: isActive });
      return json(200, { success: true });
    } catch (error: any) {
      if (error?.number === 2627 || error?.number === 2601) return fail(409, 'That email already has a StaffPay access record.');
      throw error;
    }
  }
  if (path.startsWith('admin/users/') && path.endsWith('/reset-password') && method === 'POST') {
    return fail(410, 'StaffPay no longer stores passwords. Reset the account through Microsoft Entra ID or your organization’s self-service password reset.');
  }

  return fail(404, `No StaffPay API route for ${method} /api/${path}`);
}

app.http('StaffPayApi', {
  route: '{*path}',
  methods: ['GET','POST','PUT','PATCH','DELETE'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    try {
      return await dispatch(request, context);
    } catch (error: any) {
      context.error('StaffPay API request failed', { path: request.url, message: error?.message, number: error?.number });
      return fail(500, 'StaffPay could not complete the request. Check Application Insights for the correlation details.');
    }
  },
});

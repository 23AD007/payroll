import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const inputPath = process.argv[2] || 'migration-input/appdeploy-snapshot.json';
const required = ['employees', 'rates', 'attendance', 'production', 'imports', 'historicalRecords'];
const snapshot = JSON.parse(await fs.readFile(inputPath, 'utf8'));
for (const key of required) {
  if (!Array.isArray(snapshot[key])) throw new Error(`Snapshot is missing an array named "${key}".`);
}

const config = {
  server: process.env.AZURE_SQL_SERVER,
  port: Number(process.env.AZURE_SQL_PORT || 1433),
  database: process.env.AZURE_SQL_DATABASE,
  authentication: { type: 'azure-active-directory-default' },
  options: { encrypt: true, trustServerCertificate: false, enableArithAbort: true },
  pool: { max: 4, min: 0, idleTimeoutMillis: 30000 },
};
const dryRun = process.argv.includes('--dry-run');
const counts = { employees: 0, workTypes: 0, rates: 0, attendance: 0, attendanceWorkItems: 0, production: 0, importBatches: 0, historicalRecords: 0, skipped: 0 };
const employeeIds = new Map();
const workTypeIds = new Map();
const rateIds = new Map();
const batchIds = new Map();

async function findByLegacy(table, idColumn, legacyId) {
  const q = pool.request();
  q.input('legacyId', sql.NVarChar(160), String(legacyId));
  const result = await q.query(`SELECT TOP(1) ${idColumn} AS id FROM ${table} WHERE LegacyId=@legacyId`);
  return result.recordset[0]?.id || null;
}
async function insertEmployee(employee) {
  const legacyId = String(employee.id ?? employee.employeeCode);
  const q = pool.request();
  q.input('legacyId', sql.NVarChar(160), legacyId);
  q.input('code', sql.NVarChar(40), String(employee.employeeCode || '').trim());
  q.input('name', sql.NVarChar(120), String(employee.name || '').trim());
  q.input('department', sql.NVarChar(80), String(employee.department || 'Operations').trim());
  q.input('active', sql.Bit, Boolean(employee.active));
  const result = await q.query(`
    IF EXISTS (SELECT 1 FROM StaffPay.Employees WHERE LegacyId=@legacyId)
      UPDATE StaffPay.Employees SET EmployeeCode=@code,FullName=@name,Department=@department,IsActive=@active,UpdatedAtUtc=SYSUTCDATETIME() WHERE LegacyId=@legacyId;
    ELSE
    BEGIN
      IF EXISTS (SELECT 1 FROM StaffPay.Employees WHERE EmployeeCode=@code AND LegacyId IS NULL)
        UPDATE StaffPay.Employees SET LegacyId=@legacyId,FullName=@name,Department=@department,IsActive=@active,UpdatedAtUtc=SYSUTCDATETIME() WHERE EmployeeCode=@code AND LegacyId IS NULL;
      ELSE IF NOT EXISTS (SELECT 1 FROM StaffPay.Employees WHERE EmployeeCode=@code)
        INSERT INTO StaffPay.Employees(EmployeeCode,FullName,Department,IsActive,LegacyId)
        VALUES(@code,@name,@department,@active,@legacyId);
    END;
    SELECT TOP(1) EmployeeId AS id FROM StaffPay.Employees WHERE LegacyId=@legacyId;
  `);
  const id = result.recordset[0]?.id;
  if (!id) throw new Error(`Could not import employee ${employee.employeeCode || legacyId}. EmployeeCode may conflict with a different row.`);
  const bank = employee.bankDetails || null;
  const holder = String(bank?.accountHolderName || '').trim();
  const bankName = String(bank?.bankName || '').trim();
  const last4 = String(bank?.accountNumberLast4 || '').replace(/\D/g, '').slice(-4);
  const ifsc = String(bank?.ifscCode || '').trim().toUpperCase();
  const branch = String(bank?.branchName || '').trim();
  const upi = String(bank?.upiId || '').trim();
  const hasBank = Boolean(holder || bankName || last4 || ifsc || branch || upi);
  const bankQ = pool.request();
  bankQ.input('employeeId', sql.UniqueIdentifier, id);
  if (hasBank) {
    bankQ.input('holder', sql.NVarChar(100), holder || null);
    bankQ.input('bank', sql.NVarChar(100), bankName || null);
    bankQ.input('last4', sql.Char(4), last4 || null);
    bankQ.input('ifsc', sql.NVarChar(11), ifsc || null);
    bankQ.input('branch', sql.NVarChar(100), branch || null);
    bankQ.input('upi', sql.NVarChar(100), upi || null);
    await bankQ.query(`IF EXISTS (SELECT 1 FROM StaffPay.EmployeeBankDetails WHERE EmployeeId=@employeeId)
      UPDATE StaffPay.EmployeeBankDetails SET AccountHolderName=@holder,BankName=@bank,AccountNumberLast4=@last4,IFSCCode=@ifsc,BranchName=@branch,UpiId=@upi,UpdatedAtUtc=SYSUTCDATETIME() WHERE EmployeeId=@employeeId;
      ELSE INSERT INTO StaffPay.EmployeeBankDetails(EmployeeId,AccountHolderName,BankName,AccountNumberLast4,IFSCCode,BranchName,UpiId) VALUES(@employeeId,@holder,@bank,@last4,@ifsc,@branch,@upi);`);
  } else {
    await bankQ.query(`DELETE FROM StaffPay.EmployeeBankDetails WHERE EmployeeId=@employeeId`);
  }
  if (!employeeIds.has(legacyId)) counts.employees++;
  employeeIds.set(legacyId, id);
  return id;
}
async function ensureWorkType(workTypeId, name) {
  const legacyId = String(workTypeId || `name:${String(name).trim().toLowerCase()}`);
  if (workTypeIds.has(legacyId)) return workTypeIds.get(legacyId);
  let id = await findByLegacy('StaffPay.WorkTypes', 'WorkTypeId', legacyId);
  if (!id) {
    const q = pool.request(); q.input('legacyId', sql.NVarChar(160), legacyId); q.input('name', sql.NVarChar(100), String(name || 'Unspecified').trim());
    const result = await q.query(`
      IF EXISTS (SELECT 1 FROM StaffPay.WorkTypes WHERE Name=@name AND LegacyId IS NULL)
        UPDATE StaffPay.WorkTypes SET LegacyId=@legacyId WHERE Name=@name AND LegacyId IS NULL;
      IF NOT EXISTS (SELECT 1 FROM StaffPay.WorkTypes WHERE LegacyId=@legacyId)
        INSERT INTO StaffPay.WorkTypes(Name,LegacyId) VALUES(@name,@legacyId);
      SELECT TOP(1) WorkTypeId AS id FROM StaffPay.WorkTypes WHERE LegacyId=@legacyId;
    `);
    id = result.recordset[0]?.id;
    if (!id) throw new Error(`Could not create work type ${name}.`);
    counts.workTypes++;
  }
  workTypeIds.set(legacyId, id);
  return id;
}

if (dryRun) {
  const duplicateValues = (values) => {
    const counts = new Map();
    for (const value of values) {
      if (value === null || value === undefined || value === '') continue;
      const key = String(value).trim().toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()].filter(([, count]) => count > 1).map(([value, count]) => ({ value, count }));
  };
  const employeeKeys = new Set(snapshot.employees.map(e => String(e.id ?? '')).filter(Boolean));
  const rateKeys = new Set(snapshot.rates.map(r => String(r.id ?? '')).filter(Boolean));
  const attendanceKeys = snapshot.attendance.map(a => `${a.employeeId}|${a.date}`);
  const rateDateKeys = snapshot.rates.map(r => `${r.workTypeId || r.name}|${r.effectiveFrom || String(r.createdAt || '').slice(0, 10)}`);
  const missingEmployeeRefs = snapshot.attendance.filter(a => !employeeKeys.has(String(a.employeeId))).length;
  const missingRateRefs = snapshot.attendance.reduce((n, a) => n + (Array.isArray(a.workItems) ? a.workItems.filter(w => w.rateId && !rateKeys.has(String(w.rateId))).length : 0), 0);
  const duplicateEmployeeCodes = duplicateValues(snapshot.employees.map(e => e.employeeCode));
  const duplicateRateDates = duplicateValues(rateDateKeys);
  const duplicateAttendanceDays = duplicateValues(attendanceKeys);
  const preflight = {
    missingEmployeeRefs,
    missingRateRefs,
    duplicateEmployeeCodes,
    duplicateRateWorkTypeDates: duplicateRateDates,
    duplicateEmployeeAttendanceDays: duplicateAttendanceDays,
  };
  const warnings = [
    'No database writes were performed.',
    'Employee IDs and work-rate references will be reconciled during the real import.',
    'Historical rows are imported as history only; they do not become live attendance or payroll.'
  ];
  if (missingEmployeeRefs) warnings.push(`${missingEmployeeRefs} attendance rows reference an employee missing from the export.`);
  if (missingRateRefs) warnings.push(`${missingRateRefs} attendance work lines reference a rate missing from the export; snapshot rate values will still be retained if the importer supports the row.`);
  if (duplicateEmployeeCodes.length) warnings.push('Duplicate employee codes conflict with the Azure SQL unique employee code constraint. Resolve these before import.');
  if (duplicateRateDates.length) warnings.push('Multiple rates share the same work type and effective date. Resolve these before import to avoid the unique rate-date constraint.');
  if (duplicateAttendanceDays.length) warnings.push('Multiple attendance rows share an employee/date pair. Resolve these before import to avoid the unique attendance constraint.');
  console.log(JSON.stringify({
    mode: 'dry-run',
    exportedAt: snapshot.exportedAt || null,
    counts: Object.fromEntries(required.map(key => [key, snapshot[key].length])),
    preflight,
    warnings
  }, null, 2));
  process.exit(0);
}

// Load the SQL driver only for a real import. Dry-run can validate the snapshot
// without a database, driver installation, or Azure identity.
const { default: sql } = await import('mssql');

if (!config.server || !config.database) {
  throw new Error('Set AZURE_SQL_SERVER and AZURE_SQL_DATABASE before running the importer. Use Entra/passwordless authentication.');
}
const pool = await sql.connect(config);

try {
  // Employees first so attendance/historical rows can resolve employee IDs.
  for (const employee of snapshot.employees) await insertEmployee(employee);

  // Work types are derived from rate snapshots; old WorkType IDs are retained as LegacyId.
  for (const rate of snapshot.rates) {
    const typeId = await ensureWorkType(rate.workTypeId || rate.id, rate.name);
    const legacyRateId = String(rate.id ?? `${rate.name}:${rate.effectiveFrom || rate.createdAt}`);
    let rateId = await findByLegacy('StaffPay.WorkRates', 'WorkRateId', legacyRateId);
    const q = pool.request();
    q.input('legacyId', sql.NVarChar(160), legacyRateId);
    q.input('typeId', sql.UniqueIdentifier, typeId);
    q.input('amount', sql.Decimal(18,2), Number(rate.amount));
    q.input('unit', sql.NVarChar(20), String(rate.unit || 'shift'));
    q.input('from', sql.Date, String(rate.effectiveFrom || rate.createdAt?.slice(0,10) || new Date().toISOString().slice(0,10)));
    q.input('to', sql.Date, rate.effectiveTo || null);
    const result = await q.query(`
      IF EXISTS (SELECT 1 FROM StaffPay.WorkRates WHERE LegacyId=@legacyId)
        UPDATE StaffPay.WorkRates SET WorkTypeId=@typeId,RateAmount=@amount,Unit=@unit,EffectiveFrom=@from,EffectiveTo=@to,IsActive=1 WHERE LegacyId=@legacyId;
      ELSE
        INSERT INTO StaffPay.WorkRates(WorkTypeId,RateAmount,Unit,EffectiveFrom,EffectiveTo,IsActive,LegacyId)
        VALUES(@typeId,@amount,@unit,@from,@to,1,@legacyId);
      SELECT TOP(1) WorkRateId AS id FROM StaffPay.WorkRates WHERE LegacyId=@legacyId;
    `);
    rateId = result.recordset[0]?.id;
    if (!rateId) throw new Error(`Could not import work rate ${legacyRateId}.`);
    counts.rates++;
    rateIds.set(legacyRateId, rateId);
  }

  // Attendance and child work lines are imported transactionally, per attendance row.
  for (const entry of snapshot.attendance) {
    const legacyId = String(entry.id ?? `${entry.employeeId}:${entry.date}`);
    let attendanceId = await findByLegacy('StaffPay.Attendance', 'AttendanceId', legacyId);
    if (attendanceId) { counts.skipped++; continue; }
    const employeeId = employeeIds.get(String(entry.employeeId));
    if (!employeeId) { console.warn(`SKIP attendance ${legacyId}: employee ${entry.employeeId} was not mapped.`); counts.skipped++; continue; }
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const q = new sql.Request(tx);
      q.input('legacyId', sql.NVarChar(160), legacyId);
      q.input('employeeId', sql.UniqueIdentifier, employeeId);
      q.input('date', sql.Date, String(entry.date));
      q.input('status', sql.NVarChar(20), String(entry.status));
      q.input('notes', sql.NVarChar(500), entry.notes || null);
      q.input('total', sql.Decimal(18,2), Number(entry.total || 0));
      const inserted = await q.query(`INSERT INTO StaffPay.Attendance(EmployeeId,AttendanceDate,Status,Notes,TotalAmount,LegacyId) OUTPUT inserted.AttendanceId AS id VALUES(@employeeId,@date,@status,@notes,@total,@legacyId)`);
      attendanceId = inserted.recordset[0].id;
      counts.attendance++;
      const lines = Array.isArray(entry.workItems) ? entry.workItems : [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const typeId = await ensureWorkType(line.workTypeId || line.rateId, line.name);
        const sourceRateId = String(line.rateId || '');
        const mappedRateId = rateIds.get(sourceRateId) || null;
        const lineQ = new sql.Request(tx);
        lineQ.input('attendanceId', sql.UniqueIdentifier, attendanceId);
        lineQ.input('typeId', sql.UniqueIdentifier, typeId);
        lineQ.input('rateId', sql.UniqueIdentifier, mappedRateId);
        lineQ.input('name', sql.NVarChar(100), String(line.name || 'Unspecified'));
        lineQ.input('rate', sql.Decimal(18,2), Number(line.amount || 0));
        lineQ.input('unit', sql.NVarChar(20), String(line.unit || 'shift'));
        lineQ.input('quantity', sql.Decimal(18,4), Number(line.quantity || 0));
        lineQ.input('amount', sql.Decimal(18,2), Number(line.subtotal || 0));
        lineQ.input('legacyId', sql.NVarChar(160), `${legacyId}:${i}`);
        await lineQ.query(`INSERT INTO StaffPay.AttendanceWorkItems(AttendanceId,WorkTypeId,WorkRateId,WorkTypeNameSnapshot,RateAtTime,UnitAtTime,Quantity,LineAmount,LegacyId) VALUES(@attendanceId,@typeId,@rateId,@name,@rate,@unit,@quantity,@amount,@legacyId)`);
        counts.attendanceWorkItems++;
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  for (const row of snapshot.production) {
    const legacyId = String(row.id ?? `${row.date}:${row.itemName}:${row.quantity}`);
    const existing = await findByLegacy('StaffPay.DailyProduction', 'ProductionId', legacyId);
    if (existing) { counts.skipped++; continue; }
    const q = pool.request();
    q.input('legacyId', sql.NVarChar(160), legacyId);
    q.input('date', sql.Date, String(row.date)); q.input('name', sql.NVarChar(100), String(row.itemName));
    q.input('unit', sql.NVarChar(30), String(row.unit)); q.input('quantity', sql.Decimal(18,4), Number(row.quantity));
    q.input('notes', sql.NVarChar(300), row.notes || null);
    await q.query(`INSERT INTO StaffPay.DailyProduction(ProductionDate,ItemName,Unit,Quantity,Notes,LegacyId) VALUES(@date,@name,@unit,@quantity,@notes,@legacyId)`);
    counts.production++;
  }

  for (const batch of snapshot.imports) {
    const legacyId = String(batch.id ?? batch.fileName);
    let batchId = await findByLegacy('StaffPay.HistoricalImportBatches', 'ImportBatchId', legacyId);
    if (!batchId) {
      const q = pool.request(); q.input('legacyId', sql.NVarChar(160), legacyId);
      q.input('file', sql.NVarChar(260), String(batch.fileName || 'Historical workbook'));
      q.input('rowCount', sql.Int, Number(batch.rowCount || 0));
      q.input('skipped', sql.Int, Number(batch.skippedDuplicates || 0));
      q.input('status', sql.NVarChar(40), String(batch.status || 'IMPORTED_FOR_REVIEW'));
      const result = await q.query(`INSERT INTO StaffPay.HistoricalImportBatches(FileName,RowCount,SkippedDuplicates,ImportStatus,LegacyId) OUTPUT inserted.ImportBatchId AS id VALUES(@file,@rowCount,@skipped,@status,@legacyId)`);
      batchId = result.recordset[0].id;
      counts.importBatches++;
    } else counts.skipped++;
    batchIds.set(legacyId, batchId);
  }

  for (const row of snapshot.historicalRecords) {
    const legacyId = String(row.id ?? `${row.sourceFile}:${row.sheetName}:${row.rowNumber}`);
    const existing = await findByLegacy('StaffPay.HistoricalRecords', 'HistoricalRecordId', legacyId);
    if (existing) { counts.skipped++; continue; }
    const batchKey = String(row.importBatchId || '');
    let batchId = batchIds.get(batchKey) || await findByLegacy('StaffPay.HistoricalImportBatches', 'ImportBatchId', batchKey);
    if (!batchId) {
      const qBatch = pool.request(); qBatch.input('legacyId', sql.NVarChar(160), batchKey || `auto:${row.sourceFile}`);
      qBatch.input('file', sql.NVarChar(260), String(row.sourceFile || 'Historical workbook'));
      qBatch.input('rowCount', sql.Int, 0); qBatch.input('skipped', sql.Int, 0); qBatch.input('status', sql.NVarChar(40), 'IMPORTED_FOR_REVIEW');
      const created = await qBatch.query(`INSERT INTO StaffPay.HistoricalImportBatches(FileName,RowCount,SkippedDuplicates,ImportStatus,LegacyId) OUTPUT inserted.ImportBatchId AS id VALUES(@file,@rowCount,@skipped,@status,@legacyId)`);
      batchId = created.recordset[0].id;
      batchIds.set(batchKey, batchId);
      counts.importBatches++;
    }
    const raw = row.rawData ?? {};
    const normalized = row.normalizedData ?? {};
    const missing = row.missingFields ?? [];
    const fingerprint = await import('node:crypto').then(({ createHash }) => createHash('sha256').update(`${row.sourceFile}|${row.sheetName}|${row.rowNumber}|${JSON.stringify(raw)}`).digest('hex'));
    const q = pool.request();
    q.input('batch', sql.UniqueIdentifier, batchId);
    q.input('file', sql.NVarChar(260), String(row.sourceFile || 'Historical workbook'));
    q.input('sheet', sql.NVarChar(128), String(row.sheetName || 'Sheet1'));
    q.input('row', sql.Int, Number(row.rowNumber || 0));
    q.input('raw', sql.NVarChar(sql.MAX), JSON.stringify(raw));
    q.input('normalized', sql.NVarChar(sql.MAX), JSON.stringify(normalized));
    q.input('status', sql.NVarChar(20), ['COMPLETE','INCOMPLETE','NEEDS_REVIEW'].includes(row.dataStatus) ? row.dataStatus : 'NEEDS_REVIEW');
    q.input('missing', sql.NVarChar(sql.MAX), JSON.stringify(missing));
    const historicalEmployeeId = row.employeeId ? employeeIds.get(String(row.employeeId)) || null : null;
    q.input('employee', sql.UniqueIdentifier, historicalEmployeeId);
    q.input('date', sql.Date, row.attendanceDate || null);
    q.input('fingerprint', sql.Char(64), fingerprint);
    q.input('legacyId', sql.NVarChar(160), legacyId);
    await q.query(`INSERT INTO StaffPay.HistoricalRecords(ImportBatchId,SourceFile,SheetName,RowNumber,RawDataJson,NormalizedDataJson,DataStatus,MissingFieldsJson,EmployeeId,AttendanceDate,RowFingerprint,LegacyId) VALUES(@batch,@file,@sheet,@row,@raw,@normalized,@status,@missing,@employee,@date,@fingerprint,@legacyId)`);
    counts.historicalRecords++;
  }

  console.log(JSON.stringify({ status: 'completed', source: path.resolve(inputPath), counts }, null, 2));
  console.log('Import is idempotent by LegacyId/RowFingerprint. Review SQL counts and sample rows before using staging.');
} finally {
  await pool.close();
}

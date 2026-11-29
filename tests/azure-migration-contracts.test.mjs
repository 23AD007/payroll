import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFile(path.join(root, file), 'utf8');

test('Azure Functions keeps the core StaffPay route contract', async () => {
  const api = await read('api/src/index.ts');
  for (const route of [
    "path === 'auth/me'", "path === 'payroll'", "path === 'employees'",
    "path === 'rates'", "path === 'attendance'", "path === 'production'",
    "path.startsWith('import/')", "path === 'workplaces'", "path === 'dashboard'", "path === 'payments'", "path === 'explain'", "path === 'admin/users'"
  ]) assert.ok(api.includes(route), `Missing route contract ${route}`);
});

test('API authorizes via Entra principal and SQL role allow-list', async () => {
  const api = await read('api/src/index.ts');
  assert.ok(api.includes('x-ms-client-principal'));
  assert.ok(api.includes('StaffPay.AppUsers'));
  assert.ok(api.includes("allowed.includes(user.role)"));
});

test('Schema protects one attendance entry per employee per day', async () => {
  const schema = await read('database/migrations/001_initial_schema.sql');
  assert.ok(schema.includes('UQ_Attendance_Employee_Date UNIQUE (EmployeeId, AttendanceDate)'));
});

test('Production is separate from employees and attendance', async () => {
  const schema = await read('database/migrations/001_initial_schema.sql');
  const definition = schema.match(/CREATE TABLE StaffPay\.DailyProduction \(([\s\S]*?)\n\);/);
  assert.ok(definition);
  assert.ok(!definition[1].includes('EmployeeId'));
  assert.ok(!definition[1].includes('AttendanceId'));
});

test('Historical imports retain incomplete rows separately from live attendance', async () => {
  const schema = await read('database/migrations/001_initial_schema.sql');
  assert.ok(schema.includes('DataStatus IN (\'COMPLETE\',\'INCOMPLETE\',\'NEEDS_REVIEW\')'));
  assert.ok(schema.includes('RawDataJson'));
  assert.ok(schema.includes('RowFingerprint'));
});

test('Static Web Apps uses Entra role lookup and protects API routes', async () => {
  const swa = JSON.parse(await read('staticwebapp.config.json'));
  assert.equal(swa.auth.rolesSource, '/api/GetRoles');
  assert.ok(swa.auth.identityProviders.azureActiveDirectory);
  assert.ok(swa.routes.some(r => r.route === '/api/admin/*' && r.allowedRoles.includes('admin')));
  assert.ok(swa.routes.some(r => r.route === '/api/*' && r.allowedRoles.includes('authenticated')));
});


test('GetRoles callback is handled before request body parsing', async () => {
  const api = await read('api/src/index.ts');
  assert.ok(api.indexOf("path.toLowerCase() === 'getroles'") < api.indexOf("let body: Record<string, unknown>"));
});

test('Optional bank information is stored in a separate one-to-one table', async () => {
  const schema = await read('database/migrations/001_initial_schema.sql');
  assert.ok(schema.includes('CREATE TABLE StaffPay.EmployeeBankDetails'));
  assert.ok(schema.includes('PRIMARY KEY,\n    AccountHolderName'));
  assert.ok(!schema.includes('BankDetailsJson'));
});

test('AppDeploy snapshot dry-run does not require SQL connection or mssql package', async () => {
  const { spawnSync } = await import('node:child_process');
  const fixture = path.join(root, 'tests/fixtures/appdeploy-snapshot.fixture.json');
  const run = spawnSync(process.execPath, ['scripts/import-appdeploy-snapshot.mjs', fixture, '--dry-run'], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /\"mode\": \"dry-run\"/);
  assert.match(run.stdout, /\"historicalRecords\": 1/);
});

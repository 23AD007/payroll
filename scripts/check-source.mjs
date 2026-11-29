import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFile(path.join(root, p), 'utf8');
const checks = [];
const add = (name, ok, detail = '') => checks.push({ name, ok, detail });

const app = await read('src/App.tsx');
const fetchClient = await read('src/lib/api.ts');
const api = await read('api/src/index.ts');
const schema = await read('database/migrations/001_initial_schema.sql');
const swa = JSON.parse(await read('staticwebapp.config.json'));
const frontendPackage = JSON.parse(await read('package.json'));
const apiPackage = JSON.parse(await read('api/package.json'));

add('Frontend no longer imports AppDeploy client', !app.includes('@appdeploy/client'));
add('Frontend uses Entra login route', app.includes('/.auth/login/aad'));
add('Frontend uses Entra sign-out route', app.includes('/.auth/logout'));
add('Frontend API wrapper uses same-origin fetch', fetchClient.includes("fetch(path") && fetchClient.includes("credentials: 'same-origin'"));
add('API no longer imports AppDeploy SDK', !api.includes('@appdeploy/sdk'));
add('API uses Azure Functions v4 programming model', api.includes("from '@azure/functions'") && api.includes('app.http('));
add('API reads Static Web Apps Entra principal header', api.includes('x-ms-client-principal'));
add('API uses Azure SQL connection with Entra default auth', api.includes('azure-active-directory-default'));
add('SQL schema includes employees, bank details, rates, attendance, production, history and users', ['AppUsers','Employees','EmployeeBankDetails','WorkTypes','WorkRates','Attendance','AttendanceWorkItems','DailyProduction','HistoricalImportBatches','HistoricalRecords'].every(name => schema.includes(`StaffPay.${name}`)));
add('Daily production has no employee relationship', /CREATE TABLE StaffPay\.DailyProduction[\s\S]*?\);/.exec(schema)?.[0]?.includes('EmployeeId') === false);
add('Static Web Apps role source points to GetRoles', swa.auth?.rolesSource === '/api/GetRoles');
add('Static Web Apps has Entra ID provider configured', Boolean(swa.auth?.identityProviders?.azureActiveDirectory));
add('Health endpoint is reachable without payroll sign-in', swa.routes.some(r => r.route === '/api/_healthcheck' && r.allowedRoles.includes('anonymous')));
add('Azure branch no longer contains legacy AppDeploy backend folder', !await fs.stat(path.join(root, 'backend')).then(() => true).catch(() => false));
add('Function role-source body is handled before ordinary request body parsing', api.indexOf("path.toLowerCase() === 'getroles'") < api.indexOf("let body: Record<string, unknown>"));
add('Frontend bundle does not declare AppDeploy client dependency', !frontendPackage.dependencies?.['@appdeploy/client']);
add('API package includes Functions and SQL dependencies', Boolean(apiPackage.dependencies?.['@azure/functions'] && apiPackage.dependencies?.mssql));

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'} ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
const failed = checks.filter(c => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
if (failed.length) process.exit(1);

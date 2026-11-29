import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api } from './lib/api';
import * as XLSX from 'xlsx';
import {
  Activity, ArrowDownToLine, Banknote, CalendarDays, Check, ChevronRight,
  CircleHelp, FileSpreadsheet, History, KeyRound, LayoutDashboard, LoaderCircle,
  LogOut, Menu, Package, Plus, RefreshCw, Search, Settings2, ShieldCheck,
  Trash2, Users, Wallet, X
} from 'lucide-react';
import './StaffPay.css';
import './AuthStyles.css';

type Role = 'ADMIN' | 'MANAGER' | 'PAYROLL' | 'PRODUCTION' | 'VIEWER';
type SessionUser = { id: string; username: string; displayName: string; role: Role };
type ManagedUser = SessionUser & { active: boolean; createdAt: string };
type BankDetails = {
  accountHolderName?: string;
  bankName?: string;
  accountNumberLast4?: string;
  ifscCode?: string;
  branchName?: string;
  upiId?: string;
};
type Employee = {
  id: string;
  name: string;
  employeeCode: string;
  department: string;
  active: boolean;
  bankDetails?: BankDetails | null;
};
type Rate = {
  id: string;
  workTypeId?: string;
  name: string;
  amount: number;
  unit: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
};
type WorkLine = {
  rateId: string;
  workTypeId?: string;
  name: string;
  amount: number;
  quantity: number;
  unit: string;
  subtotal: number;
};
type Attendance = {
  id: string;
  employeeId: string;
  date: string;
  status: string;
  workItems: WorkLine[];
  total: number;
  notes: string;
  createdAt: string;
};
type Production = {
  id: string;
  date: string;
  itemName: string;
  unit: string;
  quantity: number;
  notes: string;
};
type Historical = {
  id: string;
  importBatchId: string;
  sourceFile: string;
  sheetName: string;
  rowNumber: number;
  rawData: Record<string, unknown>;
  normalizedData: Record<string, unknown>;
  dataStatus: 'COMPLETE' | 'INCOMPLETE' | 'NEEDS_REVIEW';
  missingFields: string[];
};
type ImportBatch = {
  id: string;
  fileName: string;
  rowCount: number;
  skippedDuplicates?: number;
  status: string;
  createdAt: string;
};
type Snapshot = {
  employees: Employee[];
  rates: Rate[];
  attendance: Attendance[];
  production: Production[];
  imports: ImportBatch[];
  historicalRecords: Historical[];
};
type Tab = 'overview' | 'employees' | 'attendance' | 'production' | 'rates' | 'history' | 'imports' | 'access';
type ImportRow = { sheetName: string; rowNumber: number; data: Record<string, unknown> };

const today = new Date().toLocaleDateString('en-CA');
const blankSnapshot: Snapshot = {
  employees: [], rates: [], attendance: [], production: [], imports: [], historicalRecords: []
};
const roleTabs: Record<Role, Tab[]> = {
  ADMIN: ['overview', 'employees', 'attendance', 'production', 'rates', 'history', 'imports', 'access'],
  MANAGER: ['overview', 'employees', 'attendance', 'production', 'rates', 'history'],
  PAYROLL: ['overview', 'employees', 'attendance', 'history', 'imports'],
  PRODUCTION: ['overview', 'production'],
  VIEWER: ['overview', 'employees', 'production', 'history']
};
const navigation: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'employees', label: 'Employees', icon: Users },
  { id: 'attendance', label: 'Attendance & pay', icon: CalendarDays },
  { id: 'production', label: 'Daily production', icon: Package },
  { id: 'rates', label: 'Work types & rates', icon: Settings2 },
  { id: 'history', label: 'Payroll history', icon: History },
  { id: 'imports', label: 'Historical Excel import', icon: FileSpreadsheet },
  { id: 'access', label: 'User access', icon: ShieldCheck }
];

function money(value: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 2
  }).format(Number.isFinite(value) ? value : 0);
}
function safeError(value: unknown) {
  if (value && typeof value === 'object' && 'message' in value) {
    return String((value as { message: unknown }).message);
  }
  return 'The request could not be completed. Please try again.';
}
function maskAccount(last4?: string) {
  return last4 ? '•••• •••• •••• ' + last4 : 'Not provided';
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginNotice, setLoginNotice] = useState('');

  const [data, setData] = useState<Snapshot>(blankSnapshot);
  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [notice, setNotice] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [employeeSearch, setEmployeeSearch] = useState('');
  const [employeeName, setEmployeeName] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [bankEmployee, setBankEmployee] = useState<Employee | null>(null);
  const [bankForm, setBankForm] = useState<BankDetails>({});

  const [attendanceEmployee, setAttendanceEmployee] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(today);
  const [attendanceStatus, setAttendanceStatus] = useState('Present');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [attendanceNotes, setAttendanceNotes] = useState('');

  const [workTypeName, setWorkTypeName] = useState('');
  const [rateAmount, setRateAmount] = useState('0');
  const [rateUnit, setRateUnit] = useState('shift');
  const [rateDate, setRateDate] = useState(today);

  const [productionDate, setProductionDate] = useState(today);
  const [productionItem, setProductionItem] = useState('');
  const [productionUnit, setProductionUnit] = useState('piece');
  const [productionQuantity, setProductionQuantity] = useState('');
  const [productionNotes, setProductionNotes] = useState('');

  const [historySearch, setHistorySearch] = useState('');
  const [historyQuestion, setHistoryQuestion] = useState('');
  const [explanation, setExplanation] = useState('');
  const [explaining, setExplaining] = useState(false);

  const [importFileName, setImportFileName] = useState('');
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importBusy, setImportBusy] = useState(false);

  const [managedUsers, setManagedUsers] = useState<ManagedUser[]>([]);
  const [userEdits, setUserEdits] = useState<Record<string, Partial<ManagedUser>>>({});
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUserRole, setNewUserRole] = useState<Role>('MANAGER');


  const canManageEmployees = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const canManageRates = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const canRecordAttendance = ['ADMIN', 'MANAGER', 'PAYROLL'].includes(user?.role || '');
  const canRecordProduction = ['ADMIN', 'MANAGER', 'PRODUCTION'].includes(user?.role || '');
  const canViewBankDetails = user?.role === 'ADMIN' || user?.role === 'PAYROLL';
  const visibleNavigation = user ? navigation.filter(item => roleTabs[user.role].includes(item.id)) : [];

  async function refresh() {
    setLoading(true);
    setErrorText('');
    try {
      const response = await api.get('/api/payroll');
      const snapshot = response.data as Partial<Snapshot>;
      setData({
        employees: snapshot.employees || [],
        rates: snapshot.rates || [],
        attendance: snapshot.attendance || [],
        production: snapshot.production || [],
        imports: snapshot.imports || [],
        historicalRecords: snapshot.historicalRecords || []
      });
    } catch (error) {
      setErrorText(safeError(error));
    } finally {
      setLoading(false);
    }
  }

  async function initializeAuth() {
    setAuthLoading(true);
    setLoginNotice('');
    try {
      // Static Web Apps exposes the Entra session at /.auth/me.
      // Only call the protected StaffPay API after Microsoft confirms a session.
      const identityResponse = await fetch('/.auth/me', { credentials: 'same-origin', cache: 'no-store' });
      if (!identityResponse.ok) throw new Error('Could not check the Microsoft sign-in session.');
      const identityPayload = await identityResponse.json() as { clientPrincipal?: unknown };
      if (!identityPayload.clientPrincipal) {
        setUser(null);
        return;
      }
      const response = await api.get('/api/auth/me');
      const restored = response.data.user as SessionUser | null;
      if (!restored) throw new Error('Your Microsoft account is signed in but does not have a StaffPay role. Ask the administrator for access.');
      setUser(restored);
      await refresh();
    } catch (error) {
      setUser(null);
      setLoginNotice(safeError(error));
    } finally {
      setAuthLoading(false);
    }
  }

  useEffect(() => { void initializeAuth(); }, []);

  const activeEmployees = data.employees.filter(employee => employee.active);
  const selectedEmployee = data.employees.find(employee => employee.id === attendanceEmployee);
  const effectiveRates = useMemo(() => {
    const ratesForDate = data.rates.filter(rate => {
      const start = rate.effectiveFrom || '0000-01-01';
      const end = rate.effectiveTo || '9999-12-31';
      return start <= attendanceDate && end >= attendanceDate;
    });
    const latestByWorkType = new Map<string, Rate>();
    for (const rate of ratesForDate) {
      const key = rate.workTypeId || rate.name.toLowerCase();
      const prior = latestByWorkType.get(key);
      if (!prior || (rate.effectiveFrom || '').localeCompare(prior.effectiveFrom || '') > 0) {
        latestByWorkType.set(key, rate);
      }
    }
    return Array.from(latestByWorkType.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [data.rates, attendanceDate]);

  const attendancePreview = effectiveRates.reduce(
    (sum, rate) => sum + rate.amount * Math.max(0, Number(quantities[rate.id] || 0)),
    0
  ) * (attendanceStatus === 'Half day' ? 0.5 : 1);

  const monthKey = today.slice(0, 7);
  const monthAttendance = data.attendance.filter(entry => entry.date.slice(0, 7) === monthKey);
  const monthPay = monthAttendance.reduce((sum, entry) => sum + entry.total, 0);
  const todayPay = data.attendance.filter(entry => entry.date === today).reduce((sum, entry) => sum + entry.total, 0);
  const todayProduction = data.production.filter(row => row.date === today);
  const filteredEmployees = data.employees.filter(employee =>
    (employee.name + ' ' + employee.employeeCode + ' ' + employee.department)
      .toLowerCase().includes(employeeSearch.toLowerCase())
  );
  const filteredHistory = data.attendance.filter(entry => {
    const employee = data.employees.find(item => item.id === entry.employeeId);
    return (employee?.name + ' ' + employee?.employeeCode + ' ' + entry.date)
      .toLowerCase().includes(historySearch.toLowerCase());
  }).sort((a, b) => b.date.localeCompare(a.date));
  const pageTitle = navigation.find(item => item.id === tab)?.label || 'Overview';

  async function runAction(work: () => Promise<unknown>, successMessage: string) {
    setBusy(true);
    setErrorText('');
    setNotice('');
    try {
      await work();
      await refresh();
      setNotice(successMessage);
      return true;
    } catch (error) {
      setErrorText(safeError(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function signIn(event: FormEvent) {
    event.preventDefault();
    window.location.assign('/.auth/login/aad?post_login_redirect_uri=/');
  }

  function signOut() {
    window.location.assign('/.auth/logout?post_logout_redirect_uri=/');
  }

  async function loadManagedUsers() {
    try {
      const response = await api.get('/api/admin/users');
      setManagedUsers(response.data.users || []);
    } catch (error) {
      setErrorText(safeError(error));
    }
  }

  useEffect(() => {
    if (user?.role === 'ADMIN' && tab === 'access') void loadManagedUsers();
  }, [user?.role, tab]);

  async function createManagedUser(event: FormEvent) {
    event.preventDefault();
    const succeeded = await runAction(() => api.post('/api/admin/users', {
      email: newUsername,
      displayName: newDisplayName,
      role: newUserRole
    }), 'User account created.');
    if (succeeded) {
      setNewUsername('');
      setNewDisplayName('');
      await loadManagedUsers();
    }
  }

  async function saveManagedUser(target: ManagedUser) {
    const edit = userEdits[target.id] || {};
    const succeeded = await runAction(() => api.put('/api/admin/users/' + encodeURIComponent(target.id), {
      username: edit.username ?? target.username,
      displayName: edit.displayName ?? target.displayName,
      role: edit.role ?? target.role,
      active: edit.active ?? target.active
    }), 'User account updated.');
    if (succeeded) {
      setUserEdits(current => ({ ...current, [target.id]: {} }));
      await loadManagedUsers();
    }
  }



  async function addEmployee(event: FormEvent) {
    event.preventDefault();
    if (!employeeName.trim() || !employeeCode.trim()) {
      setErrorText('Employee name and ID are required.');
      return;
    }
    const succeeded = await runAction(() => api.post('/api/employees', {
      name: employeeName.trim(), employeeCode: employeeCode.trim(), department
    }), 'Employee saved.');
    if (succeeded) { setEmployeeName(''); setEmployeeCode(''); }
  }

  function openBankDetails(employee: Employee) {
    setBankEmployee(employee);
    setBankForm({
      accountHolderName: employee.bankDetails?.accountHolderName || '',
      bankName: employee.bankDetails?.bankName || '',
      accountNumberLast4: employee.bankDetails?.accountNumberLast4 || '',
      ifscCode: employee.bankDetails?.ifscCode || '',
      branchName: employee.bankDetails?.branchName || '',
      upiId: employee.bankDetails?.upiId || ''
    });
  }

  async function saveBankDetails(event: FormEvent) {
    event.preventDefault();
    if (!bankEmployee) return;
    const succeeded = await runAction(() => api.put('/api/employees/' + encodeURIComponent(bankEmployee.id) + '/bank-details', bankForm), 'Optional bank details saved.');
    if (succeeded) setBankEmployee(null);
  }

  async function clearBankDetails() {
    if (!bankEmployee || !confirm('Remove saved bank details for this employee?')) return;
    const succeeded = await runAction(() => api.delete('/api/employees/' + encodeURIComponent(bankEmployee.id) + '/bank-details'), 'Bank details cleared.');
    if (succeeded) setBankEmployee(null);
  }

  async function addRate(event: FormEvent) {
    event.preventDefault();
    const amount = Number(rateAmount);
    if (!workTypeName.trim() || !Number.isFinite(amount) || amount < 0) {
      setErrorText('Enter a work type and a non-negative rate.');
      return;
    }
    const succeeded = await runAction(() => api.post('/api/rates', {
      name: workTypeName.trim(), amount, unit: rateUnit, effectiveFrom: rateDate
    }), 'Work rate saved and linked to its work type.');
    if (succeeded) setRateAmount('0');
  }

  async function saveAttendance(event: FormEvent) {
    event.preventDefault();
    if (!attendanceEmployee) {
      setErrorText('Choose an employee.');
      return;
    }
    const workItems = effectiveRates
      .filter(rate => Number(quantities[rate.id] || 0) > 0)
      .map(rate => ({ rateId: rate.id, quantity: Number(quantities[rate.id]) }));
    if (!['Absent', 'Unpaid leave'].includes(attendanceStatus) && workItems.length === 0) {
      setErrorText('Add at least one quantity for paid attendance.');
      return;
    }
    const succeeded = await runAction(() => api.post('/api/attendance', {
      employeeId: attendanceEmployee,
      date: attendanceDate,
      status: attendanceStatus,
      workItems,
      notes: attendanceNotes
    }), 'Attendance and calculated payroll saved.');
    if (succeeded) { setQuantities({}); setAttendanceNotes(''); }
  }

  async function addProduction(event: FormEvent) {
    event.preventDefault();
    const quantity = Number(productionQuantity);
    if (!productionItem.trim() || !Number.isFinite(quantity) || quantity <= 0) {
      setErrorText('Enter an item and a positive production quantity.');
      return;
    }
    const succeeded = await runAction(() => api.post('/api/production', {
      date: productionDate,
      itemName: productionItem.trim(),
      unit: productionUnit,
      quantity,
      notes: productionNotes
    }), 'Daily production recorded independently of employee attendance.');
    if (succeeded) { setProductionItem(''); setProductionQuantity(''); setProductionNotes(''); }
  }

  async function parseWorkbook(file?: File) {
    if (!file) return;
    setErrorText('');
    setNotice('');
    try {
      if (!/\.(xlsx|xls)$/i.test(file.name)) {
        throw new Error('Choose an Excel workbook (.xlsx or .xls).');
      }
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const rows: ImportRow[] = [];
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
          defval: '', raw: false
        });
        records.forEach((record, index) => {
          if (Object.values(record).some(value => String(value ?? '').trim() !== '')) {
            rows.push({ sheetName, rowNumber: index + 2, data: record });
          }
        });
      }
      if (!rows.length) throw new Error('No data rows found. Check that each sheet has a header row.');
      if (rows.length > 300) throw new Error('This version accepts up to 300 non-empty rows per import. Split larger workbooks into smaller files.');
      setImportFileName(file.name);
      setImportRows(rows);
      setNotice('Workbook parsed. Review the preview before confirming the historical import.');
    } catch (error) {
      setImportRows([]);
      setImportFileName('');
      setErrorText(safeError(error));
    }
  }

  async function confirmImport() {
    if (!importRows.length) return;
    setImportBusy(true);
    setErrorText('');
    setNotice('');
    try {
      const result = await api.post('/api/import/historical', {
        fileName: importFileName, rows: importRows
      });
      const summary = result.data as {
        imported: number; duplicates: number; incomplete: number; needsReview: number; complete: number
      };
      await refresh();
      setNotice('Historical import: ' + summary.imported + ' imported, ' +
        summary.duplicates + ' duplicate rows skipped, ' + summary.incomplete +
        ' incomplete and ' + summary.needsReview + ' needing review. No live payroll was created.');
      setImportRows([]);
      setImportFileName('');
    } catch (error) {
      setErrorText(safeError(error));
    } finally {
      setImportBusy(false);
    }
  }

  async function explainHistory() {
    setExplaining(true);
    setExplanation('');
    setErrorText('');
    try {
      const response = await api.post('/api/explain', {
        question: historyQuestion.trim() || 'Summarize the latest payroll history and explain how amounts were calculated.'
      });
      setExplanation(response.data.explanation);
    } catch (error) {
      setErrorText(safeError(error));
    } finally {
      setExplaining(false);
    }
  }

  function exportPayroll() {
    const rows: string[][] = [[
      'Date', 'Employee ID', 'Employee', 'Attendance', 'Work type',
      'Quantity', 'Rate', 'Line amount', 'Daily total'
    ]];
    for (const entry of filteredHistory) {
      const employee = data.employees.find(item => item.id === entry.employeeId);
      if (!entry.workItems.length) {
        rows.push([entry.date, employee?.employeeCode || '', employee?.name || '',
          entry.status, '', '', '', '', String(entry.total)]);
      }
      for (const line of entry.workItems) {
        rows.push([entry.date, employee?.employeeCode || '', employee?.name || '',
          entry.status, line.name, String(line.quantity), String(line.amount),
          String(line.subtotal), String(entry.total)]);
      }
    }
    const csv = rows.map(row => row.map(value =>
      '"' + value.replaceAll('"', '""') + '"'
    ).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'staffpay-payroll-history.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (authLoading) {
    return (
      <div className="login-shell">
        <div className="login-card">
          <span className="brand-mark"><Wallet size={22} /></span>
          <h1>StaffPay</h1>
          <p>Restoring secure session…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="login-shell">
        <form className="login-card" onSubmit={signIn}>
          <span className="brand-mark"><Wallet size={22} /></span>
          <small className="login-kicker">EMPLOYEE PAYROLL MANAGEMENT</small>
          <h1>Welcome to StaffPay</h1>
          <p>Sign in securely with your organization's Microsoft work account.</p>
          {loginNotice && <div className="bootstrap-hint">{loginNotice}</div>}
          {errorText && <div className="staff-alert error">{errorText}</div>}
          <button className="btn primary full" type="submit">
            <KeyRound size={16} /> Sign in with Microsoft
          </button>
          <small className="login-footer">Access is assigned by a StaffPay administrator. Passwords are managed by Microsoft Entra ID.</small>
        </form>
      </div>
    );
  }

  return (
    <div className="staff-shell">
      <aside className={mobileOpen ? 'staff-sidebar is-open' : 'staff-sidebar'}>
        <div className="staff-brand">
          <span className="brand-mark"><Wallet size={20} /></span>
          <span><b>StaffPay</b><small>PEOPLE · PAYROLL</small></span>
          <button className="mobile-close" onClick={() => setMobileOpen(false)}><X size={18} /></button>
        </div>
        <div className="side-label">WORKSPACE</div>
        <nav>
          {visibleNavigation.map(item => (
            <button key={item.id}
              className={tab === item.id ? 'side-link active' : 'side-link'}
              onClick={() => { setTab(item.id); setMobileOpen(false); }}>
              <item.icon size={17} /><span>{item.label}</span>
              {item.id === 'history' && <em>{data.attendance.length}</em>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <ShieldCheck size={17} />
          <span><b>Signed in securely</b><small>{user.role} access</small></span>
        </div>
      </aside>

      {mobileOpen && <button className="staff-scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}

      <main className="staff-main">
        <header className="staff-topbar">
          <button className="mobile-menu" onClick={() => setMobileOpen(true)}><Menu /></button>
          <div><small>PAYROLL MANAGEMENT</small><b>{pageTitle}</b></div>
          <div className="top-right">
            <span>{new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
            <span className="role-chip">{user.displayName} · {user.role}</span>
            <button className="icon-action" onClick={() => window.open('https://myaccount.microsoft.com', '_blank', 'noopener,noreferrer')} title="Manage Microsoft account"><KeyRound size={16} /></button>
            <button className="icon-action" onClick={() => void refresh()} title="Refresh database"><RefreshCw size={17} /></button>
            <button className="icon-action" onClick={() => void signOut()} title="Sign out"><LogOut size={16} /></button>
          </div>
        </header>

        <section className="staff-content">
          {(errorText || notice) && (
            <div className={errorText ? 'staff-alert error' : 'staff-alert success'}>
              {errorText || notice}
              <button onClick={() => { setErrorText(''); setNotice(''); }}><X size={16} /></button>
            </div>
          )}

          {loading ? (
            <div className="staff-loading"><LoaderCircle className="spin" /> Loading StaffPay records…</div>
          ) : (
            <>
              {tab === 'overview' && (
                <section>
                  <div className="page-heading">
                    <div>
                      <small>YOUR PAYROLL, IN ONE PLACE</small>
                      <h1>Workforce overview</h1>
                      <p>Attendance, work rates, production and payroll in one workspace.</p>
                    </div>
                    {canRecordAttendance && <button className="btn primary" onClick={() => setTab('attendance')}><Plus size={16} /> Record attendance</button>}
                  </div>
                  <div className="metric-grid">
                    {user.role !== 'PRODUCTION' && <>
                      <Metric label="Active employees" value={String(activeEmployees.length)} note={data.employees.length + ' employee records'} icon={<Users />} />
                      <Metric label="This month’s payroll" value={money(monthPay)} note={monthAttendance.length + ' attendance entries'} icon={<Banknote />} />
                      <Metric label="Today’s payroll" value={money(todayPay)} note={data.attendance.filter(entry => entry.date === today).length + ' entries today'} icon={<Wallet />} />
                    </>}
                    <Metric label="Items recorded today" value={String(todayProduction.length)} note="Separate daily production entries" icon={<Package />} />
                  </div>
                  {user.role !== 'PRODUCTION' && (
                    <div className="content-grid">
                      <div className="panel">
                        <PanelTitle title="Recent attendance and payroll" subtitle="Latest employee records"
                          action={<button className="link-button" onClick={() => setTab('history')}>View history <ChevronRight size={15} /></button>} />
                        {data.attendance.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map(entry => {
                          const employee = data.employees.find(item => item.id === entry.employeeId);
                          return (
                            <div className="record-row" key={entry.id}>
                              <span className="record-icon"><CalendarDays size={17} /></span>
                              <span className="record-main"><b>{employee?.name || 'Unknown employee'}</b><small>{employee?.employeeCode || '—'} · {entry.date} · {entry.status}</small></span>
                              <strong>{money(entry.total)}</strong>
                            </div>
                          );
                        })}
                        {data.attendance.length === 0 && <Blank title="No attendance yet" text="Add employees and record attendance to start payroll." />}
                      </div>
                      <div className="panel">
                        <PanelTitle title="Production snapshot" subtitle="Daily output is independent of employee payroll" />
                        <div className="big-stat">{todayProduction.reduce((sum, row) => sum + row.quantity, 0).toLocaleString('en-IN')}</div>
                        <p className="muted">Total quantity entered today</p>
                        <button className="btn secondary full" onClick={() => setTab('production')}>Open daily production</button>
                        <div className="divider" />
                        {canManageEmployees && <button className="quick-link" onClick={() => setTab('employees')}><Users size={17} /> Manage employees <ChevronRight size={16} /></button>}
                        {canManageRates && <button className="quick-link" onClick={() => setTab('rates')}><Settings2 size={17} /> Configure work types and rates <ChevronRight size={16} /></button>}
                        {user.role === 'ADMIN' && <button className="quick-link" onClick={() => setTab('imports')}><FileSpreadsheet size={17} /> Import historical Excel data <ChevronRight size={16} /></button>}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {tab === 'employees' && (
                <section>
                  <PageHeading kicker="PEOPLE DIRECTORY" title="Employees"
                    text="Employee identity is required. Bank information is optional and never required for attendance or payroll calculations." />
                  <div className="two-col">
                    {canManageEmployees && (
                      <form className="panel form-panel" onSubmit={addEmployee}>
                        <h2>Add employee</h2>
                        <Field label="Full name"><input value={employeeName} onChange={event => setEmployeeName(event.target.value)} placeholder="e.g. Ravi Kumar" required /></Field>
                        <Field label="Employee ID"><input value={employeeCode} onChange={event => setEmployeeCode(event.target.value)} placeholder="e.g. EMP-001" required /></Field>
                        <Field label="Department">
                          <select value={department} onChange={event => setDepartment(event.target.value)}>
                            <option>Operations</option><option>Production</option><option>Warehouse</option><option>Quality</option><option>Administration</option><option>Other</option>
                          </select>
                        </Field>
                        <button className="btn primary full" disabled={busy}><Plus size={16} /> Save employee</button>
                      </form>
                    )}
                    <div className="panel">
                      <PanelTitle title="Employee directory" subtitle={data.employees.length + ' records'} />
                      <div className="search-field"><Search size={16} /><input placeholder="Search employee, ID or department" value={employeeSearch} onChange={event => setEmployeeSearch(event.target.value)} /></div>
                      {filteredEmployees.map(employee => (
                        <div className="employee-card" key={employee.id}>
                          <div className="avatar">{employee.name.split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase()}</div>
                          <div className="employee-info">
                            <b>{employee.name}</b>
                            <small>{employee.employeeCode} · {employee.department}</small>
                            {canViewBankDetails && <small className="bank-summary">{employee.bankDetails?.bankName ? employee.bankDetails.bankName + ' · ' + maskAccount(employee.bankDetails.accountNumberLast4) : 'Bank details not provided'}</small>}
                          </div>
                          <span className={employee.active ? 'pill green' : 'pill gray'}>{employee.active ? 'Active' : 'Inactive'}</span>
                          <div className="employee-actions">
                            {canViewBankDetails && <button className="btn tiny secondary" onClick={() => openBankDetails(employee)}>Bank details</button>}
                            {canManageEmployees && employee.active && (
                              <button className="icon-action danger" title="Deactivate employee" onClick={() => {
                                if (confirm('Deactivate ' + employee.name + '? Historical payroll will remain.')) {
                                  void runAction(() => api.delete('/api/employees/' + encodeURIComponent(employee.id)), 'Employee deactivated.');
                                }
                              }}><Trash2 size={15} /></button>
                            )}
                          </div>
                        </div>
                      ))}
                      {filteredEmployees.length === 0 && <Blank title="No employees found" text="Add an employee or adjust your search." />}
                    </div>
                  </div>
                </section>
              )}

              {tab === 'attendance' && (
                <section>
                  <PageHeading kicker="DAILY OPERATIONS" title="Attendance & pay"
                    text="Select an employee and working date. StaffPay retrieves the rate associated with each work type and effective date." />
                  {canRecordAttendance ? (
                    <form className="panel wide-form" onSubmit={saveAttendance}>
                      <div className="form-grid">
                        <Field label="Employee">
                          <select required value={attendanceEmployee} onChange={event => setAttendanceEmployee(event.target.value)}>
                            <option value="">Select employee</option>
                            {activeEmployees.map(employee => <option value={employee.id} key={employee.id}>{employee.employeeCode} — {employee.name}</option>)}
                          </select>
                        </Field>
                        <Field label="Attendance date"><input type="date" value={attendanceDate} onChange={event => setAttendanceDate(event.target.value)} required /></Field>
                        <Field label="Attendance status">
                          <select value={attendanceStatus} onChange={event => setAttendanceStatus(event.target.value)}>
                            <option>Present</option><option>Half day</option><option>Absent</option><option>Paid leave</option><option>Unpaid leave</option>
                          </select>
                        </Field>
                      </div>
                      {selectedEmployee && (
                        <div className="selected-banner">
                          <b>{selectedEmployee.name}</b><span>{selectedEmployee.employeeCode} · {selectedEmployee.department}</span>
                          <span className="muted">{selectedEmployee.bankDetails?.bankName ? 'Bank details on profile' : 'No bank details (optional)'}</span>
                        </div>
                      )}
                      <PanelTitle title="Work performed" subtitle="Enter quantities; the applicable rate is fetched automatically." />
                      <div className="work-table">
                        <div className="work-head"><span>Work type</span><span>Rate</span><span>Quantity</span><span>Line amount</span></div>
                        {effectiveRates.map(rate => (
                          <div className="work-line" key={rate.id}>
                            <b>{rate.name}</b><span>{money(rate.amount)} / {rate.unit}</span>
                            <input aria-label={rate.name + ' quantity'} type="number" min="0" step="0.25" value={quantities[rate.id] || ''}
                              onChange={event => setQuantities(current => ({ ...current, [rate.id]: event.target.value }))} placeholder="0" />
                            <strong>{money(rate.amount * Number(quantities[rate.id] || 0))}</strong>
                          </div>
                        ))}
                        {effectiveRates.length === 0 && <Blank title="No applicable work rates" text="Add a work type and rate effective on this date." />}
                      </div>
                      <Field label="Notes (optional)"><textarea rows={2} value={attendanceNotes} onChange={event => setAttendanceNotes(event.target.value)} placeholder="Shift, task or supervisor note" /></Field>
                      <div className="total-bar">
                        <span><b>Calculated daily pay</b><small>Half day is 50%. Absent and unpaid leave are zero.</small></span>
                        <strong>{money(['Absent', 'Unpaid leave'].includes(attendanceStatus) ? 0 : attendancePreview)}</strong>
                      </div>
                      <button className="btn primary" disabled={busy || !attendanceEmployee}><Check size={16} /> Save attendance and pay</button>
                    </form>
                  ) : <div className="panel"><Blank title="Read-only access" text="Your role cannot create attendance records." /></div>}
                </section>
              )}

              {tab === 'production' && (
                <section>
                  <PageHeading kicker="OUTPUT TRACKING" title="Daily production"
                    text="Record total items produced by date. Production totals are separate from employee attendance and are not assigned to individual employees." />
                  <div className="two-col">
                    {canRecordProduction && (
                      <form className="panel form-panel" onSubmit={addProduction}>
                        <h2>Record daily output</h2>
                        <Field label="Production date"><input type="date" value={productionDate} onChange={event => setProductionDate(event.target.value)} required /></Field>
                        <Field label="Item produced"><input value={productionItem} onChange={event => setProductionItem(event.target.value)} placeholder="e.g. Carton, bottle, finished unit" required /></Field>
                        <div className="form-grid">
                          <Field label="Unit"><select value={productionUnit} onChange={event => setProductionUnit(event.target.value)}><option value="piece">Piece</option><option value="box">Box</option><option value="carton">Carton</option><option value="kg">Kilogram</option><option value="litre">Litre</option><option value="bundle">Bundle</option><option value="unit">Unit</option></select></Field>
                          <Field label="Quantity"><input type="number" min="0.01" step="0.01" value={productionQuantity} onChange={event => setProductionQuantity(event.target.value)} required /></Field>
                        </div>
                        <Field label="Notes (optional)"><textarea rows={2} value={productionNotes} onChange={event => setProductionNotes(event.target.value)} /></Field>
                        <button className="btn primary full" disabled={busy}><Plus size={16} /> Save production record</button>
                      </form>
                    )}
                    <div className="panel">
                      <PanelTitle title="Production records" subtitle={data.production.length + ' entries · latest first'} />
                      <div className="scroll-table"><table><thead><tr><th>Date</th><th>Item</th><th>Quantity</th></tr></thead>
                        <tbody>{data.production.slice().sort((a, b) => b.date.localeCompare(a.date)).map(row => (
                          <tr key={row.id}><td>{row.date}</td><td><b>{row.itemName}</b><small>{row.notes || '—'}</small></td><td>{row.quantity.toLocaleString('en-IN')} {row.unit}</td></tr>
                        ))}</tbody>
                      </table></div>
                      {data.production.length === 0 && <Blank title="No production records" text="Production can be recorded without selecting an employee." />}
                    </div>
                  </div>
                </section>
              )}

              {tab === 'rates' && (
                <section>
                  <PageHeading kicker="PAY CONFIGURATION" title="Work types & rates"
                    text="Every rate belongs to a work type. The system selects the rate effective on the attendance date." />
                  <div className="two-col">
                    {canManageRates && (
                      <form className="panel form-panel" onSubmit={addRate}>
                        <h2>Add a work rate</h2>
                        <Field label="Work type">
                          <input list="work-type-list" value={workTypeName} onChange={event => setWorkTypeName(event.target.value)} placeholder="e.g. Packing" required />
                          <datalist id="work-type-list">{Array.from(new Set(data.rates.map(rate => rate.name))).map(name => <option value={name} key={name} />)}</datalist>
                        </Field>
                        <Field label="Rate amount (₹)"><input type="number" min="0" step="0.01" value={rateAmount} onChange={event => setRateAmount(event.target.value)} required /></Field>
                        <Field label="Rate unit"><select value={rateUnit} onChange={event => setRateUnit(event.target.value)}><option value="shift">Per shift</option><option value="hour">Per hour</option><option value="piece">Per piece</option><option value="day">Per day</option><option value="task">Per task</option></select></Field>
                        <Field label="Effective from"><input type="date" value={rateDate} onChange={event => setRateDate(event.target.value)} required /></Field>
                        <button className="btn primary full" disabled={busy}><Plus size={16} /> Save work rate</button>
                        <p className="helper">Use the existing work type name when adding a new rate for a future period. Saved attendance retains its original rate.</p>
                      </form>
                    )}
                    <div className="panel">
                      <PanelTitle title="Configured rates" subtitle={data.rates.length + ' rate records'} />
                      {data.rates.slice().sort((a, b) => a.name.localeCompare(b.name) || (b.effectiveFrom || '').localeCompare(a.effectiveFrom || '')).map(rate => (
                        <div className="rate-row" key={rate.id}>
                          <span className="rate-icon"><Activity size={17} /></span>
                          <span className="rate-name"><b>{rate.name}</b><small>{rate.effectiveFrom || 'Legacy rate'} · {rate.unit}</small></span>
                          <strong>{money(rate.amount)}</strong>
                          {canManageRates && <button className="icon-action danger" title="Remove rate" onClick={() => {
                            if (confirm('Remove this rate? Historical attendance retains its stored rate.')) {
                              void runAction(() => api.delete('/api/rates/' + encodeURIComponent(rate.id)), 'Rate removed.');
                            }
                          }}><Trash2 size={15} /></button>}
                        </div>
                      ))}
                      {data.rates.length === 0 && <Blank title="No rates configured" text="Add the first work type and payment rate." />}
                    </div>
                  </div>
                </section>
              )}

              {tab === 'history' && (
                <section>
                  <PageHeading kicker="PAYROLL RECORDS" title="Payroll history"
                    text="Review saved calculations, export records and ask the AI explainer about the stored history." />
                  <div className="panel">
                    <PanelTitle title="Payroll history explainer" subtitle="Answers are grounded in saved payroll and historical import records." />
                    <div className="question-row">
                      <input value={historyQuestion} onChange={event => setHistoryQuestion(event.target.value)}
                        onKeyDown={event => { if (event.key === 'Enter') void explainHistory(); }}
                        placeholder="e.g. Explain the latest payroll calculation…" />
                      <button className="btn primary" onClick={() => void explainHistory()} disabled={explaining}>
                        {explaining ? <LoaderCircle className="spin" /> : <CircleHelp size={16} />} Explain
                      </button>
                    </div>
                    {explanation && <div className="explanation"><b>Explanation</b><p>{explanation}</p></div>}
                  </div>
                  <div className="panel">
                    <PanelTitle title="Saved attendance and payroll" subtitle={filteredHistory.length + ' entries'}
                      action={<button className="btn secondary" onClick={exportPayroll}><ArrowDownToLine size={15} /> Export CSV</button>} />
                    <div className="search-field"><Search size={16} /><input value={historySearch} onChange={event => setHistorySearch(event.target.value)} placeholder="Filter employee, ID or date" /></div>
                    <div className="scroll-table"><table><thead><tr><th>Date</th><th>Employee</th><th>Attendance</th><th>Work performed</th><th className="right">Pay</th></tr></thead>
                      <tbody>{filteredHistory.map(entry => {
                        const employee = data.employees.find(item => item.id === entry.employeeId);
                        return <tr key={entry.id}><td>{entry.date}</td><td><b>{employee?.name || 'Unknown'}</b><small>{employee?.employeeCode || '—'}</small></td><td><span className="pill gray">{entry.status}</span></td><td>{entry.workItems.map(line => line.name + ' × ' + line.quantity + ' @ ' + money(line.amount)).join(', ') || '—'}</td><td className="right"><b>{money(entry.total)}</b></td></tr>;
                      })}</tbody>
                    </table></div>
                    {filteredHistory.length === 0 && <Blank title="No payroll entries" text="Record attendance to build payroll history." />}
                  </div>
                </section>
              )}

              {tab === 'imports' && (
                <section>
                  <PageHeading kicker="LEGACY DATA" title="Historical Excel import"
                    text="Upload existing workbooks, including incomplete historical rows. Imported records stay separate from live attendance and payroll." />
                  <div className="import-layout">
                    <div className="panel form-panel">
                      <h2>Upload historical workbook</h2>
                      <p>Supports .xlsx and .xls files with multiple worksheets. Columns are matched by their headers.</p>
                      <label className="upload-zone">
                        <FileSpreadsheet size={27} /><b>Select Excel workbook</b><span>Choose a file from your device</span>
                        <input type="file" accept=".xlsx,.xls" onChange={event => void parseWorkbook(event.target.files?.[0])} />
                      </label>
                      {importFileName && <div className="file-info"><FileSpreadsheet size={18} /><span><b>{importFileName}</b><small>{importRows.length} non-empty rows detected</small></span></div>}
                      {importRows.length > 0 && (
                        <>
                          <div className="preview-head"><b>Import preview</b><span>{importRows.length} rows · {Array.from(new Set(importRows.map(row => row.sheetName))).length} sheets</span></div>
                          <div className="preview-table"><table><thead><tr><th>Sheet</th><th>Row</th><th>Original columns</th></tr></thead>
                            <tbody>{importRows.slice(0, 5).map((row, index) => (
                              <tr key={index}><td>{row.sheetName}</td><td>{row.rowNumber}</td><td>{Object.keys(row.data).slice(0, 5).map(key => key + ': ' + String(row.data[key] || '—')).join(' · ')}</td></tr>
                            ))}</tbody>
                          </table></div>
                          <p className="helper">First five rows shown. Original values and sheet names are retained for review.</p>
                          <button className="btn primary full" onClick={() => void confirmImport()} disabled={importBusy}>
                            {importBusy ? <LoaderCircle className="spin" /> : <Check size={16} />} Confirm historical import
                          </button>
                        </>
                      )}
                      <div className="notice-note"><ShieldCheck size={17} /><span>Historical imports do not create attendance or payroll entries. Missing values are flagged; StaffPay never invents them.</span></div>
                    </div>
                    <div className="panel">
                      <PanelTitle title="Import batches" subtitle={data.imports.length + ' batches recorded'} />
                      {data.imports.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(batch => (
                        <div className="batch-row" key={batch.id}><FileSpreadsheet size={18} /><span><b>{batch.fileName}</b><small>{batch.rowCount} rows · {batch.status}</small></span><span className="pill gray">Imported</span></div>
                      ))}
                      {data.imports.length === 0 && <Blank title="No imports yet" text="Imported workbooks will appear here." />}
                      <div className="divider" />
                      <PanelTitle title="Historical record review" subtitle={data.historicalRecords.length + ' rows in latest records'} />
                      {data.historicalRecords.slice().sort((a, b) => b.rowNumber - a.rowNumber).slice(0, 30).map(record => (
                        <div className="historical-row" key={record.id}>
                          <span className={record.dataStatus === 'COMPLETE' ? 'pill green' : record.dataStatus === 'INCOMPLETE' ? 'pill amber' : 'pill blue'}>{record.dataStatus.replace('_', ' ')}</span>
                          <span><b>{record.sourceFile}</b><small>{record.sheetName} · Row {record.rowNumber} · {record.missingFields.length ? 'Missing: ' + record.missingFields.join(', ') : 'Matched for review'}</small></span>
                        </div>
                      ))}
                      {data.historicalRecords.length === 0 && <Blank title="No historical rows" text="Import a workbook to see preserved records and completeness status." />}
                    </div>
                  </div>
                </section>
              )}

              {tab === 'access' && user.role === 'ADMIN' && (
                <section>
                  <PageHeading kicker="ADMINISTRATION" title="User access and roles"
                    text="Grant Microsoft Entra work accounts a StaffPay role, change role assignments and disable access." />
                  <div className="two-col">
                    <form className="panel form-panel" onSubmit={createManagedUser}>
                      <h2>Create a user account</h2>
                      <Field label="Microsoft Entra work email"><input type="email" value={newUsername} onChange={event => setNewUsername(event.target.value)} autoComplete="off" required placeholder="employee@company.com" /></Field>
                      <Field label="Display name"><input value={newDisplayName} onChange={event => setNewDisplayName(event.target.value)} required /></Field>
                      <Field label="Role"><select value={newUserRole} onChange={event => setNewUserRole(event.target.value as Role)}><option value="ADMIN">Administrator</option><option value="MANAGER">Manager</option><option value="PAYROLL">Payroll</option><option value="PRODUCTION">Production</option><option value="VIEWER">Viewer</option></select></Field>
                      <button className="btn primary full" disabled={busy}><Plus size={16} /> Create account</button>
                      <p className="helper">This grants the Entra identity access to StaffPay. Microsoft Entra ID controls sign-in, MFA and password resets; StaffPay never stores passwords.</p>
                    </form>
                    <div className="panel">
                      <PanelTitle title="Existing accounts" subtitle={managedUsers.length + ' users'} />
                      {managedUsers.map(account => {
                        const edit = userEdits[account.id] || {};
                        return (
                          <div className="managed-user" key={account.id}>
                            <div className="managed-user-top">
                              <div><b>{account.displayName}</b><small>{account.email || account.username} · {account.role}</small></div>
                              <span className={account.active ? 'pill green' : 'pill gray'}>{account.active ? 'Active' : 'Disabled'}</span>
                            </div>
                            <div className="form-grid">
                              <Field label="Microsoft Entra email"><input type="email" value={edit.username ?? account.username} onChange={event => setUserEdits(current => ({ ...current, [account.id]: { ...current[account.id], username: event.target.value } }))} /></Field>
                              <Field label="Display name"><input value={edit.displayName ?? account.displayName} onChange={event => setUserEdits(current => ({ ...current, [account.id]: { ...current[account.id], displayName: event.target.value } }))} /></Field>
                              <Field label="Role"><select value={edit.role ?? account.role} onChange={event => setUserEdits(current => ({ ...current, [account.id]: { ...current[account.id], role: event.target.value as Role } }))}><option value="ADMIN">Administrator</option><option value="MANAGER">Manager</option><option value="PAYROLL">Payroll</option><option value="PRODUCTION">Production</option><option value="VIEWER">Viewer</option></select></Field>
                              <Field label="Account status"><select value={String(edit.active ?? account.active)} onChange={event => setUserEdits(current => ({ ...current, [account.id]: { ...current[account.id], active: event.target.value === 'true' } }))}><option value="true">Active</option><option value="false">Disabled</option></select></Field>
                            </div>
                            <button className="btn secondary" disabled={busy} onClick={() => void saveManagedUser(account)}>Save account changes</button>

                          </div>
                        );
                      })}
                      {managedUsers.length === 0 && <Blank title="No user accounts loaded" text="Refresh the administrator user list." />}
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
          <footer>StaffPay · Access is controlled by server-validated roles. Bank account information remains optional and display-only.</footer>
        </section>
      </main>



      {bankEmployee && (
        <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setBankEmployee(null); }}>
          <form className="bank-modal" onSubmit={saveBankDetails}>
            <div className="modal-title">
              <div><small>OPTIONAL EMPLOYEE INFORMATION</small><h2>Bank details</h2><p>{bankEmployee.name} · {bankEmployee.employeeCode}</p></div>
              <button type="button" className="icon-action" onClick={() => setBankEmployee(null)}><X size={18} /></button>
            </div>
            <div className="form-grid">
              <Field label="Account holder name"><input value={bankForm.accountHolderName || ''} onChange={event => setBankForm(current => ({ ...current, accountHolderName: event.target.value }))} /></Field>
              <Field label="Bank name"><input value={bankForm.bankName || ''} onChange={event => setBankForm(current => ({ ...current, bankName: event.target.value }))} /></Field>
              <Field label="Account number (last 4 digits only)"><input inputMode="numeric" maxLength={4} pattern="[0-9]{4}" value={bankForm.accountNumberLast4 || ''} onChange={event => setBankForm(current => ({ ...current, accountNumberLast4: event.target.value.replace(/\D/g, '').slice(0, 4) }))} placeholder="e.g. 4821" /></Field>
              <Field label="IFSC code"><input maxLength={11} value={bankForm.ifscCode || ''} onChange={event => setBankForm(current => ({ ...current, ifscCode: event.target.value.toUpperCase() }))} /></Field>
              <Field label="Branch name"><input value={bankForm.branchName || ''} onChange={event => setBankForm(current => ({ ...current, branchName: event.target.value }))} /></Field>
              <Field label="UPI ID (optional)"><input value={bankForm.upiId || ''} onChange={event => setBankForm(current => ({ ...current, upiId: event.target.value }))} /></Field>
            </div>
            <div className="notice-note"><ShieldCheck size={17} /><span>Only the last four account digits are saved. These details are optional and for display only; no transfer is initiated.</span></div>
            <div className="modal-actions">
              <button type="button" className="btn secondary" onClick={() => void clearBankDetails()}>Clear details</button>
              <button className="btn primary" disabled={busy}>Save optional details</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, note, icon }: { label: string; value: string; note: string; icon: ReactNode }) {
  return <div className="metric-card"><span>{icon}</span><small>{label}</small><b>{value}</b><em>{note}</em></div>;
}
function PageHeading({ kicker, title, text }: { kicker: string; title: string; text: string }) {
  return <div className="page-heading"><div><small>{kicker}</small><h1>{title}</h1><p>{text}</p></div></div>;
}
function PanelTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="panel-title"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
function Blank({ title, text }: { title: string; text: string }) {
  return <div className="blank-state"><b>{title}</b><p>{text}</p></div>;
}

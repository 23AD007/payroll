import { useEffect, useState } from 'react';
import { downloadCsv } from '../lib/csv';
import { api } from '../lib/api';
import type { Workplace } from './WorkplacesPage';

type Employee = {
  id: string; name: string; employeeCode: string; active: boolean; barcode?: string | null;
  bankDetails?: { bankName?: string; accountNumberLast4?: string } | null;
};
type Row = {
  id: string; date: string; employeeId: string; employeeName: string; workplaceName: string | null;
  status: string; total: string; paid: string; outstanding: string; paymentStatus: string;
};
type Report = {
  activeEmployees: number; rows: Row[];
  totals: { total: string; paid: string; outstanding: string };
};

const statuses = ['Present', 'Half day', 'Absent', 'Paid leave', 'Unpaid leave'];

type Details = { id: string; workItems: { name: string; amount: number; quantity: number; unit: string }[] };

export function AttendanceReport({ employees, workplaces, today, employeeId, details = [], canExport = false }: {
  employees: Employee[]; workplaces: Workplace[]; today: string; employeeId?: string; details?: Details[]; canExport?: boolean;
}) {
  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today);
  const [employeeFilter, setEmployee] = useState('');
  const [workplace, setWorkplace] = useState('');
  const [status, setStatus] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [groupBy, setGroupBy] = useState<'date' | 'month' | 'workplaceName' | 'employeeName'>('date');
  const [error, setError] = useState('');
  const employee = employees.find(item => item.id === employeeId);

  useEffect(() => {
    let current = true;
    if (!from || !to || from > to) {
      setReport(null);
      setError('Choose a valid date range.');
      return;
    }
    setError('');
    setReport(null);
    const filters = new URLSearchParams({ from, to });
    if (employeeId || employeeFilter) filters.set('employeeId', employeeId || employeeFilter);
    if (workplace) filters.set('workplaceId', workplace);
    if (status) filters.set('status', status);
    void api.get<Report>('/api/dashboard?' + filters).then(
      result => { if (current) setReport(result.data); },
      failure => { if (current) setError(failure.message); }
    );
    return () => { current = false; };
  }, [employeeId, employeeFilter, from, to, workplace, status, refresh]);

  useEffect(() => {
    const seconds = Number((import.meta as ImportMeta & { env: Record<string, string | undefined> }).env.VITE_DASHBOARD_REFRESH_SECONDS);
    if (!Number.isFinite(seconds) || seconds < 15) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setRefresh(value => value + 1); }, seconds * 1000);
    return () => window.clearInterval(timer);
  }, []);

  const counts = new Map<string, Set<string>>();
  for (const row of report?.rows ?? []) {
    if (!row.workplaceName) continue;
    const assigned = counts.get(row.workplaceName) ?? new Set<string>();
    assigned.add(row.employeeId);
    counts.set(row.workplaceName, assigned);
  }

  const trend = new Map<string, { entries: number; cents: bigint }>();
  for (const row of report?.rows ?? []) {
    const key = (groupBy === 'month' ? row.date.slice(0, 7) : row[groupBy]) || 'Unassigned';
    const total = trend.get(key) ?? { entries: 0, cents: BigInt(0) };
    trend.set(key, { entries: total.entries + 1, cents: total.cents + BigInt(row.total.replace('.', '')) });
  }
  const detailsById = new Map(details.map(entry => [entry.id, entry.workItems]));
  function workSummary(id: string) {
    return (detailsById.get(id) ?? []).map(item => item.name + ' × ' + item.quantity + ' @ ₹' + item.amount + ' / ' + item.unit).join(', ');
  }
  const recentLocation = [...(report?.rows ?? [])].reverse().find(row => row.workplaceName);
  return <section>
    <h1>{employee?.name ?? 'Progress dashboard'}</h1>
    {employee && <div className="panel">
      <p>{employee.employeeCode} · {employee.active ? 'Active' : 'Inactive'}</p>
      {recentLocation && <p>Most recent workplace in this period · {recentLocation.workplaceName}</p>}
      <p>Barcode · {employee.barcode || 'Unassigned'}</p>
      {employee.bankDetails?.accountNumberLast4 && <p>{employee.bankDetails.bankName} · •••• {employee.bankDetails.accountNumberLast4}</p>}
    </div>}
    <div className="panel form-panel">
      <label>From<input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
      <label>To<input type="date" value={to} onChange={event => setTo(event.target.value)} /></label>
      {!employeeId && <label>Employee<select value={employeeFilter} onChange={event => setEmployee(event.target.value)}>
        <option value="">All employees</option>{employees.map(row => <option key={row.id} value={row.id}>{row.name} · {row.employeeCode}</option>)}
      </select></label>}
      <label>Workplace<select value={workplace} onChange={event => setWorkplace(event.target.value)}>
        <option value="">All workplaces</option>{workplaces.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      <button className="btn secondary" type="button" onClick={() => setRefresh(value => value + 1)}>Refresh report</button>
      <label>Attendance status<select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All statuses</option>{statuses.map(value => <option key={value}>{value}</option>)}
      </select></label>
    </div>
    {error && <p role="alert">{error}</p>}
    {!report && !error && <p role="status">Loading attendance report…</p>}
    {report && <div className="panel">
      <h2>Selected period</h2>
      {canExport && <button className="btn secondary" type="button" onClick={() => downloadCsv("staffpay-employee-payroll.csv", [
        ["Date", "Employee", "Workplace", "Attendance", "Work performed", "Calculated", "Paid", "Outstanding", "Payment status"],
        ...report.rows.map(row => [row.date, row.employeeName, row.workplaceName ?? "", row.status, workSummary(row.id), row.total, row.paid, row.outstanding, row.paymentStatus]),
      ])}>Export payroll CSV</button>}
      {!employeeId && <p>Active employees · {report.activeEmployees}</p>}
      <p>Calculated ₹{report.totals.total} · Paid ₹{report.totals.paid} · Outstanding ₹{report.totals.outstanding}</p>
      <ul>{statuses.map(value => <li key={value}>{value} · {report.rows.filter(row => row.status === value).length}</li>)}</ul>
      {counts.size > 0 && <><h3>Employees by recorded workplace</h3><ul>{Array.from(counts, ([name, people]) =>
        <li key={name}>{name} · {people.size}</li>)}</ul></>}
      <label>Group trends by<select value={groupBy} onChange={event => setGroupBy(event.target.value as typeof groupBy)}>
        <option value="date">Day</option><option value="month">Month</option><option value="workplaceName">Workplace</option><option value="employeeName">Employee</option>
      </select></label>
      <div className="scroll-table"><table><thead><tr><th>Group</th><th>Attendance records</th><th>Calculated wages</th></tr></thead>
        <tbody>{Array.from(trend, ([label, values]) => <tr key={label}><td>{label}</td><td>{values.entries}</td><td>₹{String(values.cents / BigInt(100))}.{String(values.cents % BigInt(100)).padStart(2, '0')}</td></tr>)}</tbody>
      </table></div>
      <div className="scroll-table"><table><thead><tr>
        <th>Date</th><th>Employee</th><th>Workplace</th><th>Status</th>{employeeId && <th>Work performed</th>}<th>Calculated</th><th>Paid</th><th>Outstanding</th><th>Payment status</th>
      </tr></thead><tbody>{report.rows.map(row => <tr key={row.date + row.employeeId}>
        <td>{row.date}</td><td>{row.employeeName}</td><td>{row.workplaceName || '—'}</td><td>{row.status}</td>{employeeId && <td>{workSummary(row.id) || "—"}</td>}
        <td>{row.total}</td><td>{row.paid}</td><td>{row.outstanding}</td><td>{row.paymentStatus}</td>
      </tr>)}</tbody></table></div>
      {report.rows.length === 0 && <p>No attendance matches these filters.</p>}
    </div>}
  </section>;
}

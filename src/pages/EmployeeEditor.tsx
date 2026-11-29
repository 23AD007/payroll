import { useState } from 'react';
import { api } from '../lib/api';

type Employee = { id: string; name: string; employeeCode: string; barcode?: string | null; active: boolean };

export function EmployeeEditor({ employee, busy, save, close }: {
  employee: Employee; busy: boolean; save: (work: () => Promise<unknown>, message: string) => Promise<boolean>; close: () => void;
}) {
  const [generateBarcode, setGenerateBarcode] = useState(false);
  return <form className="panel form-panel" onSubmit={async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (generateBarcode && employee.barcode && !window.confirm('Replace this employee’s current barcode?')) return;
    const ok = await save(() => api.put('/api/employees/' + employee.id, {
      name: values.get('name'), employeeCode: values.get('employeeCode'), barcode: values.get('barcode'),
      active: values.has('active'), generateBarcode
    }), 'Employee details saved.');
    if (ok) close();
  }}>
    <h2>Edit employee</h2>
    <label>Name<input name="name" defaultValue={employee.name} maxLength={120} required /></label>
    <label>Employee ID<input name="employeeCode" defaultValue={employee.employeeCode} maxLength={40} required /></label>
    <label>Barcode<input name="barcode" defaultValue={employee.barcode ?? ''} disabled={generateBarcode} maxLength={160} /></label>
    <label><input type="checkbox" checked={generateBarcode} onChange={event => setGenerateBarcode(event.target.checked)} /> Generate a new barcode</label>
    <label><input name="active" type="checkbox" defaultChecked={employee.active} /> Active</label>
    <div><button className="btn primary" disabled={busy}>Save employee</button>{' '}
      <button className="btn secondary" type="button" onClick={close}>Cancel</button></div>
  </form>;
}

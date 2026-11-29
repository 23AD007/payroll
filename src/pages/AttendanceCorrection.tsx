import { api } from '../lib/api';
import type { Workplace } from './WorkplacesPage';

export function AttendanceCorrection({ entry, workplaces, save, close, busy }: {
  entry: { id: string; date: string; status: string; workplaceId?: string | null; notes?: string };
  workplaces: Workplace[];
  save: (work: () => Promise<unknown>, message: string) => Promise<boolean>;
  close: () => void;
  busy: boolean;
}) {
  return <form className="panel form-panel" onSubmit={async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const saved = await save(() => api.put('/api/attendance/' + entry.id, {
      workplaceId: values.get('workplaceId') || null, notes: values.get('notes'), reason: values.get('reason')
    }), 'Attendance correction saved.');
    if (saved) close();
  }}>
    <h2>Correct attendance for {entry.date}</h2>
    {['Present', 'Half day'].includes(entry.status) && <label>Workplace<select name="workplaceId">
      <option value="">Keep current workplace</option>
      {workplaces.filter(row => row.active && row.id !== entry.workplaceId).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select></label>}
    <label>Notes<textarea name="notes" defaultValue={entry.notes ?? ''} maxLength={500} /></label>
    <label>Correction reason<textarea name="reason" required maxLength={500} /></label>
    <div><button className="btn primary" disabled={busy}>Save correction</button>{' '}
      <button className="btn secondary" type="button" onClick={close}>Cancel</button></div>
  </form>;
}

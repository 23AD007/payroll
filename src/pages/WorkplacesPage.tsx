import { useState } from 'react';
import { api } from '../lib/api';

export type Workplace = { id: string; name: string; active: boolean };

type Props = {
  workplaces: Workplace[];
  kind?: "workplace" | "work type";
  editable: boolean;
  busy: boolean;
  save: (work: () => Promise<unknown>, message: string) => Promise<boolean>;
};

export function WorkplacesPage({ workplaces, editable, busy, save, kind = "workplace" }: Props) {
  const endpoint = kind === 'workplace' ? '/api/workplaces' : '/api/work-types';
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Workplace | null>(null);
  const results = workplaces.filter(row => row.name.toLowerCase().includes(search.trim().toLowerCase()));

  return <section>
    <h1>{kind === 'workplace' ? 'Workplaces' : 'Work types'}</h1>
    {editable && <form className="panel form-panel" onSubmit={async event => {
      event.preventDefault();
      const ok = await save(() => editing
        ? api.put(endpoint + '/' + editing.id, { name: name.trim(), active: editing.active })
        : api.post(endpoint, { name: name.trim() }), 'Saved.');
      if (ok) { setEditing(null); setName(''); }
    }}>
      <label>{kind === "workplace" ? "Workplace name" : "Work type name"}<input required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
      <button className="btn primary" disabled={busy}>{editing ? 'Save changes' : 'Add ' + kind}</button>
      {editing && <button className="btn secondary" type="button" onClick={() => { setEditing(null); setName(''); }}>Cancel</button>}
    </form>}
    <div className="panel">
      <label>Search {kind}s<input value={search} onChange={event => setSearch(event.target.value)} /></label>
      {results.length === 0 && <p>No matching {kind}s.</p>}
      {results.map(row => <div className="record-row" key={row.id}>
        <span className="record-main"><b>{row.name}</b><small>{row.active ? 'Active' : 'Inactive'}</small></span>
        {editable && <>
          <button className="btn secondary" type="button" onClick={() => { setEditing(row); setName(row.name); }}>Edit</button>
          <button className="btn secondary" type="button" disabled={busy} onClick={() => {
            if (window.confirm((row.active ? 'Deactivate ' : 'Activate ') + row.name + '?')) {
              void save(() => api.put(endpoint + '/' + row.id, { name: row.name, active: !row.active }), 'Updated.');
            }
          }}>{row.active ? 'Deactivate' : 'Activate'}</button>
        </>}
      </div>)}
    </div>
  </section>;
}

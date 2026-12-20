import { useState } from 'react';
import { Building2, Pencil, Power } from 'lucide-react';
import { api } from './api';
import { normalizeShortCode, suggestShortCode } from './shortCode';
import './admin.css';

export default function AdminDepartments({ departments, reload, notify }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [editing, setEditing] = useState(null);
  const shortCode = codeTouched ? code : suggestShortCode(name);
  const yy = String(new Date().getFullYear()).slice(-2);

  const add = async (event) => {
    event.preventDefault();
    try {
      await api('/admin/departments', { method: 'POST', body: JSON.stringify({ name, shortCode }) });
      notify(`Department "${name}" added with short form "${shortCode}".`);
      setName(''); setCode(''); setCodeTouched(false);
      await reload();
    } catch (error) { notify(error.message); }
  };
  const save = async () => {
    try { await api(`/admin/departments/${editing.id}`, { method: 'PUT', body: JSON.stringify({ name: editing.name, shortCode: editing.shortCode }) }); setEditing(null); notify('Department updated.'); await reload(); } catch (error) { notify(error.message); }
  };
  const toggle = async (department) => {
    try { await api(`/admin/departments/${department.id}`, { method: 'PUT', body: JSON.stringify({ active: department.active === false }) }); await reload(); } catch (error) { notify(error.message); }
  };

  return <div className="content-grid">
    <section className="panel"><div className="panel-heading"><h2>Add department</h2></div>
      <form className="compact-form" onSubmit={add}>
        <label>Department / course name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. BSc Computer Science" /></label>
        <label>Short form used in login IDs<input required value={shortCode} maxLength={8} onChange={(event) => { setCodeTouched(true); setCode(normalizeShortCode(event.target.value)); }} placeholder="e.g. bcs" /></label>
        <div className="id-preview">{shortCode ? <>Student login IDs will look like <code>{yy}{shortCode}14{'@aiktc.ac.in'}</code><small>batch year ({yy}) + short form ({shortCode}) + roll number (14). The short form is suggested from the name and you can change it.</small></> : 'Type a name to get a suggested short form.'}</div>
        <button className="primary-button"><Building2 size={17} /> Add department</button>
      </form>
    </section>
    <section className="panel"><div className="panel-heading"><h2>Departments ({departments.length})</h2></div>
      <div className="user-list">{departments.map((department) => <div className="user-row" key={department.id}>
        {editing?.id === department.id
          ? <span style={{ display: 'grid', gap: 6 }}><input value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /><input value={editing.shortCode} disabled={department.studentCount > 0} title={department.studentCount > 0 ? 'Locked because student login IDs exist' : ''} onChange={(event) => setEditing({ ...editing, shortCode: normalizeShortCode(event.target.value) })} /></span>
          : <span><strong>{department.name}</strong><small>Short form <b>{department.shortCode}</b> · e.g. {yy}{department.shortCode}14 · {department.studentCount} students · {department.facultyCount} faculty</small></span>}
        <div className="acct-actions">
          {editing?.id === department.id ? <><button onClick={save}>Save</button><button onClick={() => setEditing(null)}>Cancel</button></> : <button onClick={() => setEditing({ id: department.id, name: department.name, shortCode: department.shortCode })}><Pencil size={13} /> Edit</button>}
          <button onClick={() => toggle(department)}><Power size={13} /> {department.active === false ? 'Enable' : 'Disable'}</button>
        </div>
      </div>)}</div>
    </section>
  </div>;
}

import { useMemo, useState } from 'react';
import { Ban, Check, Copy, GraduationCap, KeyRound, LogOut, Power, Trash2, UserPlus, Users } from 'lucide-react';
import { api } from './api';
import { loginIdFor } from './shortCode';
import './admin.css';

const DOMAIN = '@aiktc.ac.in';
const statusOf = (user) => (user.suspended ? 'suspended' : user.isActive === false ? 'inactive' : user.isActivated === false ? 'pending' : 'active');
const usernameFromName = (name) => name.toLowerCase().replace(/^(prof|dr|mr|ms|mrs)\.?\s+/, '').trim().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean).join('.');

function StudentForm({ departments, reload, notify }) {
  const thisYear = new Date().getFullYear();
  const active = departments.filter((item) => item.active !== false);
  const [form, setForm] = useState({ batchYear: thisYear, departmentId: '', rollFrom: '', rollTo: '', name: '', password: '', usePassword: false });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const departmentId = form.departmentId || active[0]?.id || '';
  const department = active.find((item) => item.id === departmentId);
  const from = Number(form.rollFrom);
  const to = form.rollTo === '' ? from : Number(form.rollTo);
  const valid = department && Number.isInteger(from) && from >= 1 && Number.isInteger(to) && to >= from && to <= 999 && to - from < 200;
  const preview = valid ? Array.from({ length: Math.min(to - from + 1, 3) }, (_, index) => `${loginIdFor(form.batchYear, department.shortCode, from + index)}${DOMAIN}`) : [];
  const count = valid ? to - from + 1 : 0;
  const set = (changes) => setForm({ ...form, ...changes });

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/admin/students', { method: 'POST', body: JSON.stringify({ batchYear: Number(form.batchYear), departmentId, rollFrom: from, rollTo: to, name: form.name, password: form.usePassword ? form.password : undefined }) });
      setResult({ ...data, usedPassword: form.usePassword && data.created.length ? form.password : '' });
      notify(data.created.length ? `${data.created.length} login ID(s) created.` : 'No new login IDs were created.');
      await reload();
    } catch (caught) { notify(caught.message); setError(caught.message); setResult(null); }
    setBusy(false);
  };

  return <section className="panel"><div className="panel-heading"><h2>Create student login IDs</h2></div>
    <form className="compact-form" onSubmit={submit}>
      <div className="form-row">
        <label>Batch year<select value={form.batchYear} onChange={(event) => set({ batchYear: event.target.value })}>{Array.from({ length: 8 }, (_, index) => thisYear + 1 - index).map((year) => <option key={year} value={year}>{year} (prefix {String(year).slice(-2)})</option>)}</select></label>
        <label>Department<select value={departmentId} onChange={(event) => set({ departmentId: event.target.value })}>{active.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.shortCode})</option>)}</select></label>
        <label>Roll number (from)<input type="number" min="1" max="999" required placeholder="e.g. 14" value={form.rollFrom} onChange={(event) => set({ rollFrom: event.target.value })} /></label>
        <label>To (optional, for a range)<input type="number" min="1" max="999" placeholder="e.g. 60" value={form.rollTo} onChange={(event) => set({ rollTo: event.target.value })} /></label>
      </div>
      <div className="id-preview">{valid ? <>Login ID{count > 1 ? 's' : ''}: {preview.map((item) => <code key={item}>{item}</code>)}{count > 3 && <> … {count - 3} more</>}<small>{count} account{count > 1 ? 's' : ''} will be created. Format: batch year + department short form + roll number.</small></> : 'Choose a batch year, department and roll number to preview the login ID.'}</div>
      {count === 1 && <label>Student name (optional)<input value={form.name} onChange={(event) => set({ name: event.target.value })} /></label>}
      <label className="check-row"><input type="checkbox" checked={form.usePassword} onChange={(event) => set({ usePassword: event.target.checked })} /> Set a temporary password now (otherwise the student activates the ID via Create Account or Google)</label>
      {form.usePassword && <label>Temporary password<input required value={form.password} onChange={(event) => set({ password: event.target.value })} placeholder="At least 8 characters. The student must change it at first login." /></label>}
      <button className="primary-button" disabled={!valid || busy}><GraduationCap size={17} /> Create {count > 1 ? `${count} login IDs` : 'login ID'}</button>
    </form>
    {error && <div className="result-box warn" role="alert" style={{ marginTop: 14 }}>{error}</div>}
    {result && <div style={{ marginTop: 14 }}><div className="result-box"><Check size={14} /> Created {result.created.length}. {result.created.length > 0 && (result.usedPassword ? <>Give each student their login ID and this temporary password: <code>{result.usedPassword}</code>. They will be asked to choose their own password (and enter their name) at first login.</> : 'Students can now activate their ID from the Create Account page or with Google.')}</div>{result.skipped.length > 0 && <div className="result-box warn">Skipped {result.skipped.length}: {result.skipped.slice(0, 6).map((item) => item.email.replace(DOMAIN, '')).join(', ')}{result.skipped.length > 6 && '…'} (already exist)</div>}</div>}
  </section>;
}

function FacultyForm({ departments, reload, notify }) {
  const active = departments.filter((item) => item.active !== false);
  const [form, setForm] = useState({ name: '', username: '', departmentId: '', password: '', usePassword: false });
  const [touched, setTouched] = useState(false);
  const departmentId = form.departmentId || active[0]?.id || '';
  const username = touched ? form.username : usernameFromName(form.name);
  const submit = async (event) => {
    event.preventDefault();
    try {
      await api('/admin/users', { method: 'POST', body: JSON.stringify({ name: form.name, username, departmentId, password: form.usePassword ? form.password : undefined }) });
      notify(`Faculty login ID ${username}${DOMAIN} created.`);
      setForm({ name: '', username: '', departmentId: form.departmentId, password: '', usePassword: false }); setTouched(false);
      await reload();
    } catch (error) { notify(error.message); }
  };
  return <section className="panel"><div className="panel-heading"><h2>Create faculty login ID</h2></div>
    <form className="compact-form" onSubmit={submit}>
      <div className="form-row">
        <label>Full name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>Department<select value={departmentId} onChange={(event) => setForm({ ...form, departmentId: event.target.value })}>{active.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Login ID<input required value={username} onChange={(event) => { setTouched(true); setForm({ ...form, username: event.target.value }); }} placeholder="firstname.lastname" /></label>
      </div>
      <div className="id-preview">{username ? <>Login ID: <code>{username}{DOMAIN}</code></> : 'The login ID is suggested from the name. You can edit it.'}</div>
      <label className="check-row"><input type="checkbox" checked={form.usePassword} onChange={(event) => setForm({ ...form, usePassword: event.target.checked })} /> Set a temporary password now (otherwise the faculty member signs in with Google or asks for a reset)</label>
      {form.usePassword && <label>Temporary password<input required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>}
      <button className="primary-button"><UserPlus size={17} /> Create faculty login ID</button>
    </form>
  </section>;
}

export default function AdminAccounts({ users, departments, reload, notify }) {
  const [tab, setTab] = useState('students');
  const [filters, setFilters] = useState({ role: 'all', departmentId: '', status: '', q: '' });
  const [temp, setTemp] = useState(null);
  const [copied, setCopied] = useState('');
  const people = useMemo(() => users.filter((user) => user.role !== 'admin').filter((user) => (filters.role === 'all' || user.role === filters.role) && (!filters.departmentId || user.departmentId === filters.departmentId) && (!filters.status || statusOf(user) === filters.status) && (!filters.q || `${user.email} ${user.name}`.toLowerCase().includes(filters.q.toLowerCase()))).sort((a, b) => a.email.localeCompare(b.email)), [users, filters]);
  const toggle = async (user) => { try { await api(`/admin/users/${user.id}`, { method: 'PUT', body: JSON.stringify({ isActive: user.isActive === false }) }); notify(`${user.email} ${user.isActive === false ? 'activated' : 'deactivated'}.`); await reload(); } catch (error) { notify(error.message); } };
  const reset = async (user) => { try { const data = await api(`/admin/users/${user.id}/reset-password`, { method: 'POST' }); setTemp(data); await reload(); } catch (error) { notify(error.message); } };
  const suspend = async (user) => {
    if (user.suspended) { try { await api(`/admin/users/${user.id}/unsuspend`, { method: 'POST' }); notify(`${user.email} is no longer suspended.`); await reload(); } catch (error) { notify(error.message); } return; }
    const reason = window.prompt(`Suspend ${user.email}? They will be signed out and blocked. Reason (optional):`, '');
    if (reason === null) return;
    try { await api(`/admin/users/${user.id}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) }); notify(`${user.email} suspended.`); await reload(); } catch (error) { notify(error.message); }
  };
  const forceLogout = async (user) => { try { const data = await api(`/admin/users/${user.id}/force-logout`, { method: 'POST' }); notify(data.message); } catch (error) { notify(error.message); } };
  const remove = async (user) => {
    if (!window.confirm(`Permanently delete ${user.email}${user.role === 'student' ? ' and all of their submissions, doubts and notifications' : ''}? This cannot be undone. Suspending is reversible.`)) return;
    try { const data = await api(`/admin/users/${user.id}`, { method: 'DELETE' }); notify(data.message); await reload(); } catch (error) { notify(error.message); }
  };
  const copy = (text) => { navigator.clipboard?.writeText(text); setCopied(text); setTimeout(() => setCopied(''), 1500); };

  return <>
    <div className="acct-tabs"><button className={tab === 'students' ? 'active' : ''} onClick={() => setTab('students')}><GraduationCap size={16} /> Students</button><button className={tab === 'faculty' ? 'active' : ''} onClick={() => setTab('faculty')}><Users size={16} /> Faculty</button></div>
    {tab === 'students' ? <StudentForm departments={departments} reload={reload} notify={notify} /> : <FacultyForm departments={departments} reload={reload} notify={notify} />}
    <section className="panel" style={{ marginTop: 18 }}><div className="panel-heading"><h2>All login IDs ({people.length})</h2></div>
      {temp && <div className="temp-pass">Temporary password for <b>{temp.email}</b>: <code>{temp.temporaryPassword}</code> <button className="link-btn" onClick={() => copy(temp.temporaryPassword)}>{copied === temp.temporaryPassword ? 'Copied' : 'Copy'}</button><br />Share it once; the user must choose a new password at the next login. <button className="link-btn" onClick={() => setTemp(null)}>Dismiss</button></div>}
      <div className="filters">
        <input placeholder="Search ID or name" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
        <select value={filters.role} onChange={(event) => setFilters({ ...filters, role: event.target.value })}><option value="all">Students & faculty</option><option value="student">Students</option><option value="faculty">Faculty</option></select>
        <select value={filters.departmentId} onChange={(event) => setFilters({ ...filters, departmentId: event.target.value })}><option value="">All departments</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">Any status</option><option value="active">Active</option><option value="pending">Pending activation</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Login ID</th><th>Name</th><th>Role</th><th>Department</th><th>Batch / class</th><th>Status</th><th /></tr></thead><tbody>
        {people.map((user) => <tr key={user.id}><td><b>{user.email}</b></td><td>{user.name || '—'}</td><td>{user.role}</td><td>{user.department || '—'}</td><td>{user.role === 'student' ? `${user.enrollmentYear || ''} · ${user.academicYear || ''} ${user.semester || ''}` : user.facultyId}</td><td><span className={`pill ${statusOf(user)}`}>{statusOf(user)}</span></td>
          <td><div className="acct-actions"><button onClick={() => copy(user.email)}><Copy size={13} /> {copied === user.email ? 'Copied' : 'Copy'}</button><button onClick={() => reset(user)}><KeyRound size={13} /> Reset password</button><button onClick={() => toggle(user)}><Power size={13} /> {user.isActive === false ? 'Activate' : 'Deactivate'}</button><button onClick={() => suspend(user)}><Ban size={13} /> {user.suspended ? 'Unsuspend' : 'Suspend'}</button><button onClick={() => forceLogout(user)}><LogOut size={13} /> Sign out</button><button className="danger" onClick={() => remove(user)}><Trash2 size={13} /> Delete</button></div></td></tr>)}
        {!people.length && <tr><td colSpan="7">No login IDs match these filters.</td></tr>}
      </tbody></table></div>
    </section>
  </>;
}

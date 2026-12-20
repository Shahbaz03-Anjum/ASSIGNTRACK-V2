import { useEffect, useState } from 'react';
import { Download, Send, ShieldAlert } from 'lucide-react';
import { api, downloadFile } from './api';
import { BarChart, DonutChart, LineChart } from './Charts';

const dateTime = (value) => value ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const Heading = ({ title, text }) => <div className="page-heading"><div><p className="eyebrow">Administration</p><h1>{title}</h1><span>{text}</span></div></div>;
const Panel = ({ title, children, wide }) => <section className={`panel ${wide ? 'wide-panel' : ''}`}><div className="panel-heading"><h2>{title}</h2></div>{children}</section>;
const YEARS = ['FY', 'SY', 'TY'];

export function AdminReports() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/admin/reports').then(setReport).catch((caught) => setError(caught.message)); }, []);
  if (!report) return <p className="loading">{error || 'Building report...'}</p>;
  const { totals } = report;
  const tiles = [['Students', totals.students], ['Faculty', totals.faculty], ['Subjects', totals.subjects], ['Assignments', totals.assignments], ['Submissions', totals.submissions], ['Suspended', totals.suspended]];
  const download = (path, name) => downloadFile(path, name).catch((caught) => setError(caught.message));
  return <>
    <Heading title="System report" text={error || 'Live charts built from the current data.'} />
    <div className="report-tiles">{tiles.map(([label, value]) => <div className="stat-card" key={label}><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
    <div className="export-row"><button className="secondary-button" onClick={() => download('/admin/export/users.csv', 'users.csv')}><Download size={15} /> Users CSV</button><button className="secondary-button" onClick={() => download('/admin/export/submissions.csv', 'submissions.csv')}><Download size={15} /> Submissions CSV</button></div>
    <div className="chart-grid">
      <Panel title="Submissions in the last 14 days" wide><LineChart data={report.submissionsPerDay} /></Panel>
      <Panel title="Submission status"><DonutChart data={report.submissionStatus} /></Panel>
      <Panel title="On time vs late"><DonutChart data={report.onTime} /></Panel>
      <Panel title="Grade distribution"><BarChart data={report.gradeDistribution} /></Panel>
      <Panel title="Students by year"><BarChart data={report.studentsByYear} /></Panel>
      <Panel title="Students by department"><DonutChart data={report.studentsByDepartment} /></Panel>
      <Panel title="Submissions by subject"><BarChart data={report.submissionsBySubject} /></Panel>
      <Panel title="Active assignments per faculty"><BarChart data={report.facultyLoad} /></Panel>
    </div>
  </>;
}

const SETTING_FIELDS = [
  ['maintenanceMode', 'Maintenance mode', 'Only administrators can sign in or use the app.', 'toggle'],
  ['allowRegistration', 'Allow students to activate accounts', 'Turn off to stop new activations (Create Account).', 'toggle'],
  ['emailEnabled', 'Email notifications', 'Email a copy of every notification (needs SMTP set up in .env). People can opt out on their profile.', 'toggle'],
  ['sessionHours', 'Login session length (hours)', 'How long a login stays valid. Applies to new logins.', 'number'],
  ['loginMaxAttempts', 'Failed logins before lock-out', 'Per person and device, for 15 minutes.', 'number'],
  ['minPasswordLength', 'Minimum password length', 'Applies when a password is set or changed.', 'number'],
];

export function AdminSecurity({ onLogout }) {
  const [settings, setSettings] = useState(null);
  const [audit, setAudit] = useState([]);
  const [filter, setFilter] = useState('');
  const [message, setMessage] = useState('');
  const loadAudit = (action = filter) => api(`/admin/audit?action=${encodeURIComponent(action)}`).then((data) => setAudit(data.entries)).catch((error) => setMessage(error.message));
  useEffect(() => {
    api('/admin/settings').then((data) => setSettings(data.settings)).catch((error) => setMessage(error.message));
    api('/admin/audit').then((data) => setAudit(data.entries)).catch((error) => setMessage(error.message));
  }, []);
  if (!settings) return <p className="loading">{message || 'Loading settings...'}</p>;
  const save = async (event) => { event.preventDefault(); try { const data = await api('/admin/settings', { method: 'PUT', body: JSON.stringify(settings) }); setSettings(data.settings); setMessage('Settings saved.'); loadAudit(); } catch (error) { setMessage(error.message); } };
  const logoutAll = async () => { if (!window.confirm('Sign out every user, including you?')) return; try { await api('/admin/security/logout-all', { method: 'POST' }); onLogout(); } catch (error) { setMessage(error.message); } };
  const download = (path, name) => downloadFile(path, name).then(() => loadAudit()).catch((error) => setMessage(error.message));
  return <>
    <Heading title="System & security" text={message || 'Control access, sign-ins and review everything admins have done.'} />
    <div className="content-grid">
      <Panel title="System settings"><form className="compact-form" onSubmit={save}>
        {SETTING_FIELDS.map(([key, label, hint, kind]) => <div className="setting-row" key={key}>
          <span><b>{label}</b><small>{hint}</small></span>
          {kind === 'toggle' ? <input type="checkbox" aria-label={label} checked={Boolean(settings[key])} onChange={(event) => setSettings({ ...settings, [key]: event.target.checked })} /> : <input type="number" aria-label={label} value={settings[key]} onChange={(event) => setSettings({ ...settings, [key]: event.target.value })} />}
        </div>)}
        {settings.maintenanceMode && <label>Message shown to users<input value={settings.maintenanceMessage} maxLength="200" onChange={(event) => setSettings({ ...settings, maintenanceMessage: event.target.value })} /></label>}
        <button className="primary-button">Save settings</button>
      </form></Panel>
      <Panel title="Sessions & data">
        <div className="security-actions">
          <div><b>Sign everyone out</b><small>Ends every login right now. Use it if you suspect a leaked password.</small><button className="danger-button" onClick={logoutAll}><ShieldAlert size={15} /> Sign out all users</button></div>
          <div><b>Backup</b><small>Downloads the whole database as JSON, including password hashes. Store it safely.</small><button className="secondary-button" onClick={() => download('/admin/backup', 'assigntrack-backup.json')}><Download size={15} /> Download backup</button></div>
          <div><b>Audit log</b><small>Download everything below as a spreadsheet.</small><button className="secondary-button" onClick={() => download('/admin/export/audit.csv', 'audit-log.csv')}><Download size={15} /> Audit CSV</button></div>
        </div>
      </Panel>
    </div>
    <Panel title="Audit log" wide>
      <div className="filters"><select value={filter} onChange={(event) => { setFilter(event.target.value); loadAudit(event.target.value); }}><option value="">All actions</option><option value="user">Accounts</option><option value="settings">Settings</option><option value="security">Security</option><option value="login">Logins</option><option value="broadcast">Broadcasts</option><option value="announcement">Announcements</option></select></div>
      <div className="table-wrap"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead><tbody>
        {audit.map((entry) => <tr key={entry.id}><td>{dateTime(entry.at)}</td><td>{entry.actorName} <small>({entry.role})</small></td><td><code>{entry.action}</code></td><td>{entry.details}</td></tr>)}
        {!audit.length && <tr><td colSpan="4">Nothing recorded yet.</td></tr>}
      </tbody></table></div>
    </Panel>
  </>;
}

export function AdminNotifications() {
  const [inbox, setInbox] = useState([]);
  const [sent, setSent] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [years, setYears] = useState([]);
  const [message, setMessage] = useState('');
  const load = () => Promise.all([api('/notifications'), api('/admin/broadcasts'), api('/admin/departments')]).then(([notifications, broadcasts, depts]) => { setInbox([...notifications.notifications].reverse()); setSent(broadcasts.broadcasts); setDepartments(depts.departments); }).catch((error) => setMessage(error.message));
   
  useEffect(() => { load(); }, []);
  const markRead = async (item) => { if (item.read) return; await api(`/notifications/${item.id}/read`, { method: 'PATCH' }); load(); };
  const readAll = async () => { await api('/notifications/read-all', { method: 'POST' }); load(); };
  const send = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try { await api('/admin/broadcast', { method: 'POST', body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), years }) }); form.reset(); setYears([]); setMessage('Notification sent.'); load(); } catch (error) { setMessage(error.message); }
  };
  const unread = inbox.filter((item) => !item.read).length;
  return <>
    <Heading title="Notifications" text={message || 'System alerts for you, and messages you send to students and faculty.'} />
    <div className="content-grid">
      <Panel title="Send a notification"><form className="compact-form" onSubmit={send}>
        <label>Send to<select name="audience"><option value="all">Everyone</option><option value="students">Students only</option><option value="faculty">Faculty only</option></select></label>
        <div className="year-picker"><span>Student year</span><button type="button" className={`year-chip ${!years.length ? 'on' : ''}`} onClick={() => setYears([])}>All</button>{YEARS.map((year) => <button type="button" key={year} className={`year-chip ${years.includes(year) ? 'on' : ''}`} onClick={() => setYears(years.includes(year) ? years.filter((item) => item !== year) : [...years, year])}>{year}</button>)}</div>
        <label>Department (students)<select name="departmentId"><option value="">All departments</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Title<input required name="title" maxLength="120" /></label>
        <label>Message<textarea required name="message" rows="3" /></label>
        <button className="primary-button"><Send size={15} /> Send</button>
      </form></Panel>
      <Panel title={`Your alerts (${unread} unread)`}>
        {unread > 0 && <button className="secondary-button" onClick={readAll}>Mark all as read</button>}
        <div className="notification-list">{inbox.map((item) => <button className={`notification ${item.read ? '' : 'unread'}`} key={item.id} onClick={() => markRead(item)}><strong>{item.title}</strong><span>{item.message}</span><small>{dateTime(item.createdAt)}</small></button>)}{!inbox.length && <p className="muted-copy">No alerts. Activations, lock-outs and other events will appear here.</p>}</div>
      </Panel>
    </div>
    <Panel title="Sent notifications" wide><div className="table-wrap"><table><thead><tr><th>When</th><th>Title</th><th>Audience</th><th>Seen</th></tr></thead><tbody>
      {sent.map((item) => <tr key={item.id}><td>{dateTime(item.createdAt)}</td><td><b>{item.title}</b><br /><small>{item.message}</small></td><td>{item.audience}{item.years?.length ? ` · ${item.years.join(', ')}` : ''}</td><td>{item.seen}/{item.total}</td></tr>)}
      {!sent.length && <tr><td colSpan="4">You have not sent any notifications yet.</td></tr>}
    </tbody></table></div></Panel>
  </>;
}

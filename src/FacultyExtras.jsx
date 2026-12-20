import { useEffect, useState } from 'react';
import { Download, Eye, EyeOff } from 'lucide-react';
import { api, downloadFile } from './api';
import { BarChart } from './Charts';

const dateTime = (value) => value ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const YEARS = ['FY', 'SY', 'TY'];

function SeenList({ type, id }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/faculty/seen/${type}/${id}`).then(setReport).catch((caught) => setError(caught.message)); }, [type, id]);
  if (error) return <p className="muted-copy">{error}</p>;
  if (!report) return <p className="muted-copy">Loading...</p>;
  if (!report.rows.length) return <p className="muted-copy">No seen data for this item (it was sent before seen tracking was added).</p>;
  return <div className="table-wrap seen-table"><table><thead><tr><th>Student</th><th>Status</th><th>Seen at</th></tr></thead><tbody>
    {report.rows.map((row) => <tr key={row.studentId}><td><b>{row.loginId}</b> {row.name}</td><td>{row.seen ? <span className="pill active">Seen</span> : <span className="pill pending">Unseen</span>}</td><td>{dateTime(row.seenAt)}</td></tr>)}
  </tbody></table></div>;
}

function SeenBadge({ seen }) {
  if (!seen || !seen.total) return <span className="seen-badge none">no data</span>;
  const all = seen.seen === seen.total;
  return <span className={`seen-badge ${all ? 'all' : ''}`}>{all ? <Eye size={13} /> : <EyeOff size={13} />} {seen.seen}/{seen.total} seen</span>;
}

function SeenRow({ type, item, title, subtitle }) {
  const [open, setOpen] = useState(false);
  return <article className="seen-row"><button type="button" className="seen-head" onClick={() => setOpen(!open)}><span><strong>{title}</strong><small>{subtitle}</small></span><SeenBadge seen={item.seen} /></button>{open && <SeenList type={type} id={item.id} />}</article>;
}

export function FacultyAnnouncements() {
  const [subjects, setSubjects] = useState([]);
  const [list, setList] = useState([]);
  const [message, setMessage] = useState('');
  const [years, setYears] = useState([]);
  const load = () => Promise.all([api('/faculty/subjects'), api('/faculty/announcements')]).then(([subjectData, announcementData]) => { setSubjects(subjectData.subjects); setList(announcementData.announcements); }).catch((error) => setMessage(error.message));
   
  useEffect(() => { load(); }, []);
  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await api('/faculty/announcements', { method: 'POST', body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), targetYears: years }) });
      form.reset(); setYears([]); setMessage('Announcement sent. Students were notified.'); load();
    } catch (error) { setMessage(error.message); }
  };
  const toggle = (year) => setYears(years.includes(year) ? years.filter((item) => item !== year) : [...years, year]);
  return <>
    <div className="page-heading"><div><p className="eyebrow">Faculty workspace</p><h1>Announcements</h1><span>{message || 'Choose the subject and which year(s) should receive it.'}</span></div></div>
    <div className="content-grid"><section className="panel"><div className="panel-heading"><h2>New announcement</h2></div>
      <form className="compact-form" onSubmit={submit}>
        <label>Subject<select required name="subjectId">{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}{subject.academicYear ? ` (${subject.academicYear})` : ''}</option>)}</select></label>
        <div className="year-picker"><span>Send to</span><button type="button" className={`year-chip ${years.length === 0 ? 'on' : ''}`} onClick={() => setYears([])}>All years</button>{YEARS.map((year) => <button type="button" key={year} className={`year-chip ${years.includes(year) ? 'on' : ''}`} onClick={() => toggle(year)}>{year}</button>)}</div>
        <label>Title<input required name="title" maxLength="120" /></label>
        <label>Message<textarea required name="message" rows="4" /></label>
        <button className="primary-button">Send announcement</button>
      </form></section>
      <section className="panel"><div className="panel-heading"><h2>Sent ({list.length})</h2></div>
        {list.length ? list.map((item) => <SeenRow key={item.id} type="announcement" item={item} title={item.title} subtitle={`${subjects.find((subject) => subject.id === item.subjectId)?.name || 'Subject'} · ${item.targetYears?.length ? item.targetYears.join(', ') : 'All years'} · ${dateTime(item.createdAt)}`} />) : <p className="muted-copy">No announcements yet.</p>}
      </section></div>
  </>;
}

export function FacultySeen() {
  const [assignments, setAssignments] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/faculty/assignments').then((data) => setAssignments(data.assignments)).catch((caught) => setError(caught.message)); }, []);
  return <>
    <div className="page-heading"><div><p className="eyebrow">Faculty workspace</p><h1>Seen / unseen</h1><span>{error || 'See which students have opened each assignment. Open one to view the full list.'}</span></div></div>
    <section className="panel">{assignments ? (assignments.length ? assignments.map((item) => <SeenRow key={item.id} type="assignment" item={item} title={item.title} subtitle={`${item.subject?.name || ''} · due ${dateTime(item.deadline)}`} />) : <p className="muted-copy">No assignments yet.</p>) : <p className="loading">Loading...</p>}</section>
  </>;
}

export function FacultyWorkload() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/faculty/workload').then(setData).catch((caught) => setError(caught.message)); }, []);
  if (!data) return <p className="loading">{error || 'Loading workload...'}</p>;
  const crowded = data.days.filter((day) => day.assignments.length > 1 || day.hours > 6);
  return <>
    <div className="page-heading"><div><p className="eyebrow">Faculty workspace</p><h1>Workload planner</h1><span>Deadlines you have set. Spread them out so students are not overloaded.</span></div>
      <button className="secondary-button" onClick={() => downloadFile('/faculty/export/grades.csv', 'grades.csv').catch((caught) => setError(caught.message))}><Download size={15} /> Export grades (CSV)</button></div>
    <div className="stats-grid"><div className="stat-card"><div><span>Pending reviews</span><strong>{data.pendingReviews}</strong><small>Submissions waiting for you</small></div></div><div className="stat-card"><div><span>Upcoming deadlines</span><strong>{data.days.reduce((sum, day) => sum + day.assignments.length, 0)}</strong><small>On {data.days.length} different days</small></div></div><div className="stat-card"><div><span>Crowded days</span><strong>{crowded.length}</strong><small>2+ deadlines or 6h+ of work</small></div></div></div>
    <section className="panel"><div className="panel-heading"><h2>Estimated student hours due per day</h2></div><BarChart data={data.days.map((day) => ({ label: day.date.slice(5), value: day.hours }))} /></section>
    <section className="panel"><div className="panel-heading"><h2>Deadline calendar</h2></div>
      {data.days.length ? data.days.map((day) => <div key={day.date} className={`workload-day ${day.assignments.length > 1 || day.hours > 6 ? 'crowded' : ''}`}><strong>{new Date(`${day.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })}</strong><span>{day.assignments.map((item) => item.title).join(' · ')}</span><em>{day.hours}h{day.assignments.length > 1 ? ' · consider moving one' : ''}</em></div>) : <p className="muted-copy">No upcoming deadlines.</p>}
    </section>
  </>;
}

import { useEffect, useMemo, useState } from 'react';
import { Wand2 } from 'lucide-react';
import { api } from './api';

const keyOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dayLabel = (key) => new Date(`${key}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' });
const when = (value) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const hoursText = (value) => `${Math.round(value * 100) / 100}h`;

export default function StudentPlanner() {
  const [state, setState] = useState(null);
  const [message, setMessage] = useState('');
  const [drafts, setDrafts] = useState({});
  const [now] = useState(() => Date.now());
  const load = () => api('/students/planner').then(setState).catch((error) => setMessage(error.message));
   
  useEffect(() => { load(); }, []);

  const days = useMemo(() => Array.from({ length: 14 }, (_, offset) => { const date = new Date(); date.setDate(date.getDate() + offset); return keyOf(date); }), []);
  if (!state) return <p className="loading">{message || 'Loading your planner...'}</p>;

  const plannedOn = (day) => state.items.flatMap((item) => item.plans.filter((plan) => plan.date === day).map((plan) => ({ item, hours: plan.hours })));
  const loadOn = (day) => plannedOn(day).reduce((sum, entry) => sum + entry.hours, 0);
  const unfinished = state.items.filter((item) => item.remainingHours > 0);
  const overdue = state.items.filter((item) => new Date(item.deadline) < now);
  const run = async (request) => { try { setState(await request()); setMessage(''); } catch (error) { setMessage(error.message); } };
  const addDay = (item, date, hours) => run(() => api(`/students/planner/${item.assignmentId}`, { method: 'PUT', body: JSON.stringify({ plannedDate: date, hours: Number(hours) }) }));
  const removeDay = (item, date) => run(() => api(`/students/planner/${item.assignmentId}?date=${date}`, { method: 'DELETE' }));

  // Splits the unplanned hours of each task over the days before its deadline, always using the lightest day first.
  const autoPlan = async () => {
    const totals = Object.fromEntries(days.map((day) => [day, loadOn(day)]));
    try {
      let next = state;
      for (const item of unfinished) {
        const lastDay = keyOf(new Date(item.deadline));
        const pool = days.filter((day) => day <= lastDay);
        const options = pool.length ? pool : [days[0]];
        const added = {};
        let left = item.remainingHours;
        while (left > 0.001) {
          const best = options.reduce((winner, day) => (totals[day] < totals[winner] ? day : winner), options[0]);
          const free = state.dailyHours - totals[best];
          const chunk = free >= 0.5 ? Math.min(left, free) : left;
          totals[best] += chunk;
          added[best] = (added[best] || 0) + chunk;
          left -= chunk;
        }
        for (const [day, hours] of Object.entries(added)) {
          const existing = item.plans.find((plan) => plan.date === day)?.hours || 0;
          next = await api(`/students/planner/${item.assignmentId}`, { method: 'PUT', body: JSON.stringify({ plannedDate: day, hours: Math.round((existing + hours) * 100) / 100 }) });
        }
      }
      setState(next);
      setMessage('Plan created. Adjust any day you like.');
    } catch (error) { setMessage(error.message); }
  };
  const setCapacity = (value) => run(() => api('/students/planner-settings', { method: 'PUT', body: JSON.stringify({ dailyHours: Number(value) }) }));

  return <>
    <div className="page-heading"><div><p className="eyebrow">Student workspace</p><h1>Workload planner</h1><span>{message || 'Spread pending work across the next two weeks so nothing piles up before a deadline.'}</span></div></div>
    <section className="panel planner-toolbar">
      <label>Hours I can study per day<input type="number" min="0.5" max="16" step="0.5" defaultValue={state.dailyHours} onBlur={(event) => event.target.value && Number(event.target.value) !== state.dailyHours && setCapacity(event.target.value)} /></label>
      <button className="primary-button" onClick={autoPlan} disabled={!unfinished.length}><Wand2 size={16} /> Auto-plan {unfinished.length || ''} task{unfinished.length === 1 ? '' : 's'}</button>
      <span className="muted-copy">{state.items.length} pending · {hoursText(state.items.reduce((sum, item) => sum + item.estimatedHours, 0))} estimated · {hoursText(unfinished.reduce((sum, item) => sum + item.remainingHours, 0))} not yet planned</span>
    </section>
    {overdue.length > 0 && <div className="planner-alert">{overdue.length} pending assignment{overdue.length > 1 ? 's are' : ' is'} already past the deadline: {overdue.map((item) => item.title).join(', ')}.</div>}
    <div className="planner-days">{days.map((day) => {
      const hours = loadOn(day);
      const due = state.items.filter((item) => keyOf(new Date(item.deadline)) === day);
      return <article key={day} className={`planner-day ${hours > state.dailyHours ? 'over' : ''}`}>
        <header><strong>{dayLabel(day)}</strong><small>{hoursText(hours)} / {hoursText(state.dailyHours)}</small></header>
        <div className="load-bar"><i style={{ width: `${Math.min(1, hours / state.dailyHours) * 100}%` }} /></div>
        {hours > state.dailyHours && <small className="over-note">Over your daily limit</small>}
        {plannedOn(day).map(({ item, hours: planned }) => <div className="planner-chip" key={item.assignmentId}><span>{item.title}<small>{hoursText(planned)}</small></span><button type="button" onClick={() => removeDay(item, day)} aria-label={`Remove ${item.title} from this day`}>×</button></div>)}
        {due.map((item) => <div className="due-tag" key={item.assignmentId}>Due: {item.title}</div>)}
      </article>;
    })}</div>
    <section className="panel"><div className="panel-heading"><h2>Pending work</h2></div>
      {state.items.length ? <div className="table-wrap"><table><thead><tr><th>Assignment</th><th>Deadline</th><th>Planned</th><th>Add a day</th><th>Hours</th><th /></tr></thead><tbody>
        {state.items.map((item) => { const draft = drafts[item.assignmentId] || {}; const date = draft.date ?? ''; const hours = draft.hours ?? (item.remainingHours || item.estimatedHours);
          return <tr key={item.assignmentId}><td><b>{item.title}</b><br /><small>{item.subject}</small></td><td>{when(item.deadline)}</td>
            <td>{hoursText(item.plannedHours)} of {hoursText(item.estimatedHours)}{item.remainingHours > 0 ? <><br /><small>{hoursText(item.remainingHours)} left to plan</small></> : <><br /><small>Fully planned</small></>}</td>
            <td><input type="date" min={keyOf(new Date())} value={date} onChange={(event) => setDrafts({ ...drafts, [item.assignmentId]: { ...draft, date: event.target.value } })} /></td>
            <td><input className="hours-input" type="number" min="0.25" max="24" step="0.25" value={hours} onChange={(event) => setDrafts({ ...drafts, [item.assignmentId]: { ...draft, hours: event.target.value } })} /></td>
            <td><button className="secondary-button" disabled={!date} onClick={() => { addDay(item, date, hours); setDrafts({ ...drafts, [item.assignmentId]: {} }); }}>Add</button></td></tr>; })}
      </tbody></table></div> : <p className="muted-copy">Nothing pending. Enjoy the free time.</p>}
    </section>
  </>;
}

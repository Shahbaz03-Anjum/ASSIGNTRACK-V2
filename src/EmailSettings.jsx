import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { api } from './api';

export default function EmailSettings() {
  const [state, setState] = useState(null);
  const [notifyEmail, setNotifyEmail] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [message, setMessage] = useState('');
  const apply = (data) => { setState(data); setNotifyEmail(data.notifyEmail); setEnabled(data.enabled); };
  useEffect(() => {
    api('/profile/email-notifications').then(apply).catch((error) => setMessage(error.message));
  }, []);
  if (!state) return <p className="muted-copy">{message}</p>;
  const save = async (event) => {
    event.preventDefault();
    try { const data = await api('/profile/email-notifications', { method: 'PUT', body: JSON.stringify({ notifyEmail, enabled }) }); apply(data); setMessage(data.enabled ? `Saved. Notifications will also be emailed to ${data.address}.` : 'Saved. Email notifications are off.'); } catch (error) { setMessage(error.message); }
  };
  const test = async () => { try { setMessage((await api('/profile/email-notifications/test', { method: 'POST' })).message); } catch (error) { setMessage(error.message); } };
  return <section className="panel profile-email-panel">
    <div className="panel-heading"><h2><Mail size={18} /> Email notifications</h2></div>
    {!state.configured && <p className="muted-copy">Email is not switched on for this server yet. Your choices are saved and will be used once your administrator sets it up.</p>}
    <form className="compact-form" onSubmit={save}>
      <label>Send emails to (optional)<input type="email" placeholder={state.accountEmail} value={notifyEmail} onChange={(event) => setNotifyEmail(event.target.value)} /></label>
      <small className="muted-copy">Leave empty to use your college email ({state.accountEmail}).</small>
      <label className="check-row"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /><span>Also email me my AssignTrack notifications</span></label>
      <div className="avatar-actions"><button className="primary-button">Save</button><button type="button" className="secondary-button" onClick={test} disabled={!state.configured}>Send test email</button></div>
      {message && <small className="avatar-message">{message}</small>}
    </form>
  </section>;
}

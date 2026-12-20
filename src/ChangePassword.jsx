import { useState } from 'react';
import { api } from './api';
import './forgot.css';

// Blocks the portal until a user who signed in with an administrator-issued temporary password chooses their own.
export default function ChangePassword({ onDone, onLogout, needsName = false }) {
  const [name, setName] = useState('');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (password !== confirm) return setError('Passwords do not match.');
    try {
      await api('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: current, newPassword: password, ...(needsName ? { name } : {}) }) });
      onDone();
    } catch (caught) { setError(caught.message); }
    return undefined;
  };

  return <div className="popup-overlay" role="dialog" aria-modal="true">
    <form className="forgot-card" onSubmit={submit}>
      <h2>Choose a new password</h2>
      <p>You signed in with a temporary password. Please set your own password{needsName ? ' and enter your name' : ''} to continue.</p>
      {needsName && <label>Your full name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="As on your college records" /></label>}
      <label>Temporary password<input type="password" required value={current} onChange={(event) => setCurrent(event.target.value)} /></label>
      <label>New password<input type="password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters, letters and numbers" /></label>
      <label>Confirm new password<input type="password" required value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
      {error && <p className="forgot-error">{error}</p>}
      <button className="forgot-submit">Save and continue</button>
      <button type="button" className="forgot-link" onClick={onLogout}>Log out</button>
    </form>
  </div>;
}

// Always available on the profile page, for every role.
export function ChangePasswordPanel() {
  const [form, setForm] = useState({ current: '', password: '', confirm: '' });
  const [message, setMessage] = useState({ text: '', ok: false });
  const submit = async (event) => {
    event.preventDefault();
    if (form.password !== form.confirm) return setMessage({ text: 'The new passwords do not match.', ok: false });
    try {
      await api('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: form.current, newPassword: form.password }) });
      setForm({ current: '', password: '', confirm: '' });
      setMessage({ text: 'Password changed. Use the new password next time you log in.', ok: true });
    } catch (caught) { setMessage({ text: caught.message, ok: false }); }
    return undefined;
  };
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  return <section className="panel">
    <div className="panel-heading"><h2>Change password</h2></div>
    <form className="compact-form" onSubmit={submit}>
      <label>Current password<input type="password" required autoComplete="current-password" value={form.current} onChange={set('current')} /></label>
      <label>New password<input type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} placeholder="At least 8 characters, letters and numbers" /></label>
      <label>Confirm new password<input type="password" required autoComplete="new-password" value={form.confirm} onChange={set('confirm')} /></label>
      <button className="primary-button">Change password</button>
      {message.text && <small className={message.ok ? 'avatar-message' : 'forgot-error'}>{message.text}</small>}
    </form>
  </section>;
}

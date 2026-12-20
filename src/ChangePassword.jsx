import { useState } from 'react';
import { api } from './api';
import './forgot.css';

// Blocks the portal until a user who signed in with an administrator-issued temporary password chooses their own.
export default function ChangePassword({ onDone, onLogout }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (password !== confirm) return setError('Passwords do not match.');
    try {
      await api('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: current, newPassword: password }) });
      onDone();
    } catch (caught) { setError(caught.message); }
    return undefined;
  };

  return <div className="popup-overlay" role="dialog" aria-modal="true">
    <form className="forgot-card" onSubmit={submit}>
      <h2>Choose a new password</h2>
      <p>You signed in with a temporary password. Please set your own password to continue.</p>
      <label>Temporary password<input type="password" required value={current} onChange={(event) => setCurrent(event.target.value)} /></label>
      <label>New password<input type="password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters, letters and numbers" /></label>
      <label>Confirm new password<input type="password" required value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
      {error && <p className="forgot-error">{error}</p>}
      <button className="forgot-submit">Save and continue</button>
      <button type="button" className="forgot-link" onClick={onLogout}>Log out</button>
    </form>
  </div>;
}

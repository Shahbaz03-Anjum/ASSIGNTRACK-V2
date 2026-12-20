import { useState } from 'react';
import { X } from 'lucide-react';
import { api } from './api';
import './forgot.css';

export default function ForgotPassword({ initialEmail = '', onClose }) {
  const [step, setStep] = useState('request');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const request = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const data = await api('/auth/forgot', { method: 'POST', body: JSON.stringify({ email: email.trim() }) });
      setMessage(data.message);
      if (data.devResetToken) setCode(data.devResetToken);
      setStep('reset');
    } catch (caught) { setError(caught.message); }
  };

  const reset = async (event) => {
    event.preventDefault();
    setError('');
    if (password !== confirm) return setError('Passwords do not match.');
    try {
      const data = await api('/auth/reset', { method: 'POST', body: JSON.stringify({ email: email.trim(), token: code.trim(), password }) });
      setMessage(data.message);
      setDone(true);
      setTimeout(onClose, 1800);
    } catch (caught) { setError(caught.message); }
    return undefined;
  };

  return <div className="popup-overlay" role="dialog" aria-modal="true">
    <div className="forgot-card">
      <button className="forgot-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
      <h2>Reset your password</h2>
      {done ? <p className="forgot-ok">{message}</p> : step === 'request'
        ? <form onSubmit={request}>
          <p>Enter your college login ID. A one-time reset code is generated for you.</p>
          <label>College email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="24bit14@aiktc.ac.in" /></label>
          {error && <p className="forgot-error">{error}</p>}
          <button className="forgot-submit">Get reset code</button>
          <button type="button" className="forgot-link" onClick={() => setStep('reset')}>I already have a code</button>
        </form>
        : <form onSubmit={reset}>
          {message && <p className="forgot-note">{message}</p>}
          <label>College email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Reset code<input required value={code} onChange={(event) => setCode(event.target.value)} placeholder="8-character code" autoComplete="one-time-code" /></label>
          <label>New password<input type="password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters, letters and numbers" /></label>
          <label>Confirm new password<input type="password" required value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
          {error && <p className="forgot-error">{error}</p>}
          <button className="forgot-submit">Set new password</button>
        </form>}
    </div>
  </div>;
}

import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import express from 'express';
import { FRONTEND_URL, allowDevResetToken, googleConfig, googleConfigured, isProduction } from '../lib/config.js';
import { syncEnrollment } from '../lib/enrollment.js';
import { accountIsUsable, auth, fail, findUser, publicUser, signToken } from '../lib/http.js';
import { derivedClass, isCollegeEmail, parseStudentLoginId, passwordProblem } from '../lib/identity.js';
import { audit } from '../lib/audit.js';
import { mailEnabled, sendMail } from '../lib/mailer.js';
import { notifyAdmins } from '../lib/notify.js';
import { settings } from '../lib/settings.js';
import { createAttemptLimiter, persistentMap, rateLimit, tooManyAttempts } from '../lib/security.js';
import { db, id, now, save } from '../lib/store.js';

export const authRouter = express.Router();

const loginLimiter = createAttemptLimiter({ max: () => settings().loginMaxAttempts, attempts: persistentMap(() => db.loginAttempts, save) });
const failLogin = (key, email, user) => {
  loginLimiter.fail(key);
  if (loginLimiter.blocked(key)) {
    audit(user || null, 'login.locked', `Too many failed logins for ${email}`);
    notifyAdmins({ title: 'Login locked', message: `Too many failed logins for ${email}. They are blocked for a few minutes.`, type: 'security' });
  }
};
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const validSemesters = { FY: ['I', 'II'], SY: ['III', 'IV'], TY: ['V', 'VI'] };
const GENERIC_LOGIN_ERROR = 'Invalid email or password.';

authRouter.get('/providers', (_req, res) => res.json({ google: googleConfigured(), demo: !isProduction }));

authRouter.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const key = `${req.ip}|${email}`;
  if (loginLimiter.blocked(key)) return tooManyAttempts(res, loginLimiter.retryAfterSeconds(key));
  if (!isCollegeEmail(email)) return fail(res, 400, 'Please use your AIKTC college email address.');
  const user = db.users.find((item) => item.email.toLowerCase() === email);
  if (!user) { failLogin(key, email, null); return fail(res, 401, GENERIC_LOGIN_ERROR); }
  if (user.suspended === true) return fail(res, 403, `Your account is suspended${user.suspendedReason ? `: ${user.suspendedReason}` : '.'} Please contact the administrator.`);
  if (user.role !== 'admin' && settings().maintenanceMode) return fail(res, 503, settings().maintenanceMessage);
  if (user.isActivated === false) return fail(res, 403, 'Your login ID has been created but not activated yet. Use Create Account (or Continue with Google) to activate it.');
  if (user.role === 'faculty' && user.isAuthorized !== true) return fail(res, 403, 'This faculty account has not been authorized.');
  if (user.isActive === false || user.active === false) return fail(res, 403, 'Your account is currently inactive. Please contact the administrator.');
  if (!user.passwordHash) return fail(res, 403, 'No password is set for this account yet. Use Continue with Google or Forgot Password.');
  if (!(await bcrypt.compare(String(req.body?.password || ''), user.passwordHash))) { failLogin(key, email, user); return fail(res, 401, GENERIC_LOGIN_ERROR); }
  loginLimiter.clear(key);
  if (user.role === 'admin') audit(user, 'login', 'Administrator signed in', req);
  return res.json({ token: signToken(user), user: publicUser(user) });
});

// Students activate the login ID that the administrator created for them.
authRouter.post('/register', rateLimit({ max: 30 }), async (req, res) => {
  if (!settings().allowRegistration) return fail(res, 403, 'Account activation is switched off right now. Please contact the administrator.');
  const { name, email, academicYear, password } = req.body || {};
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!name || !normalizedEmail || !password) return fail(res, 400, 'Full name, college email, and password are required.');
  if (!isCollegeEmail(normalizedEmail)) return fail(res, 400, 'Please use your AIKTC college email address.');
  const parsed = parseStudentLoginId(normalizedEmail, db.departments);
  if (!parsed) return fail(res, 400, 'Please enter a valid student login ID: batch year + department code + roll number, for example 24bit14@aiktc.ac.in.');
  const problem = passwordProblem(password);
  if (problem) return fail(res, 400, problem);
  if (!validSemesters[academicYear]?.includes(String(req.body.semester || '').toUpperCase())) return fail(res, 400, 'Please select a valid semester for your year.');
  const user = db.users.find((item) => item.email.toLowerCase() === normalizedEmail);
  if (!user || user.role !== 'student') return fail(res, 403, 'This login ID has not been created by the administrator yet. Please contact the administrator.');
  if (user.isActivated !== false) return fail(res, 409, 'This login ID is already registered. Please log in.');
  Object.assign(user, { name: String(name).trim(), passwordHash: await bcrypt.hash(String(password), 10), academicYear, semester: String(req.body.semester).toUpperCase(), isActivated: true, mustChangePassword: false, updatedAt: now() });
  syncEnrollment(user);
  notifyAdmins({ title: 'Student account activated', message: `${user.name} (${user.email.split('@')[0]}) activated their login ID.`, type: 'account' });
  save();
  return res.status(201).json({ user: publicUser(user) });
});

authRouter.get('/me', auth, (req, res) => res.json({ user: publicUser(findUser(req.user.id)) }));
authRouter.post('/logout', (_req, res) => res.json({ message: 'Logged out.' }));

authRouter.post('/change-password', auth, async (req, res) => {
  const user = findUser(req.user.id);
  const { currentPassword, newPassword } = req.body || {};
  const chosenName = String(req.body?.name || '').trim().slice(0, 80);
  if (!user.passwordHash || !(await bcrypt.compare(String(currentPassword || ''), user.passwordHash))) return fail(res, 401, 'Your current password is incorrect.');
  const problem = passwordProblem(newPassword);
  if (problem) return fail(res, 400, problem);
  if (newPassword === currentPassword) return fail(res, 400, 'Choose a new password that is different from the current one.');
  Object.assign(user, { passwordHash: await bcrypt.hash(String(newPassword), 10), mustChangePassword: false, updatedAt: now() });
  if (chosenName && !user.name) user.name = chosenName;
  save();
  return res.json({ user: publicUser(user) });
});

// Password reset. There is no email service in this project, so the one-time code is printed in the server console
// (and returned to the browser only when ALLOW_DEV_RESET_TOKEN=true outside production). Administrators can also
// issue a temporary password from the Accounts page.
authRouter.post('/forgot', rateLimit({ max: 10 }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const response = { message: mailEnabled() ? 'If this account exists, a reset code has been emailed to it.' : 'If this account exists, a reset code has been generated. Ask your administrator for the code or a temporary password.' };
  const user = isCollegeEmail(email) ? db.users.find((item) => item.email.toLowerCase() === email) : null;
  if (user && accountIsUsable(user)) {
    const token = crypto.randomBytes(4).toString('hex').toUpperCase();
    db.passwordResets = db.passwordResets.filter((item) => item.userId !== user.id && item.expiresAt > Date.now());
    db.passwordResets.push({ id: id('reset'), userId: user.id, tokenHash: sha256(token), expiresAt: Date.now() + 30 * 60 * 1000 });
    save();
    const mailed = await sendMail({ to: user.email, subject: 'AssignTrack password reset code', text: `Hello ${user.name},\n\nYour AssignTrack password reset code is ${token}. It is valid for 30 minutes.\nIf you did not ask for this, you can ignore this email.` });
    if (!mailed) console.log(`[password-reset] ${user.email} reset code: ${token} (valid 30 minutes)`);
    if (mailed) response.message = 'A reset code has been emailed to you. It is valid for 30 minutes.';
    if (allowDevResetToken) response.devResetToken = token;
  }
  res.json(response);
});

authRouter.post('/reset', rateLimit({ max: 10 }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const token = String(req.body?.token || '').trim().toUpperCase();
  const invalid = () => fail(res, 400, 'That reset code is invalid or has expired.');
  const problem = passwordProblem(req.body?.password);
  if (problem) return fail(res, 400, problem);
  const user = db.users.find((item) => item.email.toLowerCase() === email);
  if (!user || !token) return invalid();
  const record = db.passwordResets.find((item) => item.userId === user.id && item.expiresAt > Date.now());
  const given = Buffer.from(sha256(token));
  if (!record || !crypto.timingSafeEqual(given, Buffer.from(record.tokenHash))) return invalid();
  Object.assign(user, { passwordHash: await bcrypt.hash(String(req.body.password), 10), mustChangePassword: false, isActivated: true, tokenVersion: (user.tokenVersion || 0) + 1, updatedAt: now() });
  db.passwordResets = db.passwordResets.filter((item) => item.userId !== user.id);
  save();
  return res.json({ message: 'Password updated. You can now log in.' });
});

// ---------- Google OAuth ----------
const googleStates = new Map();
const backToLogin = (res, message) => res.redirect(`${FRONTEND_URL}/?authError=${encodeURIComponent(message)}`);
const redirectUriFor = (req) => googleConfig().redirectUri || `${req.protocol}://${req.get('host')}/api/auth/google/callback`;

authRouter.get('/google', (req, res) => {
  if (!googleConfigured()) return backToLogin(res, 'Google login is not set up yet. Please ask the administrator to configure it, or log in with your password.');
  const state = crypto.randomBytes(16).toString('hex');
  googleStates.forEach((expires, key) => { if (expires < Date.now()) googleStates.delete(key); });
  googleStates.set(state, Date.now() + 10 * 60 * 1000);
  const params = new URLSearchParams({ client_id: googleConfig().clientId, redirect_uri: redirectUriFor(req), response_type: 'code', scope: 'openid email profile', prompt: 'select_account', hd: 'aiktc.ac.in', state });
  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

authRouter.get('/google/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return backToLogin(res, 'Google sign-in was cancelled.');
  if (!code || !state || !(googleStates.get(state) > Date.now())) return backToLogin(res, 'Google sign-in expired. Please try again.');
  googleStates.delete(state);
  try {
    const { clientId, clientSecret } = googleConfig();
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUriFor(req), grant_type: 'authorization_code' }) });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok) return backToLogin(res, 'Google authentication failed. Check the OAuth credentials and redirect URI.');
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    const profile = await profileResponse.json();
    if (!profile.email || !profile.sub || profile.email_verified !== true) return backToLogin(res, 'Google did not return a verified college profile.');
    const email = profile.email.toLowerCase();
    if (!isCollegeEmail(email)) return backToLogin(res, 'Please sign in with your AIKTC college Google account.');
    const user = db.users.find((item) => item.googleId === profile.sub || item.email.toLowerCase() === email);
    if (!user) return backToLogin(res, `No login ID exists for ${email}. Ask the administrator to create it first.`);
    if (user.googleId && user.googleId !== profile.sub) return backToLogin(res, 'This account is linked to a different Google account.');
    if (user.role === 'faculty' && user.isAuthorized !== true) return backToLogin(res, 'This faculty account has not been authorized.');
    if (user.suspended === true) return backToLogin(res, 'Your account is suspended. Please contact the administrator.');
    if (settings().maintenanceMode && user.role !== 'admin') return backToLogin(res, settings().maintenanceMessage);
    if (user.isActive === false || user.active === false) return backToLogin(res, 'Your account is currently inactive. Please contact the administrator.');
    // A verified college Google account proves ownership of the admin-created login ID, so it activates it.
    if (user.isActivated === false) {
      Object.assign(user, { isActivated: true, name: user.name || profile.name || user.username, updatedAt: now() });
      if (user.role === 'student') { Object.assign(user, user.academicYear ? {} : derivedClass(user.enrollmentYear)); syncEnrollment(user); }
    }
    user.googleId = profile.sub;
    save();
    return res.redirect(`${FRONTEND_URL}/?authToken=${encodeURIComponent(signToken(user))}`);
  } catch (caught) {
    console.error('Google OAuth error:', caught.message);
    return backToLogin(res, 'Google authentication could not be completed. Please try again.');
  }
});

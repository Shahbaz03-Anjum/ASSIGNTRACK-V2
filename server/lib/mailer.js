import { env } from 'node:process';
import { settings } from './settings.js';
import { db } from './store.js';

// Optional email. Set SMTP_HOST (and usually SMTP_USER / SMTP_PASS / MAIL_FROM) in .env to turn it on.
export const mailEnabled = () => Boolean(env.SMTP_HOST);

let transport;
let override = null;
// Tests (or another provider) can replace the real SMTP sender.
export const setMailTransport = (replacement) => { override = replacement || null; };

export async function sendMail({ to, subject, text }) {
  if (!mailEnabled()) return false;
  try {
    if (override) { await override({ to, subject, text }); return true; }
    if (!transport) {
      const { default: nodemailer } = await import('nodemailer');
      transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT || 587),
        secure: env.SMTP_SECURE === 'true',
        ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } } : {}),
      });
    }
    await transport.sendMail({ from: env.MAIL_FROM || env.SMTP_USER || 'AssignTrack <no-reply@aiktc.ac.in>', to, subject, text });
    return true;
  } catch (error) {
    console.error('[mail] could not send email:', error.message);
    return false;
  }
}

// ---------- email copies of in-app notifications ----------
export const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim()) && String(value).length <= 160;
export const notificationAddress = (user) => (user.notifyEmail && validEmail(user.notifyEmail) ? user.notifyEmail : user.email);
export const emailNotificationsOn = () => mailEnabled() && settings().emailEnabled !== false;

let queue = Promise.resolve();
// Everybody gets an email copy unless they switched it off on their profile. Runs in the background,
// one message at a time, so a slow mail server never slows down the app.
export function queueEmails(recipientIds, { title, message }) {
  if (!emailNotificationsOn()) return;
  const wanted = new Set(recipientIds);
  db.users
    .filter((user) => wanted.has(user.id) && user.emailOptOut !== true && user.isActive !== false && !user.suspended && validEmail(notificationAddress(user)))
    .forEach((user) => {
      const text = `Hello ${user.name},\n\n${message}\n\nOpen AssignTrack to see the details.\n— AssignTrack\n\nYou can turn these emails off from your Profile page.`;
      queue = queue.then(() => sendMail({ to: notificationAddress(user), subject: `AssignTrack: ${title}`, text })).catch(() => {});
    });
}
export const mailIdle = () => queue;

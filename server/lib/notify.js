import { db, id, now } from './store.js';
import { queueEmails } from './mailer.js';

// Sends one in-app notification to each recipient. `ref` ({type:'assignment'|'announcement'|..., id}) lets faculty see who has opened it.
export function notify(recipientIds, { title, message, type, link = '', ref = null }) {
  const createdAt = now();
  const recipients = [...new Set(recipientIds)].filter(Boolean);
  recipients.forEach((recipientId) =>
    db.notifications.push({ id: id('notification'), recipientId, title, message, type, read: false, createdAt, link, ...(ref ? { ref } : {}) }),
  );
  queueEmails(recipients, { title, message });
}

export const notifyAdmins = (payload) => notify(db.users.filter((user) => user.role === 'admin' && user.isActive !== false).map((user) => user.id), { link: '/admin/notifications', ...payload });

const refOf = (notification) => {
  if (notification.ref) return notification.ref;
  const match = /^\/student\/assignments\/(.+)$/.exec(notification.link || '');
  return match ? { type: 'assignment', id: match[1] } : null;
};

export function markSeen(userId, type, refId) {
  let changed = false;
  db.notifications.forEach((notification) => {
    const ref = refOf(notification);
    if (notification.recipientId === userId && !notification.read && ref?.type === type && ref.id === refId) {
      notification.read = true;
      notification.readAt = now();
      changed = true;
    }
  });
  return changed;
}

// Who has seen (opened) an assignment or announcement that was sent as a notification.
export function seenReport(type, refId) {
  const rows = db.notifications
    .filter((notification) => { const ref = refOf(notification); return ref?.type === type && ref.id === refId; })
    .map((notification) => {
      const user = db.users.find((item) => item.id === notification.recipientId);
      return { studentId: notification.recipientId, name: user?.name || 'Student', loginId: user?.email?.split('@')[0] || '', seen: Boolean(notification.read), seenAt: notification.readAt || null };
    });
  return { total: rows.length, seen: rows.filter((row) => row.seen).length, rows: rows.sort((a, b) => Number(a.seen) - Number(b.seen) || a.loginId.localeCompare(b.loginId)) };
}

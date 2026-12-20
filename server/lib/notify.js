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

// Who has seen (opened) an assignment or announcement. For an assignment every assigned student is listed, even one who was
// added to the class later and never received a notification: opening the assignment or submitting work counts as seen.
export function seenReport(type, refId) {
  const rows = new Map();
  const add = (studentId, seen, seenAt) => {
    const user = db.users.find((item) => item.id === studentId);
    const row = rows.get(studentId) || { studentId, name: user?.name || 'Student', loginId: user?.email?.split('@')[0] || '', seen: false, seenAt: null };
    if (seen && !row.seen) { row.seen = true; row.seenAt = seenAt || row.seenAt; }
    rows.set(studentId, row);
  };
  db.notifications
    .filter((notification) => { const ref = refOf(notification); return ref?.type === type && ref.id === refId; })
    .forEach((notification) => add(notification.recipientId, Boolean(notification.read), notification.readAt));
  if (type === 'assignment') {
    const assignment = db.assignments.find((item) => item.id === refId);
    (assignment?.studentIds || []).forEach((studentId) => add(studentId, Boolean(assignment.seenBy?.[studentId]), assignment.seenBy?.[studentId]));
    db.submissions.filter((item) => item.assignmentId === refId).forEach((item) => add(item.studentId, true, item.submittedAt));
  }
  const list = [...rows.values()];
  return { total: list.length, seen: list.filter((row) => row.seen).length, rows: list.sort((a, b) => Number(a.seen) - Number(b.seen) || a.loginId.localeCompare(b.loginId)) };
}

// Remembers that a student opened an assignment, whether or not a notification exists for it.
export function markAssignmentOpened(assignment, studentId) {
  assignment.seenBy = assignment.seenBy || {};
  if (assignment.seenBy[studentId]) return false;
  assignment.seenBy[studentId] = now();
  return true;
}

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { uploadDir } from '../lib/config.js';
import { audit } from '../lib/audit.js';
import { allow, auth, fail, findUser, publicUser } from '../lib/http.js';
import { notify, notifyAdmins, seenReport } from '../lib/notify.js';
import { EDITABLE_SETTINGS, settings } from '../lib/settings.js';
import { emailNotificationsOn, notificationAddress, sendMail, validEmail } from '../lib/mailer.js';
import { COLLECTIONS, db, id, now, save } from '../lib/store.js';

export const featuresRouter = express.Router();

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const sendCsv = (res, name, header, rows) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` });
  res.send(`\ufeff${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`);
};
const dayKey = (date) => new Date(date).toISOString().slice(0, 10);
const percent = (item) => (item.maximumMarks ? Math.round((item.marks / item.maximumMarks) * 100) : 0);
const estimateHours = (assignment) => {
  if (assignment.estimatedHours > 0) return assignment.estimatedHours;
  const quiz = assignment.questions?.length && assignment.questions.every((question) => question.type === 'MCQ' || question.options?.length === 4);
  return quiz ? Math.max(0.25, Math.round(assignment.questions.length * 0.05 * 100) / 100) : 3;
};

// ---------- Profile picture (all roles) ----------
featuresRouter.put('/profile/avatar', auth, (req, res) => {
  const user = findUser(req.user.id);
  const avatar = req.body?.avatar;
  if (avatar === null || avatar === '') {
    delete user.avatar;
  } else {
    if (typeof avatar !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)) return fail(res, 400, 'Please choose a PNG, JPG or WebP image.');
    if (avatar.length > 280000) return fail(res, 400, 'That picture is too large. Please choose a smaller one.');
    user.avatar = avatar;
  }
  user.updatedAt = now();
  save();
  return res.json({ user: publicUser(user) });
});

// ---------- Email notifications (all roles) ----------
const emailState = (user) => ({ configured: emailNotificationsOn(), address: notificationAddress(user), notifyEmail: user.notifyEmail || '', accountEmail: user.email, enabled: user.emailOptOut !== true });
featuresRouter.get('/profile/email-notifications', auth, (req, res) => res.json(emailState(findUser(req.user.id))));
featuresRouter.put('/profile/email-notifications', auth, (req, res) => {
  const user = findUser(req.user.id);
  const extra = String(req.body?.notifyEmail || '').trim();
  if (extra && !validEmail(extra)) return fail(res, 400, 'Enter a valid email address, or leave it empty to use your college email.');
  if (extra) user.notifyEmail = extra.toLowerCase(); else delete user.notifyEmail;
  user.emailOptOut = req.body?.enabled === false;
  save();
  return res.json(emailState(user));
});
featuresRouter.post('/profile/email-notifications/test', auth, async (req, res) => {
  const user = findUser(req.user.id);
  if (!emailNotificationsOn()) return fail(res, 400, 'Email is not set up on this server yet. Ask your administrator.');
  const sent = await sendMail({ to: notificationAddress(user), subject: 'AssignTrack: test email', text: `Hello ${user.name},\n\nThis is a test email. Email notifications are working.\n— AssignTrack` });
  return sent ? res.json({ message: `Test email sent to ${notificationAddress(user)}.` }) : fail(res, 502, 'The mail server did not accept the message. Check the SMTP settings.');
});

featuresRouter.post('/notifications/read-all', auth, (req, res) => {
  db.notifications.filter((item) => item.recipientId === req.user.id && !item.read).forEach((item) => { item.read = true; item.readAt = now(); });
  save();
  res.json({ message: 'All notifications marked as read.' });
});

// ---------- Faculty: seen / unseen, workload, export ----------
featuresRouter.get('/faculty/seen/:type/:id', auth, allow('faculty'), (req, res) => {
  const { type, id: refId } = req.params;
  const owner = type === 'assignment' ? db.assignments.find((item) => item.id === refId)?.facultyId : type === 'announcement' ? db.announcements.find((item) => item.id === refId)?.facultyId : null;
  if (owner !== req.user.id) return fail(res, 404, 'Not found.');
  return res.json(seenReport(type, refId));
});

featuresRouter.get('/faculty/workload', auth, allow('faculty'), (req, res) => {
  const mine = db.assignments.filter((item) => item.facultyId === req.user.id && item.active !== false);
  const days = new Map();
  mine.filter((item) => new Date(item.deadline) >= Date.now() - 86400000).forEach((item) => {
    const key = dayKey(item.deadline);
    const entry = days.get(key) || { date: key, assignments: [], hours: 0 };
    entry.assignments.push({ id: item.id, title: item.title, targetClass: item.targetClass, students: item.studentIds.length });
    entry.hours += estimateHours(item);
    days.set(key, entry);
  });
  const pendingReviews = db.submissions.filter((item) => item.status === 'submitted' && mine.some((assignment) => assignment.id === item.assignmentId)).length;
  res.json({ days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map((entry) => ({ ...entry, hours: Math.round(entry.hours * 10) / 10 })), pendingReviews });
});

featuresRouter.get('/faculty/export/grades.csv', auth, allow('faculty'), (req, res) => {
  const rows = db.submissions
    .map((submission) => ({ submission, assignment: db.assignments.find((item) => item.id === submission.assignmentId) }))
    .filter(({ assignment }) => assignment?.facultyId === req.user.id)
    .map(({ submission, assignment }) => {
      const student = findUser(submission.studentId);
      return [student?.email?.split('@')[0], student?.name, assignment.title, submission.attemptNumber, submission.submittedAt, submission.status, submission.marks ?? '', submission.maximumMarks ?? assignment.maximumMarks];
    });
  sendCsv(res, 'grades.csv', ['Login ID', 'Name', 'Assignment', 'Attempt', 'Submitted', 'Status', 'Marks', 'Maximum'], rows);
});

// ---------- Student: workload planner ----------
// A task can be spread over several days: one plan entry per (assignment, date).
const round = (value) => Math.round(value * 100) / 100;
const plannerState = (studentId) => {
  const student = findUser(studentId);
  const submitted = new Set(db.submissions.filter((item) => item.studentId === studentId && item.status !== 'resubmission_required').map((item) => item.assignmentId));
  const items = db.assignments
    .filter((item) => item.active !== false && item.studentIds.includes(studentId) && !submitted.has(item.id))
    .map((assignment) => {
      const plans = db.planItems.filter((item) => item.studentId === studentId && item.assignmentId === assignment.id).map((item) => ({ date: item.plannedDate, hours: item.hours })).sort((a, b) => a.date.localeCompare(b.date));
      const plannedHours = round(plans.reduce((sum, plan) => sum + plan.hours, 0));
      const estimatedHours = estimateHours(assignment);
      return { assignmentId: assignment.id, title: assignment.title, subject: db.subjects.find((subject) => subject.id === assignment.subjectId)?.name || '', deadline: assignment.deadline, estimatedHours, plans, plannedHours, remainingHours: Math.max(0, round(estimatedHours - plannedHours)) };
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
  return { dailyHours: student?.dailyHours || 3, items };
};
featuresRouter.get('/students/planner', auth, allow('student'), (req, res) => res.json(plannerState(req.user.id)));
featuresRouter.put('/students/planner-settings', auth, allow('student'), (req, res) => {
  const hours = Number(req.body?.dailyHours);
  if (!Number.isFinite(hours) || hours < 0.5 || hours > 16) return fail(res, 400, 'Daily study hours must be between 0.5 and 16.');
  findUser(req.user.id).dailyHours = hours;
  save();
  res.json(plannerState(req.user.id));
});
// Sets the hours planned for one assignment on one day (adds the day if it is new).
featuresRouter.put('/students/planner/:assignmentId', auth, allow('student'), (req, res) => {
  const assignment = db.assignments.find((item) => item.id === req.params.assignmentId && item.studentIds.includes(req.user.id));
  if (!assignment) return fail(res, 404, 'Assignment not found.');
  const plannedDate = String(req.body?.plannedDate || '');
  const hours = Number(req.body?.hours);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(plannedDate) || Number.isNaN(Date.parse(plannedDate))) return fail(res, 400, 'Choose a valid date.');
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return fail(res, 400, 'Hours must be between 0 and 24.');
  const existing = db.planItems.find((item) => item.studentId === req.user.id && item.assignmentId === assignment.id && item.plannedDate === plannedDate);
  if (existing) existing.hours = hours;
  else db.planItems.push({ id: id('plan'), studentId: req.user.id, assignmentId: assignment.id, plannedDate, hours });
  save();
  res.json(plannerState(req.user.id));
});
// Removes one day of a plan (?date=YYYY-MM-DD) or the whole plan for the assignment.
featuresRouter.delete('/students/planner/:assignmentId', auth, allow('student'), (req, res) => {
  const date = req.query.date ? String(req.query.date) : null;
  db.planItems = db.planItems.filter((item) => !(item.studentId === req.user.id && item.assignmentId === req.params.assignmentId && (!date || item.plannedDate === date)));
  save();
  res.json(plannerState(req.user.id));
});

// ---------- Admin ----------
const admin = [auth, allow('admin')];
const actor = (req) => findUser(req.user.id);
const manageable = (req, res) => {
  const user = findUser(req.params.id);
  if (!user || user.role === 'admin') { fail(res, 404, 'User not found.'); return null; }
  return user;
};

featuresRouter.post('/admin/users/:id/suspend', ...admin, (req, res) => {
  const user = manageable(req, res);
  if (!user) return undefined;
  const reason = String(req.body?.reason || '').trim().slice(0, 150);
  Object.assign(user, { suspended: true, suspendedReason: reason, suspendedAt: now(), tokenVersion: (user.tokenVersion || 0) + 1, updatedAt: now() });
  audit(actor(req), 'user.suspend', `${user.email}${reason ? ` — ${reason}` : ''}`, req);
  notifyAdmins({ title: 'Account suspended', message: `${user.email} was suspended${reason ? `: ${reason}` : '.'}`, type: 'security' });
  save();
  return res.json({ user: publicUser(user) });
});
featuresRouter.post('/admin/users/:id/unsuspend', ...admin, (req, res) => {
  const user = manageable(req, res);
  if (!user) return undefined;
  Object.assign(user, { suspended: false, suspendedReason: '', updatedAt: now() });
  audit(actor(req), 'user.unsuspend', user.email, req);
  save();
  return res.json({ user: publicUser(user) });
});
featuresRouter.post('/admin/users/:id/force-logout', ...admin, (req, res) => {
  const user = manageable(req, res);
  if (!user) return undefined;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  audit(actor(req), 'user.force-logout', user.email, req);
  save();
  return res.json({ message: `${user.name} was signed out everywhere.` });
});
featuresRouter.delete('/admin/users/:id', ...admin, (req, res) => {
  const user = manageable(req, res);
  if (!user) return undefined;
  if (user.role === 'faculty') {
    if (db.subjects.some((item) => item.facultyId === user.id)) return fail(res, 409, 'This faculty member still has subjects assigned. Reassign them first, or suspend the account instead.');
    if (db.assignments.some((item) => item.facultyId === user.id && item.active !== false)) return fail(res, 409, 'This faculty member still has active assignments. Deactivate them first, or suspend the account instead.');
  }
  if (user.role === 'student') {
    db.submissions.filter((item) => item.studentId === user.id).forEach((item) => { if (item.file?.path) fs.rmSync(path.join(uploadDir, path.basename(item.file.path)), { force: true }); });
    db.submissions = db.submissions.filter((item) => item.studentId !== user.id);
    db.doubts = db.doubts.filter((item) => item.studentId !== user.id);
    db.planItems = db.planItems.filter((item) => item.studentId !== user.id);
    db.subjects.forEach((subject) => { subject.studentIds = (subject.studentIds || []).filter((studentId) => studentId !== user.id); });
    db.assignments.forEach((assignment) => { assignment.studentIds = assignment.studentIds.filter((studentId) => studentId !== user.id); });
  }
  db.notifications = db.notifications.filter((item) => item.recipientId !== user.id);
  db.passwordResets = db.passwordResets.filter((item) => item.userId !== user.id);
  db.users = db.users.filter((item) => item.id !== user.id);
  audit(actor(req), 'user.delete', `${user.role} ${user.email}`, req);
  notifyAdmins({ title: 'Account deleted', message: `${user.role} ${user.email} was permanently deleted.`, type: 'security' });
  save();
  return res.json({ message: `${user.name} was deleted.` });
});

featuresRouter.get('/admin/reports', ...admin, (_req, res) => {
  const students = db.users.filter((item) => item.role === 'student');
  const count = (items, key) => Object.entries(items.reduce((groups, item) => { const name = key(item) || 'Unknown'; groups[name] = (groups[name] || 0) + 1; return groups; }, {})).map(([label, value]) => ({ label, value }));
  const perDay = [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const key = dayKey(Date.now() - offset * 86400000);
    perDay.push({ label: key.slice(5), value: db.submissions.filter((item) => dayKey(item.submittedAt) === key).length });
  }
  const graded = db.submissions.filter((item) => item.status === 'graded' && item.maximumMarks);
  const buckets = [['0-39%', 0, 39], ['40-59%', 40, 59], ['60-79%', 60, 79], ['80-100%', 80, 100]].map(([label, low, high]) => ({ label, value: graded.filter((item) => percent(item) >= low && percent(item) <= high).length }));
  res.json({
    totals: { students: students.length, faculty: db.users.filter((item) => item.role === 'faculty').length, subjects: db.subjects.length, assignments: db.assignments.length, submissions: db.submissions.length, suspended: db.users.filter((item) => item.suspended).length },
    studentsByYear: ['FY', 'SY', 'TY'].map((label) => ({ label, value: students.filter((item) => item.academicYear === label).length })),
    studentsByDepartment: count(students, (item) => item.department),
    submissionsPerDay: perDay,
    submissionStatus: [['Submitted', 'submitted'], ['Graded', 'graded'], ['Resubmission', 'resubmission_required']].map(([label, status]) => ({ label, value: db.submissions.filter((item) => item.status === status).length })),
    onTime: [{ label: 'On time', value: db.submissions.filter((item) => !item.isLate).length }, { label: 'Late', value: db.submissions.filter((item) => item.isLate).length }],
    gradeDistribution: buckets,
    submissionsBySubject: count(db.submissions, (item) => db.subjects.find((subject) => subject.id === db.assignments.find((assignment) => assignment.id === item.assignmentId)?.subjectId)?.name).sort((a, b) => b.value - a.value).slice(0, 8),
    facultyLoad: db.users.filter((item) => item.role === 'faculty').map((faculty) => ({ label: faculty.name, value: db.assignments.filter((item) => item.facultyId === faculty.id && item.active !== false).length })),
  });
});

featuresRouter.get('/admin/settings', ...admin, (_req, res) => res.json({ settings: settings() }));
featuresRouter.put('/admin/settings', ...admin, (req, res) => {
  const current = settings();
  const changes = [];
  for (const [key, clean] of Object.entries(EDITABLE_SETTINGS)) {
    if (req.body?.[key] === undefined) continue;
    const next = clean(req.body[key]);
    if (next !== current[key]) { changes.push(`${key}=${next}`); current[key] = next; }
  }
  if (changes.length) {
    audit(actor(req), 'settings.update', changes.join(', '), req);
    notifyAdmins({ title: 'System settings changed', message: changes.join(', '), type: 'security' });
  }
  save();
  res.json({ settings: current });
});
featuresRouter.post('/admin/security/logout-all', ...admin, (req, res) => {
  const current = settings();
  current.sessionEpoch += 1;
  audit(actor(req), 'security.logout-all', 'All sessions were ended', req);
  notifyAdmins({ title: 'Everyone was signed out', message: `${actor(req)?.name} ended all sessions.`, type: 'security' });
  save();
  res.json({ message: 'Everyone has been signed out. Please log in again.' });
});
featuresRouter.get('/admin/audit', ...admin, (req, res) => {
  const action = String(req.query.action || '');
  const entries = db.auditLogs.filter((item) => !action || item.action.startsWith(action)).slice(-300).reverse();
  res.json({ entries });
});

featuresRouter.post('/admin/broadcast', ...admin, (req, res) => {
  const title = String(req.body?.title || '').trim();
  const message = String(req.body?.message || '').trim();
  if (!title || !message) return fail(res, 400, 'Add a title and a message.');
  const audience = ['all', 'students', 'faculty'].includes(req.body?.audience) ? req.body.audience : 'all';
  const years = (Array.isArray(req.body?.years) ? req.body.years : []).filter((year) => ['FY', 'SY', 'TY'].includes(year));
  const departmentId = req.body?.departmentId || '';
  const recipients = db.users.filter((user) => {
    if (user.role === 'admin' || user.isActive === false || user.suspended) return false;
    if (audience === 'students' && user.role !== 'student') return false;
    if (audience === 'faculty' && user.role !== 'faculty') return false;
    if (user.role === 'student') {
      if (years.length && !years.includes(user.academicYear)) return false;
      if (departmentId && user.departmentId !== departmentId) return false;
    }
    if (user.role === 'faculty' && (years.length || departmentId) && audience !== 'faculty' && audience !== 'all') return false;
    return true;
  });
  if (!recipients.length) return fail(res, 400, 'No users match that audience.');
  const broadcast = { id: id('broadcast'), title, message, audience, years, departmentId, recipients: recipients.length, createdBy: req.user.id, createdAt: now() };
  db.broadcasts.push(broadcast);
  notify(recipients.map((user) => user.id), { title, message, type: 'announcement', link: '', ref: { type: 'broadcast', id: broadcast.id } });
  audit(actor(req), 'broadcast.send', `${title} → ${recipients.length} users`, req);
  save();
  return res.status(201).json({ broadcast });
});
featuresRouter.get('/admin/broadcasts', ...admin, (_req, res) =>
  res.json({ broadcasts: [...db.broadcasts].reverse().map((item) => { const report = seenReport('broadcast', item.id); return { ...item, seen: report.seen, total: report.total }; }) }),
);

featuresRouter.get('/admin/export/:what', ...admin, (req, res) => {
  const { what } = req.params;
  if (what === 'users.csv') {
    return sendCsv(res, 'users.csv', ['Login ID', 'Name', 'Role', 'Department', 'Year', 'Semester', 'Active', 'Suspended'], db.users.map((user) => [user.email, user.name, user.role, user.department || '', user.academicYear || '', user.semester || '', user.isActive !== false, Boolean(user.suspended)]));
  }
  if (what === 'submissions.csv') {
    return sendCsv(res, 'submissions.csv', ['Student', 'Name', 'Assignment', 'Submitted', 'Status', 'Late', 'Marks', 'Maximum'], db.submissions.map((item) => {
      const student = findUser(item.studentId);
      const assignment = db.assignments.find((entry) => entry.id === item.assignmentId);
      return [student?.email, student?.name, assignment?.title, item.submittedAt, item.status, Boolean(item.isLate), item.marks ?? '', item.maximumMarks ?? ''];
    }));
  }
  if (what === 'audit.csv') return sendCsv(res, 'audit-log.csv', ['Time', 'Who', 'Role', 'Action', 'Details', 'IP'], db.auditLogs.map((item) => [item.at, item.actorName, item.role, item.action, item.details, item.ip]));
  return fail(res, 404, 'Unknown export.');
});
featuresRouter.get('/admin/backup', ...admin, (req, res) => {
  audit(actor(req), 'backup.download', 'Full database backup', req);
  notifyAdmins({ title: 'Backup downloaded', message: `${actor(req)?.name} downloaded a full database backup.`, type: 'security' });
  save();
  const data = Object.fromEntries(COLLECTIONS.map((name) => [name, db[name]]));
  res.set({ 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="assigntrack-backup-${dayKey(Date.now())}.json"` });
  res.send(JSON.stringify({ exportedAt: now(), data }, null, 2));
});

import express from 'express';
import { classStudentIds } from '../lib/enrollment.js';
import { allow, auth, fail, findUser, isFacultyId, publicUser } from '../lib/http.js';
import { db, id, now, save } from '../lib/store.js';
import { assignmentView } from '../lib/views.js';

const app = express.Router();

app.get('/api/admin/dashboard', auth, allow('admin'), (_req, res) =>
  res.json({
    stats: {
      students: db.users.filter((item) => item.role === 'student').length,
      faculty: db.users.filter((item) => item.role === 'faculty').length,
      subjects: db.subjects.length,
      assignments: db.assignments.length,
      submissions: db.submissions.length,
    },
  }),
);
app.get('/api/admin/users', auth, allow('admin'), (req, res) =>
  res.json({ users: db.users.filter((item) => !req.query.role || item.role === req.query.role).map(publicUser) }),
);
app.get('/api/admin/subjects', auth, allow('admin'), (_req, res) => res.json({ subjects: db.subjects }));
app.post('/api/admin/subjects', auth, allow('admin'), (req, res) => {
  // One faculty member can teach the same subject to several batches: tick more than one class to create a subject per class.
  const requested = Array.isArray(req.body.academicYears) && req.body.academicYears.length ? req.body.academicYears : [req.body.academicYear || 'TY'];
  const years = [...new Set(requested)].filter((year) => ['FY', 'SY', 'TY'].includes(year));
  const departmentId = db.departments.some((item) => item.id === req.body.departmentId) ? req.body.departmentId : null;
  const facultyId = req.body.facultyId || null;
  if (!req.body.name || !req.body.code) return fail(res, 400, 'Subject name and code are required.');
  if (!years.length) return fail(res, 400, 'Choose at least one class (FY, SY or TY).');
  if (!isFacultyId(facultyId)) return fail(res, 400, 'Subjects can only be assigned to faculty accounts.');
  const clash = years.find((year) => db.subjects.some((item) => item.active !== false && String(item.code).toLowerCase() === String(req.body.code).toLowerCase() && (item.academicYear || 'TY') === year && (item.departmentId || null) === departmentId));
  if (clash) return fail(res, 409, `${req.body.code} already exists for ${clash} in this department.`);
  const created = years.map((academicYear) => ({
    id: id('subject'),
    departmentId,
    name: req.body.name,
    code: req.body.code,
    academicYear,
    facultyId,
    studentIds: classStudentIds(academicYear, departmentId),
    active: true,
    createdAt: now(),
  }));
  db.subjects.push(...created);
  save();
  res.status(201).json({ subject: created[0], subjects: created });
});
app.put('/api/admin/subjects/:id', auth, allow('admin'), (req, res) => {
  const subject = db.subjects.find((item) => item.id === req.params.id);
  if (!subject) return fail(res, 404, 'Subject not found.');
  const facultyId = req.body.facultyId ?? subject.facultyId;
  const academicYear = req.body.academicYear ?? subject.academicYear ?? 'TY';
  if (!['FY', 'SY', 'TY'].includes(academicYear)) return fail(res, 400, 'Subject class must be FY, SY, or TY.');
  if (!isFacultyId(facultyId)) return fail(res, 400, 'Subjects can only be assigned to faculty accounts.');
  const departmentId =
    req.body.departmentId === undefined
      ? subject.departmentId || null
      : db.departments.some((item) => item.id === req.body.departmentId)
        ? req.body.departmentId
        : null;
  Object.assign(subject, {
    name: req.body.name || subject.name,
    code: req.body.code || subject.code,
    academicYear,
    departmentId,
    facultyId,
    studentIds: classStudentIds(academicYear, departmentId),
    active: req.body.active ?? subject.active,
  });
  save();
  res.json({ subject });
});
app.get('/api/admin/assignments', auth, allow('admin'), (_req, res) =>
  res.json({ assignments: db.assignments.map((item) => assignmentView(item)) }),
);
app.get('/api/admin/submissions', auth, allow('admin'), (_req, res) =>
  res.json({
    submissions: db.submissions.map((item) => ({
      ...item,
      assignment: db.assignments.find((assignment) => assignment.id === item.assignmentId),
      student: publicUser(findUser(item.studentId)),
      faculty: publicUser(findUser(db.assignments.find((assignment) => assignment.id === item.assignmentId)?.facultyId)),
    })),
  }),
);
app.get('/api/notifications', auth, (req, res) =>
  res.json({ notifications: db.notifications.filter((item) => item.recipientId === req.user.id) }),
);
app.patch('/api/notifications/:id/read', auth, (req, res) => {
  const notification = db.notifications.find((item) => item.id === req.params.id && item.recipientId === req.user.id);
  if (!notification) return fail(res, 404, 'Notification not found.');
  notification.read = true;
  save();
  res.json({ notification });
});


export const commonRoutes = app;

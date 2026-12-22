import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import express from 'express';
import { COLLEGE_DOMAIN } from '../lib/config.js';
import { syncEnrollment } from '../lib/enrollment.js';
import { allow, auth, fail, findUser, publicUser } from '../lib/http.js';
import { SHORT_CODE_PATTERN, buildStudentLoginId, derivedClass, isCollegeEmail, normalizeShortCode, parseStudentLoginId, passwordProblem, suggestShortCode } from '../lib/identity.js';
import { db, id, now, save } from '../lib/store.js';

export const adminRouter = express.Router();
adminRouter.use(auth, allow('admin'));

const MAX_BULK = 200;
const departmentById = (departmentId) => db.departments.find((item) => item.id === departmentId);
const temporaryPassword = () => `${crypto.randomBytes(5).toString('hex')}A${crypto.randomInt(10, 99)}`;

// ---------- Departments ----------
adminRouter.get('/departments', (_req, res) => {
  res.json({
    departments: db.departments.map((department) => ({
      ...department,
      studentCount: db.users.filter((user) => user.role === 'student' && user.departmentId === department.id).length,
      facultyCount: db.users.filter((user) => user.role === 'faculty' && user.departmentId === department.id).length,
    })),
  });
});

adminRouter.post('/departments', (req, res) => {
  const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ');
  const shortCode = normalizeShortCode(req.body?.shortCode || suggestShortCode(name));
  if (name.length < 2 || name.length > 60) return fail(res, 400, 'Department name must be 2 to 60 characters.');
  if (!SHORT_CODE_PATTERN.test(shortCode)) return fail(res, 400, 'Short form must be 2 to 8 letters (a-z), for example "bit".');
  if (db.departments.some((item) => item.shortCode === shortCode)) return fail(res, 409, `The short form "${shortCode}" is already used by another department.`);
  if (db.departments.some((item) => item.name.toLowerCase() === name.toLowerCase())) return fail(res, 409, 'A department with this name already exists.');
  const department = { id: id('dept'), name, shortCode, active: true, createdAt: now() };
  db.departments.push(department);
  save();
  return res.status(201).json({ department });
});

adminRouter.put('/departments/:id', (req, res) => {
  const department = departmentById(req.params.id);
  if (!department) return fail(res, 404, 'Department not found.');
  const students = db.users.filter((user) => user.role === 'student' && user.departmentId === department.id);
  const name = req.body?.name === undefined ? department.name : String(req.body.name).trim().replace(/\s+/g, ' ');
  const shortCode = req.body?.shortCode === undefined ? department.shortCode : normalizeShortCode(req.body.shortCode);
  if (name.length < 2 || name.length > 60) return fail(res, 400, 'Department name must be 2 to 60 characters.');
  if (!SHORT_CODE_PATTERN.test(shortCode)) return fail(res, 400, 'Short form must be 2 to 8 letters (a-z).');
  if (shortCode !== department.shortCode && students.length) return fail(res, 409, 'The short form cannot change after student login IDs exist for this department.');
  if (db.departments.some((item) => item.id !== department.id && (item.shortCode === shortCode || item.name.toLowerCase() === name.toLowerCase()))) return fail(res, 409, 'Another department already uses this name or short form.');
  Object.assign(department, { name, shortCode, active: req.body?.active ?? department.active });
  db.users.filter((user) => user.departmentId === department.id).forEach((user) => { user.department = department.name; });
  save();
  return res.json({ department });
});

// ---------- Student login IDs ----------
adminRouter.post('/students', async (req, res) => {
  const { departmentId, name, password } = req.body || {};
  const batchYear = Number(req.body?.batchYear);
  const rollFrom = Number(req.body?.rollFrom);
  const rollTo = req.body?.rollTo === undefined || req.body?.rollTo === '' || req.body?.rollTo === null ? rollFrom : Number(req.body.rollTo);
  const thisYear = new Date().getFullYear();
  const department = departmentById(departmentId);
  if (!Number.isInteger(batchYear) || batchYear < thisYear - 8 || batchYear > thisYear + 1) return fail(res, 400, 'Please choose a valid batch year.');
  if (!department || department.active === false) return fail(res, 400, 'Please choose an active department.');
  if (!Number.isInteger(rollFrom) || !Number.isInteger(rollTo) || rollFrom < 1 || rollTo > 999 || rollTo < rollFrom) return fail(res, 400, 'Roll numbers must be whole numbers from 1 to 999, and "to" cannot be smaller than "from".');
  if (rollTo - rollFrom + 1 > MAX_BULK) return fail(res, 400, `You can create at most ${MAX_BULK} login IDs at once.`);
  const problem = password ? passwordProblem(password, { temporary: true }) : null;
  if (problem) return fail(res, 400, problem);
  const passwordHash = password ? await bcrypt.hash(String(password), 10) : null;
  const created = [];
  const skipped = [];
  for (let rollNo = rollFrom; rollNo <= rollTo; rollNo += 1) {
    const loginId = buildStudentLoginId(batchYear, department.shortCode, rollNo);
    const email = `${loginId}@${COLLEGE_DOMAIN}`;
    if (db.users.some((user) => user.email.toLowerCase() === email)) { skipped.push({ email, reason: 'Already exists' }); continue; }
    const user = {
      id: id('u'), name: rollFrom === rollTo && name ? String(name).trim() : '', username: loginId, email, passwordHash, role: 'student',
      studentId: `STU-${loginId.toUpperCase()}`, course: department.name, department: department.name, departmentId: department.id, shortCode: department.shortCode,
      enrollmentYear: batchYear, rollNumber: loginId, rollNo, ...derivedClass(batchYear),
      isActive: true, isAuthorized: true, isActivated: Boolean(passwordHash), mustChangePassword: Boolean(passwordHash), createdBy: req.user.id, createdAt: now(), updatedAt: now(),
    };
    db.users.push(user);
    syncEnrollment(user);
    created.push({ id: user.id, email });
  }
  if (created.length) save();
  return res.status(created.length ? 201 : 200).json({ created, skipped });
});

// ---------- Faculty login IDs ----------
adminRouter.post('/users', async (req, res) => {
  const { name, password, facultyId } = req.body || {};
  const username = String(req.body?.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const email = String(req.body?.email || (username ? `${username}@${COLLEGE_DOMAIN}` : '')).trim().toLowerCase();
  const department = departmentById(req.body?.departmentId);
  if (!name || !email) return fail(res, 400, 'Name and AIKTC login ID are required.');
  if (!isCollegeEmail(email)) return fail(res, 400, 'Please use an AIKTC college email address.');
  if (!department && !req.body?.department) return fail(res, 400, 'Please choose a department.');
  if (parseStudentLoginId(email, db.departments)) return fail(res, 400, 'That login ID looks like a student ID. Use the Students form for student accounts.');
  if (db.users.some((item) => item.email.toLowerCase() === email)) return fail(res, 409, 'This login ID already exists.');
  const problem = password ? passwordProblem(password, { temporary: true }) : null;
  if (problem) return fail(res, 400, problem);
  const nextNumber = db.users.reduce((max, item) => Math.max(max, Number(/^FAC-(\d+)$/.exec(item.facultyId || '')?.[1] || 0)), 0) + 1;
  const user = {
    id: id('u'), name: String(name).trim(), username: email.split('@')[0], email, role: 'faculty', facultyId: facultyId || `FAC-${String(nextNumber).padStart(3, '0')}`,
    department: department?.name || String(req.body.department).trim(), departmentId: department?.id || null, passwordHash: password ? await bcrypt.hash(String(password), 10) : null,
    isActive: true, isAuthorized: true, isActivated: Boolean(password), mustChangePassword: Boolean(password), createdBy: req.user.id, createdAt: now(), updatedAt: now(),
  };
  db.users.push(user);
  save();
  return res.status(201).json({ user: publicUser(user) });
});

adminRouter.put('/users/:id', (req, res) => {
  const user = findUser(req.params.id);
  if (!user || user.role === 'admin') return fail(res, 404, 'User not found.');
  const nextEmail = req.body?.email?.trim().toLowerCase();
  if (nextEmail && nextEmail !== user.email.toLowerCase()) {
    if (user.role === 'student') return fail(res, 400, 'A student login ID is built from batch year, department and roll number and cannot be edited.');
    if (!isCollegeEmail(nextEmail)) return fail(res, 400, 'Please use an AIKTC college email address.');
    if (db.users.some((item) => item.id !== user.id && item.email.toLowerCase() === nextEmail)) return fail(res, 409, 'This login ID already exists.');
  }
  const department = req.body?.departmentId ? departmentById(req.body.departmentId) : null;
  if (req.body?.departmentId && !department) return fail(res, 400, 'Department not found.');
  Object.assign(user, {
    name: req.body?.name || user.name, email: nextEmail || user.email, facultyId: req.body?.facultyId || user.facultyId,
    department: department?.name || req.body?.department || user.department, departmentId: department?.id || user.departmentId,
    isActive: req.body?.isActive ?? req.body?.active ?? user.isActive ?? user.active, isAuthorized: req.body?.isAuthorized ?? user.isAuthorized, updatedAt: now(),
  });
  if (nextEmail) user.username = user.email.split('@')[0];
  user.active = user.isActive;
  save();
  return res.json({ user: publicUser(user) });
});

adminRouter.post('/users/:id/reset-password', async (req, res) => {
  const user = findUser(req.params.id);
  if (!user || user.role === 'admin') return fail(res, 404, 'User not found.');
  const password = temporaryPassword();
  Object.assign(user, { passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true, isActivated: true, tokenVersion: (user.tokenVersion || 0) + 1, updatedAt: now() });
  db.passwordResets = db.passwordResets.filter((item) => item.userId !== user.id);
  save();
  return res.json({ temporaryPassword: password, email: user.email });
});

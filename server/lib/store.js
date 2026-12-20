import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import { dbFile, mongoDbName, mongoUri } from './config.js';

const STUDENT_EMAIL_PATTERN = /^([0-9]{2})(d?bit)([0-9]+)@aiktc\.ac\.in$/i;


export function writeJsonAtomic(file, data) {
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2));
  if (fs.existsSync(file)) {
    try { fs.copyFileSync(file, `${file}.bak`); } catch { /* backup is best effort */ }
  }
  fs.renameSync(temp, file);
}

function readStored() {
  try {
    return JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  } catch (error) {
    if (fs.existsSync(`${dbFile}.bak`)) {
      console.error('[store] assigntrack.json is unreadable; restoring from the last good backup.', error.message);
      return JSON.parse(fs.readFileSync(`${dbFile}.bak`, 'utf8'));
    }
    throw error;
  }
}

const defaultDepartment = () => ({ id: 'dept_bit', name: 'BSc IT', shortCode: 'bit', active: true, createdAt: new Date().toISOString() });

export const id = (prefix) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
export const now = () => new Date().toISOString();

function createSeed() {
  const users = [
    { id: 'u_admin', name: 'System Administrator', username: 'admin', email: 'admin@aiktc.ac.in', passwordHash: bcrypt.hashSync('Admin@123', 10), role: 'admin', isActive: true, isAuthorized: true, createdAt: now(), updatedAt: now() },
    { id: 'u_faculty', name: 'Prof. Rahul Sharma', username: 'rahul.sharma', email: 'rahul.sharma@aiktc.ac.in', passwordHash: bcrypt.hashSync('Faculty@123', 10), role: 'faculty', facultyId: 'FAC-001', department: 'Information Technology', isActive: true, isAuthorized: true, createdAt: now(), updatedAt: now() },
    { id: 'u_student', name: 'Shahbaz Anjum', username: '24bit14', email: '24bit14@aiktc.ac.in', passwordHash: bcrypt.hashSync('Student@123', 10), role: 'student', studentId: 'STU-001', enrollmentYear: 2024, course: 'BSc Information Technology', department: 'BSc IT', rollNumber: '14', semester: 'VI', isActive: true, isAuthorized: true, createdAt: now(), updatedAt: now() },
    { id: 'u_student2', name: 'Mira Desai', username: '25bit32', email: '25bit32@aiktc.ac.in', passwordHash: bcrypt.hashSync('Student@123', 10), role: 'student', studentId: 'STU-002', enrollmentYear: 2025, course: 'BSc Information Technology', department: 'BSc IT', rollNumber: '32', semester: 'VI', isActive: true, isAuthorized: true, createdAt: now(), updatedAt: now() },
  ];
  const subjects = [
    { id: 'sub_web', name: 'Web Development', code: 'WDEV601', facultyId: 'u_faculty', studentIds: ['u_student', 'u_student2'], active: true, createdAt: now() },
    { id: 'sub_db', name: 'Database Management', code: 'DBMS602', facultyId: 'u_faculty', studentIds: ['u_student', 'u_student2'], active: true, createdAt: now() },
  ];
  const assignments = [
    { id: 'a_web', title: 'Responsive Portfolio Website', description: 'Build a responsive portfolio website that presents your projects and skills clearly.', instructions: 'Use semantic HTML, responsive CSS, and submit the source files in a ZIP archive.', subjectId: 'sub_web', facultyId: 'u_faculty', studentIds: ['u_student', 'u_student2'], deadline: '2026-09-18T23:59:00.000Z', maximumMarks: 20, allowedFileTypes: ['pdf', 'zip'], maxFileSize: 10, attemptsAllowed: 2, resources: [], active: true, createdAt: now(), updatedAt: now() },
    { id: 'a_db', title: 'Database Normalization Report', description: 'Prepare a report covering normalization, ER diagrams, and relational database concepts.', instructions: 'Include diagrams and examples up to third normal form.', subjectId: 'sub_db', facultyId: 'u_faculty', studentIds: ['u_student', 'u_student2'], deadline: '2026-09-25T23:59:00.000Z', maximumMarks: 25, allowedFileTypes: ['pdf', 'docx'], maxFileSize: 8, attemptsAllowed: 1, resources: [], active: true, createdAt: now(), updatedAt: now() },
  ];
  const submissions = [];
  const notifications = [
    { id: 'n_student', recipientId: 'u_student', title: 'New assignment posted', message: 'Responsive Portfolio Website is ready for submission.', type: 'assignment', read: false, createdAt: now(), link: '/student/assignments' },
    { id: 'n_faculty', recipientId: 'u_faculty', title: 'Welcome to AssignTrack', message: 'Your faculty workspace is ready.', type: 'system', read: false, createdAt: now(), link: '/faculty/dashboard' },
  ];
  return { users, subjects, assignments, submissions, notifications, announcements: [], doubts: [], activities: [], departments: [defaultDepartment()], passwordResets: [] };
}

// Fills in missing collections and migrates older records. Returns true when anything changed.
function normalize(stored) {
  let changed = false;
  if (!Array.isArray(stored.departments) || !stored.departments.length) { stored.departments = [defaultDepartment()]; changed = true; }
  for (const name of COLLECTIONS) if (!Array.isArray(stored[name])) { stored[name] = []; changed = true; }
  if (!Array.isArray(stored.announcements)) { stored.announcements = []; changed = true; }
  if (!Array.isArray(stored.doubts)) { stored.doubts = []; changed = true; }
  const legacyIdentityMap = { 'admin@assigntrack.local': 'admin@aiktc.ac.in', 'faculty@assigntrack.local': 'rahul.sharma@aiktc.ac.in', 'student@assigntrack.local': '24bit14@aiktc.ac.in', 'mira@assigntrack.local': '25bit32@aiktc.ac.in' };
  stored.users = (stored.users || []).map((user) => {
    const next = { ...user };
    if (legacyIdentityMap[next.email?.toLowerCase()]) { next.email = legacyIdentityMap[next.email.toLowerCase()]; next.username = next.email.split('@')[0]; changed = true; }
    if (next.active !== undefined && next.isActive === undefined) { next.isActive = next.active; changed = true; }
    if (next.isAuthorized === undefined) { next.isAuthorized = next.role === 'faculty' || next.role === 'admin'; changed = true; }
    if (next.role === 'student') {
      const student = STUDENT_EMAIL_PATTERN.exec(next.email || '');
      if (student) { const rollNumber = `${student[1]}${student[2].toLowerCase()}${student[3]}`; if (!next.enrollmentYear) next.enrollmentYear = 2000 + Number(student[1]); if (!next.department) next.department = 'BSc IT'; if (next.rollNumber !== rollNumber) next.rollNumber = rollNumber; changed = true; }
    }
    if (next.role === 'student' && !next.academicYear) { next.academicYear = ['I', 'II'].includes(String(next.semester).toUpperCase()) ? 'FY' : ['III', 'IV'].includes(String(next.semester).toUpperCase()) ? 'SY' : 'TY'; changed = true; }
    if (!next.updatedAt) { next.updatedAt = next.createdAt || now(); changed = true; }
    return next;
  });
  stored.subjects = (stored.subjects || []).map((subject) => { if (!subject.academicYear) { subject.academicYear = 'TY'; changed = true; } return subject; });
  stored.users.forEach((user) => {
    if (user.role !== 'student' || user.departmentId) return;
    const code = /^\d{2}([a-z]+)\d+@/i.exec(user.email || '')?.[1]?.toLowerCase();
    if (!code) return;
    let department = stored.departments.find((item) => item.shortCode === code);
    if (!department) {
      department = { id: id('dept'), name: code === 'dbit' ? 'BSc IT (Direct Second Year)' : code.toUpperCase(), shortCode: code, active: true, createdAt: now() };
      stored.departments.push(department);
    }
    Object.assign(user, { departmentId: department.id, shortCode: code, department: department.name });
    changed = true;
  });
  return changed;
}

function loadFromFile() {
  if (!fs.existsSync(dbFile)) {
    const seed = createSeed();
    normalize(seed);
    writeJsonAtomic(dbFile, seed);
    return seed;
  }
  const stored = readStored();
  if (normalize(stored)) writeJsonAtomic(dbFile, stored);
  return stored;
}

// ---- MongoDB persistence -------------------------------------------------------------------
// The API keeps one in-memory working copy (`db`). With MONGODB_URI set, every collection of it is
// loaded from MongoDB at start-up and changed documents are written back after each save().
export const COLLECTIONS = ['users', 'subjects', 'assignments', 'submissions', 'notifications', 'announcements', 'doubts', 'activities', 'departments', 'passwordResets', 'settings', 'auditLogs', 'planItems', 'broadcasts', 'loginAttempts'];

export function createMongoPersistence(mongoDb) {
  const snapshot = {}; // collection -> Map(id -> JSON string last written)
  const toDoc = ({ id: docId, ...rest }) => ({ _id: docId, ...rest });
  const fromDoc = ({ _id, ...rest }) => ({ id: _id, ...rest });

  async function load() {
    const data = {};
    for (const name of COLLECTIONS) {
      const docs = await mongoDb.collection(name).find({}).toArray();
      data[name] = docs.map(fromDoc);
      snapshot[name] = new Map(data[name].map((doc) => [doc.id, JSON.stringify(doc)]));
    }
    return data;
  }

  async function flush(data) {
    for (const name of COLLECTIONS) {
      const known = snapshot[name] || (snapshot[name] = new Map());
      const seen = new Set();
      const ops = [];
      const pending = [];
      for (const doc of data[name] || []) {
        if (!doc.id) doc.id = id(name.slice(0, 4));
        seen.add(doc.id);
        const json = JSON.stringify(doc);
        if (known.get(doc.id) !== json) {
          ops.push({ replaceOne: { filter: { _id: doc.id }, replacement: toDoc(doc), upsert: true } });
          pending.push([doc.id, json]);
        }
      }
      const removed = [...known.keys()].filter((key) => !seen.has(key));
      if (removed.length) ops.push({ deleteMany: { filter: { _id: { $in: removed } } } });
      if (!ops.length) continue;
      await mongoDb.collection(name).bulkWrite(ops, { ordered: true });
      pending.forEach(([key, json]) => known.set(key, json));
      removed.forEach((key) => known.delete(key));
    }
  }

  return { load, flush };
}

async function connectMongo() {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  return { client, persistence: createMongoPersistence(client.db(mongoDbName)) };
}

let persistence = null;
let mongoClient = null;

async function loadDb() {
  if (!mongoUri) return loadFromFile();
  ({ client: mongoClient, persistence } = await connectMongo());
  const loaded = await persistence.load();
  let data = loaded;
  if (!COLLECTIONS.some((name) => loaded[name].length)) {
    // Empty database: import the existing JSON file if there is one, otherwise start with the demo seed.
    data = fs.existsSync(dbFile) ? readStored() : createSeed();
    console.log(`[store] MongoDB is empty; importing ${fs.existsSync(dbFile) ? 'server/data/assigntrack.json' : 'demo seed data'}.`);
  }
  for (const name of COLLECTIONS) if (!Array.isArray(data[name])) data[name] = [];
  const changed = normalize(data);
  await persistence.flush(data);
  if (changed) console.log('[store] Migrated stored records to the current format.');
  console.log(`[store] Using MongoDB database "${mongoDbName}".`);
  return data;
}

export const db = await loadDb();

let flushing = Promise.resolve();
export function flushStore() {
  if (!persistence) return Promise.resolve();
  flushing = flushing.then(() => persistence.flush(db)).catch((error) => console.error('[store] MongoDB write failed:', error.message));
  return flushing;
}

export const save = () => {
  if (persistence) { flushStore(); return; }
  writeJsonAtomic(dbFile, db);
};

export async function closeStore() {
  await flushStore();
  if (mongoClient) await mongoClient.close();
}

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'assigntrack-test-'));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), UPLOAD_DIR: path.join(tmp, 'uploads'), LOGIN_MAX_ATTEMPTS: '5', ALLOW_DEV_RESET_TOKEN: 'true', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' });
delete process.env.NODE_ENV;

let server;
let base;
const call = async (method, url, { token, body, manual } = {}) => {
  const response = await fetch(base + url, { method, redirect: manual ? 'manual' : 'follow', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data, response };
};
const login = async (email, password) => (await call('POST', '/api/auth/login', { body: { email, password } }));
let adminToken;

before(async () => {
  const { default: app } = await import('../index.js');
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  adminToken = (await login('admin@aiktc.ac.in', 'Admin@123')).data.token;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('identity helpers', async () => {
  const { suggestShortCode, derivedClass, parseStudentLoginId, buildStudentLoginId } = await import('../lib/identity.js');
  it('suggests short forms from department names', () => {
    assert.equal(suggestShortCode('BSc IT'), 'bit');
    assert.equal(suggestShortCode('BSc Computer Science'), 'bcs');
    assert.equal(suggestShortCode('BCom'), 'bcom');
  });
  it('derives class and semester from the batch year', () => {
    assert.deepEqual(derivedClass(2024, new Date('2026-12-18')), { academicYear: 'TY', semester: 'VI' });
    assert.deepEqual(derivedClass(2025, new Date('2026-07-01')), { academicYear: 'SY', semester: 'III' });
  });
  it('parses login IDs against departments', () => {
    const parsed = parseStudentLoginId('24bit14@aiktc.ac.in', [{ id: 'd', shortCode: 'bit', name: 'BSc IT' }]);
    assert.equal(parsed.batchYear, 2024);
    assert.equal(parsed.rollNo, 14);
    assert.equal(buildStudentLoginId(2024, 'bit', 5), '24bit05');
    assert.equal(buildStudentLoginId(2024, 'bit', 14), '24bit14');
    assert.equal(buildStudentLoginId(2024, 'bit', 105), '24bit105');
    assert.equal(parseStudentLoginId('24xyz14@aiktc.ac.in', [{ shortCode: 'bit' }]), null);
  });
});

describe('authentication and authorization', () => {
  it('serves the health check', async () => assert.equal((await call('GET', '/api/health')).status, 200));
  it('logs in a seeded student and rejects bad credentials with one generic message', async () => {
    assert.equal((await login('24bit14@aiktc.ac.in', 'Student@123')).status, 200);
    const wrong = await login('24bit14@aiktc.ac.in', 'nope');
    const unknown = await login('nobody@aiktc.ac.in', 'nope');
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.data.message, unknown.data.message);
  });
  it('blocks repeated failed logins', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) await login('25bit32@aiktc.ac.in', 'wrong');
    assert.equal((await login('25bit32@aiktc.ac.in', 'Student@123')).status, 429);
  });
  it('enforces roles and tokens', async () => {
    const student = (await login('24bit14@aiktc.ac.in', 'Student@123')).data.token;
    assert.equal((await call('GET', '/api/admin/departments', { token: student })).status, 403);
    assert.equal((await call('GET', '/api/admin/departments')).status, 401);
  });
});

describe('departments and admin-created login IDs', () => {
  let department;
  it('creates a department and suggests a short form', async () => {
    const created = await call('POST', '/api/admin/departments', { token: adminToken, body: { name: 'BSc Computer Science' } });
    assert.equal(created.status, 201);
    assert.equal(created.data.department.shortCode, 'bcs');
    department = created.data.department;
  });
  it('rejects duplicate or invalid short forms', async () => {
    assert.equal((await call('POST', '/api/admin/departments', { token: adminToken, body: { name: 'Other', shortCode: 'bcs' } })).status, 409);
    assert.equal((await call('POST', '/api/admin/departments', { token: adminToken, body: { name: 'Other', shortCode: 'b1' } })).status, 400);
  });
  it('creates a range of student IDs and skips existing ones', async () => {
    const body = { batchYear: 2025, departmentId: department.id, rollFrom: 5, rollTo: 7 };
    const first = await call('POST', '/api/admin/students', { token: adminToken, body });
    assert.deepEqual(first.data.created.map((item) => item.email), ['25bcs05@aiktc.ac.in', '25bcs06@aiktc.ac.in', '25bcs07@aiktc.ac.in']);
    const again = await call('POST', '/api/admin/students', { token: adminToken, body });
    assert.equal(again.data.created.length, 0);
    assert.equal(again.data.skipped.length, 3);
  });
  it('rejects invalid batch years and roll ranges', async () => {
    assert.equal((await call('POST', '/api/admin/students', { token: adminToken, body: { batchYear: 1990, departmentId: department.id, rollFrom: 1 } })).status, 400);
    assert.equal((await call('POST', '/api/admin/students', { token: adminToken, body: { batchYear: 2025, departmentId: department.id, rollFrom: 9, rollTo: 3 } })).status, 400);
  });
  it('lets a student activate only an ID the admin created', async () => {
    assert.equal((await login('25bcs05@aiktc.ac.in', 'Passw0rd1')).status, 403);
    const claim = { name: 'Test Student', email: '25bcs05@aiktc.ac.in', academicYear: 'SY', semester: 'IV', password: 'Passw0rd1' };
    assert.equal((await call('POST', '/api/auth/register', { body: claim })).status, 201);
    assert.equal((await call('POST', '/api/auth/register', { body: claim })).status, 409);
    assert.equal((await login('25bcs05@aiktc.ac.in', 'Passw0rd1')).status, 200);
    const notCreated = await call('POST', '/api/auth/register', { body: { ...claim, email: '25bcs99@aiktc.ac.in' } });
    assert.equal(notCreated.status, 403);
  });
  it('enrols students in subjects of their class and department only', async () => {
    const faculty = (await call('GET', '/api/admin/users', { token: adminToken })).data.users.find((user) => user.role === 'faculty');
    const subject = await call('POST', '/api/admin/subjects', { token: adminToken, body: { name: 'Algorithms', code: 'ALG201', academicYear: 'SY', departmentId: department.id, facultyId: faculty.id } });
    const enrolled = subject.data.subject.studentIds;
    assert.equal(enrolled.length, 3);
    const users = (await call('GET', '/api/admin/users', { token: adminToken })).data.users;
    assert.ok(enrolled.every((id) => users.find((user) => user.id === id).departmentId === department.id));
  });
  it('creates faculty login IDs and blocks student-looking IDs', async () => {
    const ok = await call('POST', '/api/admin/users', { token: adminToken, body: { name: 'Dr Test', username: 'dr.test', departmentId: department.id, password: 'Teach3rPass' } });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.user.email, 'dr.test@aiktc.ac.in');
    assert.equal((await call('POST', '/api/admin/users', { token: adminToken, body: { name: 'X', username: '24bcs1', departmentId: department.id } })).status, 400);
  });
});

describe('profile, password reset and Google', () => {
  it('stops students changing their login ID', async () => {
    const token = (await login('24bit14@aiktc.ac.in', 'Student@123')).data.token;
    const blocked = await call('PUT', '/api/students/profile', { token, body: { name: 'Aisha', email: 'someone.else@aiktc.ac.in', academicYear: 'TY', semester: 'VI' } });
    assert.equal(blocked.status, 400);
    const ok = await call('PUT', '/api/students/profile', { token, body: { name: 'Aisha K', email: '24bit14@aiktc.ac.in', academicYear: 'TY', semester: 'VI' } });
    assert.equal(ok.status, 200);
  });
  it('resets a forgotten password with a one-time code', async () => {
    const forgot = await call('POST', '/api/auth/forgot', { body: { email: 'rahul.sharma@aiktc.ac.in' } });
    assert.ok(forgot.data.devResetToken);
    assert.equal((await call('POST', '/api/auth/reset', { body: { email: 'rahul.sharma@aiktc.ac.in', token: 'WRONG123', password: 'NewPass123' } })).status, 400);
    assert.equal((await call('POST', '/api/auth/reset', { body: { email: 'rahul.sharma@aiktc.ac.in', token: forgot.data.devResetToken, password: 'NewPass123' } })).status, 200);
    assert.equal((await login('rahul.sharma@aiktc.ac.in', 'NewPass123')).status, 200);
    assert.equal((await login('rahul.sharma@aiktc.ac.in', 'Faculty@123')).status, 401);
  });
  it('issues an admin temporary password that must be changed', async () => {
    const users = (await call('GET', '/api/admin/users', { token: adminToken })).data.users;
    const student = users.find((user) => user.email === '24bit14@aiktc.ac.in');
    const temp = (await call('POST', `/api/admin/users/${student.id}/reset-password`, { token: adminToken })).data.temporaryPassword;
    const signedIn = await login('24bit14@aiktc.ac.in', temp);
    assert.equal(signedIn.data.user.mustChangePassword, true);
    const changed = await call('POST', '/api/auth/change-password', { token: signedIn.data.token, body: { currentPassword: temp, newPassword: 'Chosen123' } });
    assert.equal(changed.status, 200);
    assert.equal((await login('24bit14@aiktc.ac.in', 'Chosen123')).data.user.mustChangePassword, false);
  });
  it('creates a student with a temporary password who sets a name and password, then can change it again', async () => {
    const made = await call('POST', '/api/admin/students', { token: adminToken, body: { batchYear: 2025, departmentId: 'dept_bit', rollFrom: 9, password: 'Temp1234' } });
    assert.equal(made.status, 201);
    assert.equal(made.data.created[0].email, '25bit09@aiktc.ac.in');
    const first = await login('25bit09@aiktc.ac.in', 'Temp1234');
    assert.equal(first.status, 200);
    assert.equal(first.data.user.mustChangePassword, true);
    assert.equal(first.data.user.name, '');
    const set = await call('POST', '/api/auth/change-password', { token: first.data.token, body: { currentPassword: 'Temp1234', newPassword: 'MyOwn1234', name: 'Rita Shah' } });
    assert.equal(set.status, 200);
    assert.equal(set.data.user.name, 'Rita Shah');
    const later = await login('25bit09@aiktc.ac.in', 'MyOwn1234');
    assert.equal(later.data.user.mustChangePassword, false);
    assert.equal((await call('POST', '/api/auth/change-password', { token: later.data.token, body: { currentPassword: 'wrong', newPassword: 'Another123' } })).status, 401);
    assert.equal((await call('POST', '/api/auth/change-password', { token: later.data.token, body: { currentPassword: 'MyOwn1234', newPassword: 'Another123' } })).status, 200);
    assert.equal((await login('25bit09@aiktc.ac.in', 'Another123')).status, 200);
  });
  it('reports Google as unconfigured and redirects to the frontend with a message', async () => {
    assert.equal((await call('GET', '/api/auth/providers')).data.google, false);
    const redirect = await call('GET', '/api/auth/google', { manual: true });
    assert.equal(redirect.status, 302);
    assert.match(redirect.response.headers.get('location'), /^http:\/\/localhost:5173\/\?authError=/);
  });
});

describe('Google sign-in (Google servers stubbed)', () => {
  const realFetch = globalThis.fetch;
  let profile;
  before(() => {
    process.env.GOOGLE_CLIENT_ID = 'test-client';
    process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    process.env.GOOGLE_REDIRECT_URI = 'http://localhost:5000/api/auth/google/callback';
    globalThis.fetch = (url, options) => {
      if (String(url).startsWith('https://oauth2.googleapis.com/token')) return Promise.resolve(new Response(JSON.stringify({ access_token: 'x' }), { status: 200 }));
      if (String(url).startsWith('https://openidconnect.googleapis.com')) return Promise.resolve(new Response(JSON.stringify(profile), { status: 200 }));
      return realFetch(url, options);
    };
  });
  after(() => { globalThis.fetch = realFetch; delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET; delete process.env.GOOGLE_REDIRECT_URI; });
  const finishGoogle = async (googleProfile) => {
    profile = googleProfile;
    const start = await call('GET', '/api/auth/google', { manual: true });
    const authUrl = new URL(start.response.headers.get('location'));
    assert.equal(authUrl.hostname, 'accounts.google.com');
    assert.equal(authUrl.searchParams.get('hd'), 'aiktc.ac.in');
    const done = await call('GET', `/api/auth/google/callback?code=abc&state=${authUrl.searchParams.get('state')}`, { manual: true });
    return new URL(done.response.headers.get('location'));
  };
  it('activates an admin-created login ID and signs in without a password', async () => {
    const created = await call('POST', '/api/admin/students', { token: adminToken, body: { batchYear: 2025, departmentId: 'dept_bit', rollFrom: 71 } });
    assert.equal(created.data.created.length, 1);
    const target = await finishGoogle({ sub: 'g-71', email: '25bit71@aiktc.ac.in', email_verified: true, name: 'Google Student' });
    const token = target.searchParams.get('authToken');
    assert.ok(token);
    const me = await call('GET', '/api/auth/me', { token });
    assert.equal(me.data.user.email, '25bit71@aiktc.ac.in');
    assert.equal(me.data.user.name, 'Google Student');
    assert.equal(me.data.user.isActivated, true);
  });
  it('rejects non-college Google accounts and IDs the admin has not created', async () => {
    assert.match((await finishGoogle({ sub: 'g-x', email: 'someone@gmail.com', email_verified: true })).searchParams.get('authError'), /college/i);
    assert.match((await finishGoogle({ sub: 'g-y', email: '25bit98@aiktc.ac.in', email_verified: true })).searchParams.get('authError'), /administrator/i);
  });
  it('rejects a reused or unknown state', async () => {
    const reply = await call('GET', '/api/auth/google/callback?code=abc&state=forged', { manual: true });
    assert.match(reply.response.headers.get('location'), /authError/);
  });
});

describe('startup safety', () => {
  it('refuses to start in production without a strong JWT secret', () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./server/lib/config.js')"], { cwd: root, env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: '', DATA_DIR: path.join(tmp, 'prod') }, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /JWT_SECRET/);
  });
});

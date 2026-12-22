import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'assigntrack-features-'));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), UPLOAD_DIR: path.join(tmp, 'uploads'), LOGIN_MAX_ATTEMPTS: '50', SMTP_HOST: 'smtp.test.invalid' });
delete process.env.NODE_ENV;

let server;
let base;
const call = async (method, url, { token, body } = {}) => {
  const response = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { text }; }
  return { status: response.status, data };
};
const login = async (email, password) => (await call('POST', '/api/auth/login', { body: { email, password } })).data.token;
let admin; let faculty; let student; let assignmentId; let subjectId;

before(async () => {
  const { default: app } = await import('../index.js');
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login('admin@aiktc.ac.in', 'Admin@123');
  faculty = await login('rahul.sharma@aiktc.ac.in', 'Faculty@123');
  student = await login('24bit14@aiktc.ac.in', 'Student@123');
  subjectId = (await call('GET', '/api/faculty/subjects', { token: faculty })).data.subjects.find((item) => item.id === 'sub_web').id;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const quiz = () => ({
  title: 'Quiz one', subjectId, deadline: new Date(Date.now() + 3 * 86400000).toISOString(), maximumMarks: 2, estimatedHours: 1.5,
  questions: [1, 2].map((n) => ({ questionText: `Q${n}`, type: 'MCQ', options: ['a', 'b', 'c', 'd'], correctAnswer: 'A', marks: 1 })),
  studentIds: ['u_student'],
});

describe('MCQ marks, notifications and seen tracking', () => {
  it('hides auto-graded MCQ marks from students but not from faculty', async () => {
    const created = await call('POST', '/api/faculty/assignments', { token: faculty, body: quiz() });
    assert.equal(created.status, 201);
    assignmentId = created.data.assignment.id;
    const notices = (await call('GET', '/api/students/dashboard', { token: student })).data.notifications;
    assert.ok(notices.some((item) => item.title === 'New assignment posted' && !item.read));

    const detail = await call('GET', `/api/students/assignments/${assignmentId}`, { token: student });
    assert.equal(detail.status, 200);
    const seen = await call('GET', `/api/faculty/seen/assignment/${assignmentId}`, { token: faculty });
    assert.equal(seen.data.seen, 1);

    const questions = created.data.assignment.questions;
    const submit = await call('POST', `/api/students/assignments/${assignmentId}/quiz-submit`, { token: student, body: { answers: Object.fromEntries(questions.map((q) => [q.id, 'A'])) } });
    assert.equal(submit.status, 201);
    assert.equal(submit.data.submission.marks, undefined);
    assert.equal(submit.data.submission.marksHidden, true);
    const dash = (await call('GET', '/api/students/dashboard', { token: student })).data;
    const mine = dash.submissions.find((item) => item.assignmentId === assignmentId);
    assert.equal(mine.marks, undefined);
    assert.equal(mine.status, 'submitted');
    const grades = (await call('GET', '/api/students/grades', { token: student })).data.grades;
    assert.ok(!grades.some((item) => item.assignmentId === assignmentId));
    const facultyView = (await call('GET', '/api/faculty/submissions', { token: faculty })).data.submissions.find((item) => item.assignmentId === assignmentId);
    assert.equal(facultyView.marks, 2);
  });

  it('notifies students when faculty edits an assignment', async () => {
    const before = (await call('GET', '/api/notifications', { token: student })).data.notifications.length;
    const update = await call('PUT', `/api/faculty/assignments/${assignmentId}`, { token: faculty, body: { title: 'Quiz one (revised)' } });
    assert.equal(update.status, 200);
    const after = (await call('GET', '/api/notifications', { token: student })).data.notifications;
    assert.equal(after.length, before + 1);
    assert.equal(after.at(-1).title, 'Assignment updated');
  });

  it('targets announcements by year', async () => {
    const wrong = await call('POST', '/api/faculty/announcements', { token: faculty, body: { subjectId, title: 'Hi', message: 'FY only', targetYears: ['FY'] } });
    assert.equal(wrong.status, 400);
    const year = (await call('GET', '/api/students/profile', { token: student })).data.user.academicYear;
    const ok = await call('POST', '/api/faculty/announcements', { token: faculty, body: { subjectId, title: 'Hello', message: 'For you', targetYears: [year] } });
    assert.equal(ok.status, 201);
    const mine = (await call('GET', '/api/students/announcements', { token: student })).data.announcements;
    assert.ok(mine.some((item) => item.title === 'Hello'));
    const list = (await call('GET', '/api/faculty/announcements', { token: faculty })).data.announcements;
    assert.deepEqual(list.find((item) => item.title === 'Hello').seen, { seen: 1, total: 2 });
  });
});

describe('profile picture and planner', () => {
  it('stores and removes an avatar, rejects bad data', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    assert.equal((await call('PUT', '/api/profile/avatar', { token: student, body: { avatar: png } })).data.user.avatar, png);
    assert.equal((await call('PUT', '/api/profile/avatar', { token: student, body: { avatar: 'data:text/html;base64,AAAA' } })).status, 400);
    assert.equal((await call('PUT', '/api/profile/avatar', { token: student, body: { avatar: null } })).data.user.avatar, undefined);
  });
  it('plans work', async () => {
    const start = (await call('GET', '/api/students/planner', { token: student })).data;
    assert.ok(Array.isArray(start.items));
    const create = await call('POST', '/api/faculty/assignments', { token: faculty, body: { ...quiz(), title: 'Planner task', estimatedHours: 4 } });
    const planId = create.data.assignment.id;
    const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const saved = await call('PUT', `/api/students/planner/${planId}`, { token: student, body: { plannedDate: date, hours: 2 } });
    assert.deepEqual(saved.data.items.find((item) => item.assignmentId === planId).plans, [{ date, hours: 2 }]);
    const date2 = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const split = (await call('PUT', `/api/students/planner/${planId}`, { token: student, body: { plannedDate: date2, hours: 1.5 } })).data.items.find((item) => item.assignmentId === planId);
    assert.equal(split.plans.length, 2);
    assert.equal(split.remainingHours, 0.5);
    const trimmed = (await call('DELETE', `/api/students/planner/${planId}?date=${date}`, { token: student })).data.items.find((item) => item.assignmentId === planId);
    assert.deepEqual(trimmed.plans, [{ date: date2, hours: 1.5 }]);
    assert.equal((await call('PUT', `/api/students/planner/${planId}`, { token: student, body: { plannedDate: 'tomorrow', hours: 2 } })).status, 400);
  });
});

describe('login lock-out storage', async () => {
  const { createAttemptLimiter, persistentMap } = await import('../lib/security.js');
  it('keeps counts in a list that survives a new limiter', () => {
    const list = [];
    let saves = 0;
    const make = () => createAttemptLimiter({ max: 2, attempts: persistentMap(() => list, () => { saves += 1; }) });
    const first = make();
    first.fail('k'); first.fail('k');
    assert.equal(make().blocked('k'), true);
    assert.ok(saves >= 2);
    first.clear('k');
    assert.equal(make().blocked('k'), false);
  });
});

describe('admin tools', () => {
  it('builds graphical report data and CSV exports', async () => {
    const report = (await call('GET', '/api/admin/reports', { token: admin })).data;
    assert.equal(report.submissionsPerDay.length, 14);
    assert.ok(report.totals.students >= 2);
    const csv = await call('GET', '/api/admin/export/users.csv', { token: admin });
    assert.match(csv.data.text, /Login ID/);
    assert.equal((await call('GET', '/api/admin/reports', { token: student })).status, 403);
  });
  it('suspends, unsuspends and deletes a student', async () => {
    const created = await call('POST', '/api/admin/students', { token: admin, body: { batchYear: 2025, departmentId: 'dept_bit', rollFrom: 55, password: 'Temp@12345', name: 'Temp Student' } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const user = created.data.created[0];
    const token = await login(user.email, 'Temp@12345');
    assert.ok(token);
    assert.equal((await call('POST', `/api/admin/users/${user.id}/suspend`, { token: admin, body: { reason: 'test' } })).status, 200);
    assert.equal((await call('GET', '/api/students/dashboard', { token })).status, 401);
    assert.equal((await call('POST', '/api/auth/login', { body: { email: user.email, password: 'Temp@12345' } })).status, 403);
    await call('POST', `/api/admin/users/${user.id}/unsuspend`, { token: admin });
    assert.ok(await login(user.email, 'Temp@12345'));
    assert.equal((await call('DELETE', `/api/admin/users/${user.id}`, { token: admin })).status, 200);
    assert.equal((await call('POST', '/api/auth/login', { body: { email: user.email, password: 'Temp@12345' } })).status, 401);
  });
  it('maintenance mode blocks non-admins, and logout-all revokes sessions', async () => {
    await call('PUT', '/api/admin/settings', { token: admin, body: { maintenanceMode: true } });
    assert.equal((await call('GET', '/api/students/dashboard', { token: student })).status, 503);
    assert.equal((await call('GET', '/api/admin/dashboard', { token: admin })).status, 200);
    await call('PUT', '/api/admin/settings', { token: admin, body: { maintenanceMode: false } });
    assert.equal((await call('GET', '/api/students/dashboard', { token: student })).status, 200);
    await call('POST', '/api/admin/security/logout-all', { token: admin });
    assert.equal((await call('GET', '/api/students/dashboard', { token: student })).status, 401);
    const log = (await call('GET', '/api/admin/audit', { token: await login('admin@aiktc.ac.in', 'Admin@123') })).data.entries;
    assert.ok(log.some((item) => item.action === 'security.logout-all'));
  });
  it('broadcasts a notification', async () => {
    const token = await login('admin@aiktc.ac.in', 'Admin@123');
    const sent = await call('POST', '/api/admin/broadcast', { token, body: { title: 'Holiday', message: 'Closed Monday', audience: 'students' } });
    assert.equal(sent.status, 201);
    const student2 = await login('24bit14@aiktc.ac.in', 'Student@123');
    assert.ok((await call('GET', '/api/notifications', { token: student2 })).data.notifications.some((item) => item.title === 'Holiday'));
  });
});

describe('question-bank import with real files', () => {
  const fixtures = path.resolve(path.dirname(new URL(import.meta.url).pathname), 'fixtures');
  let token;
  before(async () => { token = await login('rahul.sharma@aiktc.ac.in', 'Faculty@123'); });
  const upload = async (name) => {
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(path.join(fixtures, name))]), name);
    const response = await fetch(`${base}/api/question-banks/import`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: response.status, data: await response.json() };
  };
  for (const name of ['questions.docx', 'questions.pdf']) {
    it(`reads MCQs and a long answer from ${name}`, async () => {
      const { status, data } = await upload(name);
      assert.equal(status, 200, JSON.stringify(data));
      assert.equal(data.questions.length, 3);
      assert.equal(data.questions[0].type, 'MCQ');
      assert.equal(data.questions[0].correctAnswer, 'B');
      assert.equal(data.questions[0].marks, 2);
      assert.equal(data.questions[1].options.length, 4);
      assert.equal(data.questions[2].type, 'Long Answer');
    });
  }
  it('reads questions from an Excel sheet', async () => {
    const { status, data } = await upload('questions.xlsx');
    assert.equal(status, 200, JSON.stringify(data));
    assert.equal(data.questions.length, 2);
    assert.equal(data.questions[1].correctAnswer, 'A');
  });
  it('rejects a file that is not a real document', async () => {
    const form = new FormData();
    form.append('file', new Blob(['not a pdf']), 'fake.pdf');
    const response = await fetch(`${base}/api/question-banks/import`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    assert.equal(response.status, 400);
  });
});

describe('Email notifications', async () => {
  const { setMailTransport, mailIdle } = await import('../lib/mailer.js');
  const sent = [];
  before(() => setMailTransport(async (mail) => { sent.push(mail); }));
  after(() => setMailTransport(null));

  it('emails everyone by default, honours opt-out and a custom address', async () => {
    const studentToken = await login('24bit14@aiktc.ac.in', 'Student@123');
    const facultyToken = await login('rahul.sharma@aiktc.ac.in', 'Faculty@123');
    const sub = (await call('GET', '/api/faculty/subjects', { token: facultyToken })).data.subjects.find((item) => item.id === 'sub_web').id;
    const announce = (title) => call('POST', '/api/faculty/announcements', { token: facultyToken, body: { subjectId: sub, title, message: 'Body text' } });
    const toStudent = () => sent.filter((mail) => mail.to === '24bit14@aiktc.ac.in' || mail.to === 'me@example.com');

    await announce('First notice');
    await mailIdle();
    assert.equal(toStudent().filter((mail) => /First notice/.test(mail.subject)).length, 1);

    assert.equal((await call('PUT', '/api/profile/email-notifications', { token: studentToken, body: { notifyEmail: 'nope', enabled: true } })).status, 400);
    const saved = await call('PUT', '/api/profile/email-notifications', { token: studentToken, body: { notifyEmail: 'Me@Example.com', enabled: true } });
    assert.equal(saved.data.address, 'me@example.com');
    await announce('Second notice');
    await mailIdle();
    assert.ok(sent.some((mail) => mail.to === 'me@example.com' && /Second notice/.test(mail.subject)));

    assert.equal((await call('POST', '/api/profile/email-notifications/test', { token: studentToken })).status, 200);

    const before = sent.length;
    await call('PUT', '/api/profile/email-notifications', { token: studentToken, body: { notifyEmail: '', enabled: false } });
    await announce('Third notice');
    await mailIdle();
    assert.equal(sent.slice(before).filter((mail) => /Third notice/.test(mail.subject) && (mail.to === 'me@example.com' || mail.to === '24bit14@aiktc.ac.in')).length, 0);
  });
});

describe('PDF question paper assignments', () => {
  const fixtures = path.resolve(path.dirname(new URL(import.meta.url).pathname), 'fixtures');
  let facultyToken; let studentToken; let subject;
  before(async () => {
    facultyToken = await login('rahul.sharma@aiktc.ac.in', 'Faculty@123');
    studentToken = await login('24bit14@aiktc.ac.in', 'Student@123');
    subject = (await call('GET', '/api/faculty/subjects', { token: facultyToken })).data.subjects.find((item) => item.id === 'sub_web').id;
  });
  const sendFile = async (url, token, name, bytes, field = 'file') => {
    const form = new FormData();
    form.append(field, new Blob([bytes]), name);
    const response = await fetch(base + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: response.status, data: await response.json().catch(() => ({})) };
  };
  const pdfBytes = () => fs.readFileSync(path.join(fixtures, 'questions.pdf'));

  it('rejects a paper that is not a real PDF and a student upload', async () => {
    assert.equal((await sendFile('/api/faculty/question-paper', facultyToken, 'fake.pdf', 'not a pdf')).status, 400);
    assert.equal((await sendFile('/api/faculty/question-paper', facultyToken, 'notes.docx', pdfBytes())).status, 400);
    assert.equal((await sendFile('/api/faculty/question-paper', studentToken, 'q.pdf', pdfBytes())).status, 403);
  });

  it('lets faculty send a PDF of questions, students download it and submit a file', async () => {
    const uploaded = await sendFile('/api/faculty/question-paper', facultyToken, 'Unit 1 paper.pdf', pdfBytes());
    assert.equal(uploaded.status, 201);
    const created = await call('POST', '/api/faculty/assignments', { token: facultyToken, body: { title: 'Unit 1 written paper', subjectId: subject, deadline: '2099-01-01T10:00', maximumMarks: 50, questions: [], questionPaper: uploaded.data.questionPaper } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const assignment = created.data.assignment;
    assert.equal(assignment.questionPaper.name, 'Unit 1 paper.pdf');
    assert.equal(assignment.questionPaper.file, undefined);

    const mine = (await call('GET', '/api/students/assignments', { token: studentToken })).data.assignments.find((item) => item.id === assignment.id);
    assert.equal(mine.questionPaper.name, 'Unit 1 paper.pdf');
    assert.ok((await call('GET', '/api/notifications', { token: studentToken })).data.notifications.some((item) => /Unit 1 written paper/.test(item.message) && /question paper/i.test(item.message)));

    const download = await fetch(`${base}/api/assignments/${assignment.id}/question-paper`, { headers: { Authorization: `Bearer ${studentToken}` } });
    assert.equal(download.status, 200);
    assert.equal(Buffer.from(await download.arrayBuffer()).subarray(0, 4).toString(), '%PDF');

    const answer = await sendFile(`/api/students/assignments/${assignment.id}/submit`, studentToken, 'answers.pdf', pdfBytes());
    assert.equal(answer.status, 201, JSON.stringify(answer.data));
    assert.equal(answer.data.submission.autoGraded, undefined);
    assert.equal(answer.data.submission.status, 'submitted');
  });

  it('keeps the paper private from students who are not assigned', async () => {
    const uploaded = await sendFile('/api/faculty/question-paper', facultyToken, 'Private.pdf', pdfBytes());
    const other = (await call('GET', '/api/admin/users', { token: await login('admin@aiktc.ac.in', 'Admin@123') })).data.users.find((user) => user.email === '25bit32@aiktc.ac.in');
    const created = await call('POST', '/api/faculty/assignments', { token: facultyToken, body: { title: 'Private paper', subjectId: subject, deadline: '2099-01-01T10:00', maximumMarks: 10, questions: [], studentIds: [other.id], questionPaper: uploaded.data.questionPaper } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const response = await fetch(`${base}/api/assignments/${created.data.assignment.id}/question-paper`, { headers: { Authorization: `Bearer ${studentToken}` } });
    assert.equal(response.status, 404);
  });

  it('refuses a made-up paper reference and still needs questions otherwise', async () => {
    const fake = await call('POST', '/api/faculty/assignments', { token: facultyToken, body: { title: 'Fake', subjectId: subject, deadline: '2099-01-01T10:00', maximumMarks: 10, questions: [], questionPaper: { file: '../../etc/passwd', name: 'x.pdf' } } });
    assert.equal(fake.status, 400);
    const none = await call('POST', '/api/faculty/assignments', { token: facultyToken, body: { title: 'Nothing', subjectId: subject, deadline: '2099-01-01T10:00', maximumMarks: 10, questions: [] } });
    assert.equal(none.status, 400);
  });
});

describe('new students on existing assignments', () => {
  it('are notified, listed as seen once they open or submit, and shown to faculty', async () => {
    const adminToken = await login('admin@aiktc.ac.in', 'Admin@123');
    const facultyToken = await login('rahul.sharma@aiktc.ac.in', 'Faculty@123');
    const made = await call('POST', '/api/admin/students', { token: adminToken, body: { batchYear: 2024, departmentId: 'dept_bit', rollFrom: 61, name: 'Late Joiner', password: 'Temp1234' } });
    assert.equal(made.status, 201);
    const first = await login('24bit61@aiktc.ac.in', 'Temp1234');
    await call('POST', '/api/auth/change-password', { token: first, body: { currentPassword: 'Temp1234', newPassword: 'MyOwn1234' } });
    const studentToken = await login('24bit61@aiktc.ac.in', 'MyOwn1234');

    const mine = (await call('GET', '/api/students/assignments', { token: studentToken })).data.assignments;
    assert.ok(mine.length > 0, 'the new student should see the class assignments');
    const open = mine.find((item) => new Date(item.deadline) > Date.now()) || mine[0];
    assert.ok((await call('GET', '/api/notifications', { token: studentToken })).data.notifications.some((item) => /assigned to you/.test(item.message)));

    const before = (await call('GET', `/api/faculty/seen/assignment/${open.id}`, { token: facultyToken })).data;
    const row = (report) => report.rows.find((item) => item.loginId === '24bit61');
    assert.ok(row(before), 'new student is listed for faculty');
    assert.equal(row(before).seen, false);

    assert.equal((await call('GET', `/api/students/assignments/${open.id}`, { token: studentToken })).status, 200);
    const afterOpen = (await call('GET', `/api/faculty/seen/assignment/${open.id}`, { token: facultyToken })).data;
    assert.equal(row(afterOpen).seen, true);
    assert.equal(afterOpen.total, before.total);

    // an assignment that never produced a notification still lists everybody, and a submission counts as seen
    const other = mine.find((item) => item.id !== open.id) || open;
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), 'fixtures/questions.pdf'))]), 'answers.pdf');
    const submitted = await fetch(`${base}/api/students/assignments/${other.id}/submit`, { method: 'POST', headers: { Authorization: `Bearer ${studentToken}` }, body: form });
    assert.equal(submitted.status, 201);
    const report = (await call('GET', `/api/faculty/seen/assignment/${other.id}`, { token: facultyToken })).data;
    assert.equal(row(report).seen, true);
    const dashboard = (await call('GET', '/api/faculty/dashboard', { token: facultyToken })).data;
    assert.ok(dashboard.submissions.some((item) => item.student.email === '24bit61@aiktc.ac.in'));
  });
});

describe('answer keys', async () => {
  const { parseAnswerKey } = await import('../lib/views.js');
  const fixtures = path.resolve(path.dirname(new URL(import.meta.url).pathname), 'fixtures');
  let facultyToken; let studentToken; let subject;
  before(async () => {
    facultyToken = await login('rahul.sharma@aiktc.ac.in', 'Faculty@123');
    studentToken = await login('24bit14@aiktc.ac.in', 'Student@123');
    subject = (await call('GET', '/api/faculty/subjects', { token: facultyToken })).data.subjects.find((item) => item.id === 'sub_web').id;
  });
  const send = async (url, token, name, bytes) => {
    const form = new FormData();
    form.append('file', new Blob([bytes]), name);
    const response = await fetch(base + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: response.status, data: await response.json().catch(() => ({})) };
  };

  it('understands common answer-key layouts and ignores question text', () => {
    assert.deepEqual(parseAnswerKey('1. B\n2) c\nQ3: D\n4 - a\n5. (B)'), { 1: 'B', 2: 'C', 3: 'D', 4: 'A', 5: 'B' });
    assert.deepEqual(parseAnswerKey('1-A 2-B 3-C'), { 1: 'A', 2: 'B', 3: 'C' });
    assert.deepEqual(parseAnswerKey('1. A dog is an animal\n2. What is HTML?'), {});
  });

  for (const [name, expected] of [['answer-key.docx', { 1: 'B', 2: 'C', 3: 'D', 4: 'A', 5: 'B' }], ['answer-key.pdf', { 1: 'B', 2: 'C', 3: 'D', 4: 'A', 5: 'B' }], ['answer-key.xlsx', { 1: 'B', 2: 'C', 3: 'D', 4: 'A', 5: 'B' }]]) {
    it(`reads the answers from ${name}`, async () => {
      const result = await send('/api/question-banks/answer-key', facultyToken, name, fs.readFileSync(path.join(fixtures, name)));
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.deepEqual(result.data.answers, expected);
    });
  }

  it('rejects fake files and student uploads', async () => {
    assert.equal((await send('/api/question-banks/answer-key', facultyToken, 'key.pdf', 'not a pdf')).status, 400);
    assert.equal((await send('/api/question-banks/answer-key', studentToken, 'key.pdf', fs.readFileSync(path.join(fixtures, 'answer-key.pdf')))).status, 403);
  });

  it('keeps an attached answer key file private from students', async () => {
    const paper = await send('/api/faculty/question-paper', facultyToken, 'paper.pdf', fs.readFileSync(path.join(fixtures, 'questions.pdf')));
    const key = await send('/api/faculty/answer-key', facultyToken, 'key.docx', fs.readFileSync(path.join(fixtures, 'answer-key.docx')));
    assert.equal(key.status, 201, JSON.stringify(key.data));
    const created = await call('POST', '/api/faculty/assignments', { token: facultyToken, body: { title: 'Paper with key', subjectId: subject, deadline: '2099-01-01T10:00', maximumMarks: 10, questions: [], questionPaper: paper.data.questionPaper, answerKey: key.data.answerKey } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.assignment.id;
    assert.equal(created.data.assignment.answerKey.name, 'key.docx');
    assert.equal(created.data.assignment.answerKey.file, undefined);
    const own = await fetch(`${base}/api/assignments/${id}/answer-key`, { headers: { Authorization: `Bearer ${facultyToken}` } });
    assert.equal(own.status, 200);
    const asStudent = await fetch(`${base}/api/assignments/${id}/answer-key`, { headers: { Authorization: `Bearer ${studentToken}` } });
    assert.equal(asStudent.status, 404);
    const studentView = (await call('GET', '/api/students/assignments', { token: studentToken })).data.assignments.find((item) => item.id === id);
    assert.equal(studentView.answerKey, undefined);
  });

  it('does not leak correct answers to students through their dashboard or submissions', async () => {
    const dashboard = JSON.stringify((await call('GET', '/api/students/dashboard', { token: studentToken })).data);
    const submissions = JSON.stringify((await call('GET', '/api/students/submissions', { token: studentToken })).data);
    assert.doesNotMatch(dashboard, /correctAnswer/);
    assert.doesNotMatch(submissions, /correctAnswer/);
  });
});

describe('assignment deadlines', () => {
  it('rejects a deadline that has already passed or is not a date', async () => {
    const token = await login('rahul.sharma@aiktc.ac.in', 'Faculty@123');
    const subject = (await call('GET', '/api/faculty/subjects', { token })).data.subjects.find((item) => item.id === 'sub_web').id;
    const body = (deadline) => ({ title: 'Deadline check', subjectId: subject, deadline, maximumMarks: 2, questions: [{ questionText: 'Q?', type: 'Short Answer', marks: 2 }] });
    assert.equal((await call('POST', '/api/faculty/assignments', { token, body: body('2020-01-01T10:00') })).status, 400);
    assert.equal((await call('POST', '/api/faculty/assignments', { token, body: body('not a date') })).status, 400);
    assert.equal((await call('POST', '/api/faculty/assignments', { token, body: body(new Date(Date.now() + 86400000).toISOString()) })).status, 201);
  });
});

describe('reported fixes: temporary passwords, answer keys, MCQ rules, batches, doubts', () => {
  const fx = (name) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', name));
  const upload = async (url, token, name, data) => {
    const form = new FormData();
    form.append('file', new Blob([data]), name);
    const response = await fetch(base + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: response.status, data: await response.json().catch(() => ({})) };
  };
  let adminToken; let facultyToken; let studentToken;
  before(async () => {
    adminToken = await login('admin@aiktc.ac.in', 'Admin@123');
    facultyToken = await login('rahul.sharma@aiktc.ac.in', 'Faculty@123');
    studentToken = await login('24bit14@aiktc.ac.in', 'Student@123');
  });

  it('accepts a simple temporary password such as 12345678 for student and faculty IDs', async () => {
    const made = await call('POST', '/api/admin/students', { token: adminToken, body: { batchYear: 2026, departmentId: 'dept_bit', rollFrom: 20, rollTo: 22, password: '12345678' } });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    assert.equal(made.data.created.length, 3);
    assert.ok(await login('26bit20@aiktc.ac.in', '12345678'));
    assert.equal((await call('POST', '/api/admin/students', { token: adminToken, body: { batchYear: 2026, departmentId: 'dept_bit', rollFrom: 30, password: '1234' } })).status, 400);
  });

  it('reads answer keys written with option text, "Answer:" or a table, and files holding both questions and key', async () => {
    const text = await upload('/api/question-banks/answer-key', facultyToken, 'Web Development MCQ Answer Key.pdf', fx('web-key-with-text.pdf'));
    assert.deepEqual(text.data.answers, { 1: 'B', 2: 'C', 3: 'A', 4: 'D', 5: 'B' });
    const table = await upload('/api/question-banks/answer-key', facultyToken, 'table.pdf', fx('web-key-table.pdf'));
    assert.deepEqual(table.data.answers, { 1: 'B', 2: 'C', 3: 'A', 4: 'D' });
    const both = await upload('/api/question-banks/answer-key', facultyToken, 'both.pdf', fx('questions-with-key.pdf'));
    assert.deepEqual(both.data.answers, { 1: 'A', 2: 'A', 3: 'B' });
  });

  it('imports the questions and their answers from one PDF without turning key lines into questions', async () => {
    const result = await upload('/api/question-banks/import', facultyToken, 'questions-with-key.pdf', fx('questions-with-key.pdf'));
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.deepEqual(result.data.questions.map((question) => [question.questionText, question.options.length, question.correctAnswer]), [
      ['What does HTML stand for?', 4, 'A'], ['Which tag creates a link?', 4, 'A'], ['CSS stands for?', 4, 'B'],
    ]);
  });

  it('requires every MCQ to be answered and never shows marks or per-question marks to students', async () => {
    const subjectId = 'sub_web';
    const mcq = (n) => ({ questionText: `Pick ${n}`, type: 'MCQ', options: ['a', 'b', 'c', 'd'], correctAnswer: 'A', marks: 1 });
    const created = await call('POST', '/api/faculty/assignments', { token: facultyToken, body: { title: 'All answers quiz', subjectId, deadline: new Date(Date.now() + 86400000).toISOString(), maximumMarks: 3, questions: [mcq(1), mcq(2), mcq(3)], studentIds: ['u_student'] } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const view = (await call('GET', `/api/students/assignments/${created.data.assignment.id}`, { token: studentToken })).data.assignment;
    assert.doesNotMatch(JSON.stringify(view.questions), /Marks:/);
    const [q1, q2, q3] = view.questions;
    const partial = await call('POST', `/api/students/assignments/${view.id}/quiz-submit`, { token: studentToken, body: { answers: { [q1.id]: 'A', [q2.id]: 'B' } } });
    assert.equal(partial.status, 400);
    const blank = await call('POST', `/api/students/assignments/${view.id}/quiz-submit`, { token: studentToken, body: { answers: { [q1.id]: 'A', [q2.id]: '', [q3.id]: 'A' } } });
    assert.equal(blank.status, 400);
    const done = await call('POST', `/api/students/assignments/${view.id}/quiz-submit`, { token: studentToken, body: { answers: { [q1.id]: 'A', [q2.id]: 'B', [q3.id]: 'A' } } });
    assert.equal(done.status, 201);
    assert.equal(done.data.submission.marks, undefined);
    assert.equal(done.data.submission.marksHidden, true);
    const dashboard = (await call('GET', '/api/students/dashboard', { token: studentToken })).data;
    assert.ok(dashboard.submissions.every((item) => !item.marksHidden || item.marks === undefined));
  });

  it('requires the MCQs of a mixed assignment to be answered too, and hides that score from students', async () => {
    const created = await call('POST', '/api/faculty/assignments', { token: facultyToken, body: { title: 'Mixed paper', subjectId: 'sub_web', deadline: new Date(Date.now() + 86400000).toISOString(), maximumMarks: 5, questions: [{ questionText: 'Pick one', type: 'MCQ', options: ['a', 'b', 'c', 'd'], correctAnswer: 'B', marks: 1 }, { questionText: 'Explain', type: 'Long Answer', marks: 4 }], studentIds: ['u_student'] } });
    assert.equal(created.status, 201);
    const view = (await call('GET', `/api/students/assignments/${created.data.assignment.id}`, { token: studentToken })).data.assignment;
    const send = (answers) => {
      const form = new FormData();
      form.append('file', new Blob([fx('questions.pdf')]), 'answers.pdf');
      if (answers) form.append('answers', JSON.stringify(answers));
      return fetch(`${base}/api/students/assignments/${view.id}/submit`, { method: 'POST', headers: { Authorization: `Bearer ${studentToken}` }, body: form }).then(async (response) => ({ status: response.status, data: await response.json() }));
    };
    assert.equal((await send(null)).status, 400);
    const ok = await send({ [view.questions[0].id]: 'B' });
    assert.equal(ok.status, 201, JSON.stringify(ok.data));
    assert.doesNotMatch(JSON.stringify(ok.data), /mcqCorrect/);
  });

  it('keeps an assignment inside the batch of its subject', async () => {
    const mine = (await call('GET', '/api/faculty/subjects', { token: facultyToken })).data.subjects;
    assert.ok(mine.every((item) => item.academicYear), 'every subject reports its batch');
    // 24bit14 is TY (sub_web). A student of another batch must be rejected for it.
    const other = await call('POST', '/api/admin/students', { token: adminToken, body: { batchYear: 2026, departmentId: 'dept_bit', rollFrom: 70 } });
    assert.equal(other.status, 201);
    const outsider = other.data.created[0].id;
    const body = { title: 'Wrong batch', subjectId: 'sub_web', deadline: new Date(Date.now() + 86400000).toISOString(), maximumMarks: 2, questions: [{ questionText: 'Q', type: 'Short Answer', marks: 2 }], studentIds: [outsider] };
    assert.equal((await call('POST', '/api/faculty/assignments', { token: facultyToken, body })).status, 400);
    const wholeClass = await call('POST', '/api/faculty/assignments', { token: facultyToken, body: { ...body, studentIds: [], targetClass: 'FY' } });
    assert.equal(wholeClass.status, 201);
    assert.ok(!wholeClass.data.assignment.studentIds.includes(outsider));
  });

  it('lets admin create one subject for several batches at once', async () => {
    const result = await call('POST', '/api/admin/subjects', { token: adminToken, body: { name: 'Python', code: 'PY101', facultyId: 'u_faculty', departmentId: 'dept_bit', academicYears: ['FY', 'SY'] } });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    assert.deepEqual(result.data.subjects.map((item) => item.academicYear), ['FY', 'SY']);
    assert.equal((await call('POST', '/api/admin/subjects', { token: adminToken, body: { name: 'Python', code: 'PY101', facultyId: 'u_faculty', departmentId: 'dept_bit', academicYears: ['FY'] } })).status, 409);
    const grouped = (await call('GET', '/api/faculty/subjects', { token: facultyToken })).data.subjects.map((item) => item.academicYear);
    assert.deepEqual(grouped, [...grouped].sort((a, b) => ['FY', 'SY', 'TY'].indexOf(a) - ['FY', 'SY', 'TY'].indexOf(b)));
  });

  it('sends the doubt reply notification to the doubts page', async () => {
    const assignments = (await call('GET', '/api/students/assignments', { token: studentToken })).data.assignments;
    const quiz = assignments.find((item) => item.questions?.length);
    const doubt = await call('POST', `/api/students/assignments/${quiz.id}/doubts`, { token: studentToken, body: { assignmentId: quiz.id, questionId: quiz.questions[0].id, message: 'Why?' } });
    assert.equal(doubt.status, 201, JSON.stringify(doubt.data));
    const id = doubt.data.doubt.id;
    const reply = await call('PATCH', `/api/faculty/doubts/${id}`, { token: facultyToken, body: { reply: 'Because.' } });
    assert.equal(reply.status, 200);
    const notices = (await call('GET', '/api/notifications', { token: studentToken })).data.notifications;
    assert.equal(notices.find((item) => item.title === 'Faculty replied to your doubt').link, '/student/doubts');
  });
});

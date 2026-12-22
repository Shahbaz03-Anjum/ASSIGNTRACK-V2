import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { uploadDir } from '../lib/config.js';
import { syncEnrollment } from '../lib/enrollment.js';
import { allow, auth, fail, findUser, publicUser } from '../lib/http.js';
import { db, id, now, save } from '../lib/store.js';
import { markAssignmentOpened, markSeen } from '../lib/notify.js';
import { forStudent, marksHidden } from '../lib/visibility.js';
import { checkUploadedFile } from '../lib/filecheck.js';
import { assignmentView, upload } from '../lib/views.js';

const app = express.Router();
// Students get the assignment without answer keys or other students' details.
const assignmentViewFor = (assignmentId, studentId) => { const found = db.assignments.find((item) => item.id === assignmentId); return found ? assignmentView(found, studentId) : undefined; };

app.get('/api/students/dashboard', auth, allow('student'), (req, res) => {
  const assignments = db.assignments
    .filter((item) => item.active && item.studentIds.includes(req.user.id))
    .map((item) => assignmentView(item, req.user.id));
  const dueSoon = assignments.filter(
    (item) => !item.submission && new Date(item.deadline) > Date.now() && new Date(item.deadline) - Date.now() < 48 * 3600000,
  );
  dueSoon.forEach((assignment) => {
    const reminderId = `deadline_${assignment.id}_${req.user.id}`;
    if (!db.notifications.some((item) => item.id === reminderId))
      db.notifications.push({
        id: reminderId,
        recipientId: req.user.id,
        title: 'Deadline reminder',
        message: `${assignment.title} is due soon.`,
        type: 'deadline',
        read: false,
        createdAt: now(),
        link: `/student/assignments/${assignment.id}`,
      });
  });
  if (dueSoon.length) save();
  const submissions = db.submissions
    .filter((item) => item.studentId === req.user.id)
    .map((item) => ({ ...forStudent(item), assignment: assignmentViewFor(item.assignmentId, req.user.id) }));
  const graded = submissions.filter((item) => item.status === 'graded');
  const average = graded.length
    ? Math.round(graded.reduce((sum, item) => sum + (item.marks / item.maximumMarks) * 100, 0) / graded.length)
    : 0;
  res.json({
    user: publicUser(findUser(req.user.id)),
    assignments,
    submissions,
    notifications: db.notifications
      .filter((item) => item.recipientId === req.user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    stats: {
      total: assignments.length,
      pending: assignments.filter((item) => !item.submission).length,
      submitted: submissions.filter((item) => item.status === 'submitted').length,
      graded: graded.length,
      dueSoon: assignments.filter(
        (item) => !item.submission && new Date(item.deadline) > Date.now() && new Date(item.deadline) - Date.now() < 7 * 86400000,
      ).length,
      average,
    },
  });
});
app.get('/api/students/announcements', auth, allow('student'), (req, res) => {
  const subjectIds = db.subjects.filter((subject) => subject.studentIds?.includes(req.user.id)).map((subject) => subject.id);
  const year = findUser(req.user.id)?.academicYear;
  const visible = db.announcements.filter((item) => subjectIds.includes(item.subjectId) && (!item.targetYears?.length || item.targetYears.includes(year)));
  let changed = false;
  visible.forEach((item) => { if (markSeen(req.user.id, 'announcement', item.id)) changed = true; });
  if (changed) save();
  res.json({ announcements: visible.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
});
app.post('/api/students/assignments/:id/doubts', auth, allow('student'), (req, res) => {
  const assignment = db.assignments.find((item) => item.id === req.params.id && item.studentIds.includes(req.user.id));
  if (!assignment || !req.body.message) return fail(res, 400, 'Assignment and doubt message are required.');
  const doubt = {
    id: id('doubt'),
    assignmentId: assignment.id,
    questionId: req.body.questionId || null,
    studentId: req.user.id,
    facultyId: assignment.facultyId,
    message: String(req.body.message).trim(),
    reply: '',
    status: 'pending',
    createdAt: now(),
    repliedAt: null,
  };
  db.doubts.push(doubt);
  db.notifications.push({
    id: id('notification'),
    recipientId: assignment.facultyId,
    title: 'New assignment doubt',
    message: `${findUser(req.user.id)?.name || 'A student'} asked a doubt on ${assignment.title}.`,
    type: 'doubt',
    read: false,
    createdAt: now(),
    link: '/faculty/doubts',
  });
  save();
  res.status(201).json({ doubt });
});
app.get('/api/students/doubts', auth, allow('student'), (req, res) =>
  res.json({ doubts: db.doubts.filter((item) => item.studentId === req.user.id) }),
);
app.get('/api/students/assignments', auth, allow('student'), (req, res) =>
  res.json({
    assignments: db.assignments
      .filter((item) => item.active && item.studentIds.includes(req.user.id))
      .map((item) => assignmentView(item, req.user.id)),
  }),
);
app.get('/api/students/assignments/:id', auth, allow('student'), (req, res) => {
  const item = db.assignments.find((assignment) => assignment.id === req.params.id && assignment.studentIds.includes(req.user.id));
  if (item) { const a = markSeen(req.user.id, 'assignment', item.id); const b = markAssignmentOpened(item, req.user.id); if (a || b) save(); }
  return item ? res.json({ assignment: assignmentView(item, req.user.id) }) : fail(res, 404, 'Assignment not found.');
});
app.post('/api/students/assignments/:id/quiz-submit', auth, allow('student'), (req, res) => {
  const assignment = db.assignments.find((item) => item.id === req.params.id && item.active && item.studentIds.includes(req.user.id));
  if (!assignment) return fail(res, 404, 'Assignment not found.');
  const questions = assignment.questions || [];
  if (
    !questions.length ||
    !questions.every(
      (question) =>
        question.type === 'MCQ' ||
        question.type === 'Multiple Choice' ||
        (Array.isArray(question.options) && question.options.length === 4),
    )
  )
    return fail(res, 400, 'This assignment is not an MCQ quiz.');
  let answers;
  try {
    answers = Object.fromEntries(
      Object.entries(typeof req.body.answers === 'string' ? JSON.parse(req.body.answers) : req.body.answers || {}).map(([key, value]) => [
        key,
        String(value).trim().toUpperCase(),
      ]),
    );
  } catch {
    return fail(res, 400, 'Quiz answers could not be read.');
  }
  if (questions.some((question) => !['A', 'B', 'C', 'D'].includes(answers[question.id])))
    return fail(res, 400, 'Please answer every question before submitting.');
  const attempts = db.submissions.filter((item) => item.assignmentId === assignment.id && item.studentId === req.user.id);
  if (attempts.length >= assignment.attemptsAllowed) return fail(res, 400, 'You have used all allowed submission attempts.');
  const isLate = Date.now() > new Date(assignment.deadline).getTime();
  const correctAnswers = questions.filter(
    (question) =>
      answers[question.id] ===
      String(question.correctAnswer || '')
        .trim()
        .toUpperCase(),
  ).length;
  const marks = Math.round((correctAnswers / questions.length) * assignment.maximumMarks * 100) / 100;
  const quizFileName = `${id('quiz')}.txt`;
  const submittedAt = now();
  const quizReport = [
    `Assignment: ${assignment.title}`,
    `Student: ${findUser(req.user.id)?.name || 'Student'}`,
    `Submitted: ${submittedAt}`,
    `Marks: ${marks} / ${assignment.maximumMarks}`,
    '',
    'Multiple Choice Answers:',
    ...questions.map((question, index) => {
      const selected = answers[question.id];
      const optionText = question.options?.[selected.charCodeAt(0) - 65] || '';
      return [
        `${index + 1}. ${question.questionText}`,
        ...(question.options || []).map((option, optionIndex) => `   ${String.fromCharCode(65 + optionIndex)}. ${option}`),
        `Selected answer: ${selected}. ${optionText}`,
        `Correct answer: ${question.correctAnswer || '-'}`,
        '',
      ].join('\n');
    }),
  ].join('\n');
  fs.writeFileSync(path.join(uploadDir, quizFileName), quizReport);
  const submission = {
    id: id('submission'),
    assignmentId: assignment.id,
    studentId: req.user.id,
    file: {
      name: `${assignment.title}-quiz.txt`,
      path: quizFileName,
      size: fs.statSync(path.join(uploadDir, quizFileName)).size,
      type: 'text/plain',
    },
    answers,
    comment: String(req.body.comment || ''),
    submittedAt,
    attemptNumber: attempts.length + 1,
    status: 'graded',
    autoGraded: true,
    isLate,
    marks,
    feedback: `Automatically graded: ${correctAnswers} of ${questions.length} correct.`,
    evaluatedAt: now(),
    maximumMarks: assignment.maximumMarks,
  };
  db.submissions.push(submission);
  db.notifications.push({
    id: id('notification'),
    recipientId: assignment.facultyId,
    title: 'New quiz submission received',
    message: `${findUser(req.user.id).name} submitted ${assignment.title}.`,
    type: 'submission',
    read: false,
    createdAt: now(),
    link: '/faculty/submissions',
  });
  save();
  res.status(201).json({ submission: forStudent(submission) });
});
app.post('/api/students/assignments/:id/submit', auth, allow('student'), upload.single('file'), (req, res) => {
  const assignment = db.assignments.find((item) => item.id === req.params.id && item.active && item.studentIds.includes(req.user.id));
  if (!assignment) return fail(res, 404, 'Assignment not found.');
  const questions = assignment.questions || [];
  const mcqs = questions.filter((question) => question.type === 'MCQ' || question.type === 'Multiple Choice');
  // A pure quiz is graded automatically; an assignment that mixes MCQs with written questions needs a file as well.
  const isQuiz = mcqs.length > 0 && mcqs.length === questions.length;
  let answers = {};
  if (mcqs.length) {
    try {
      answers = Object.fromEntries(
        Object.entries(typeof req.body.answers === 'string' ? JSON.parse(req.body.answers || '{}') : req.body.answers || {}).map(([key, value]) => [key, String(value).trim().toUpperCase()]),
      );
    } catch {
      return fail(res, 400, 'Quiz answers could not be read.');
    }
    const missing = mcqs.filter((question) => !['A', 'B', 'C', 'D'].includes(answers[question.id])).length;
    if (missing) return fail(res, 400, `Please answer every multiple-choice question before submitting (${missing} not answered).`);
  }
  if (!isQuiz) {
    if (!req.file) return fail(res, 400, 'Please upload a PDF, document, presentation, or ZIP file.');
    if (!checkUploadedFile(req.file)) return fail(res, 400, 'That file does not look like a real PDF, Office document or ZIP. Please upload the original file.');
  }
  const attempts = db.submissions.filter((item) => item.assignmentId === assignment.id && item.studentId === req.user.id);
  if (attempts.length >= assignment.attemptsAllowed) return fail(res, 400, 'You have used all allowed submission attempts.');
  const isLate = Date.now() > new Date(assignment.deadline).getTime();
  const correctAnswers = mcqs.filter((question) => answers[question.id] === String(question.correctAnswer || '').trim().toUpperCase()).length;
  const quizMarks = isQuiz ? Math.round((correctAnswers / assignment.questions.length) * assignment.maximumMarks * 100) / 100 : null;
  const submission = {
    id: id('submission'),
    assignmentId: assignment.id,
    studentId: req.user.id,
    file: req.file ? { name: req.file.originalname, path: req.file.filename, size: req.file.size, type: req.file.mimetype } : null,
    answers: mcqs.length ? answers : {},
    ...(mcqs.length && !isQuiz ? { mcqCorrect: correctAnswers, mcqTotal: mcqs.length } : {}),
    comment: String(req.body.comment || ''),
    submittedAt: now(),
    attemptNumber: attempts.length + 1,
    status: isQuiz ? 'graded' : 'submitted',
    isLate,
    maximumMarks: assignment.maximumMarks,
    ...(isQuiz
      ? {
          autoGraded: true,
          marks: quizMarks,
          feedback: `Automatically graded: ${correctAnswers} of ${assignment.questions.length} correct.`,
          evaluatedAt: now(),
        }
      : {}),
  };
  db.submissions.push(submission);
  db.notifications.push({
    id: id('notification'),
    recipientId: assignment.facultyId,
    title: 'New submission received',
    message: `${findUser(req.user.id).name} submitted ${assignment.title}.`,
    type: 'submission',
    read: false,
    createdAt: now(),
    link: '/faculty/submissions',
  });
  save();
  res.status(201).json({ submission: forStudent(submission) });
});
app.get('/api/students/submissions', auth, allow('student'), (req, res) =>
  res.json({
    submissions: db.submissions
      .filter((item) => item.studentId === req.user.id)
      .map((item) => ({ ...forStudent(item), assignment: assignmentViewFor(item.assignmentId, req.user.id) })),
  }),
);
app.get('/api/students/grades', auth, allow('student'), (req, res) =>
  res.json({ grades: db.submissions.filter((item) => item.studentId === req.user.id && item.status === 'graded' && !marksHidden(item)) }),
);
app.get('/api/students/notifications', auth, allow('student'), (req, res) =>
  res.json({ notifications: db.notifications.filter((item) => item.recipientId === req.user.id) }),
);
app.get('/api/students/profile', auth, allow('student'), (req, res) => res.json({ user: publicUser(findUser(req.user.id)) }));
app.put('/api/students/profile', auth, allow('student'), (req, res) => {
  const user = findUser(req.user.id);
  const academicYear = ['FY', 'SY', 'TY'].includes(req.body.academicYear) ? req.body.academicYear : user.academicYear;
  const validSemesters = { FY: ['I', 'II'], SY: ['III', 'IV'], TY: ['V', 'VI'] };
  const semester = validSemesters[academicYear]?.includes(String(req.body.semester || '').toUpperCase())
    ? String(req.body.semester).toUpperCase()
    : user.semester;
  if (!validSemesters[academicYear]?.includes(semester)) return fail(res, 400, 'Please select a valid semester for your year.');
  if (req.body.email && String(req.body.email).trim().toLowerCase() !== user.email.toLowerCase())
    return fail(res, 400, 'Your login ID can only be changed by the administrator.');
  Object.assign(user, { name: String(req.body.name || user.name).trim(), academicYear, semester, updatedAt: now() });
  syncEnrollment(user);
  save();
  res.json({ user: publicUser(user) });
});


export const studentRoutes = app;

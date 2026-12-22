import express from 'express';
import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';
import fs from 'node:fs';
import path from 'node:path';
import { uploadDir } from '../lib/config.js';
import { allow, auth, fail, findUser, publicUser } from '../lib/http.js';
import { db, id, now, save } from '../lib/store.js';
import { audit } from '../lib/audit.js';
import { notify, seenReport } from '../lib/notify.js';
import { marksHidden } from '../lib/visibility.js';
import { checkUploadedFile } from '../lib/filecheck.js';
import { ensureSubmissionFile, subjectFor, assignmentView, normalizeQuestion, validateQuestions, parseQuestionBank, parseExcelQuestionBank, parseAnswerKey, parseExcelAnswerKey, splitKeySection, upload } from '../lib/views.js';

const app = express.Router();

app.get('/api/faculty/dashboard', auth, allow('faculty'), (req, res) => {
  const assignments = db.assignments.filter((item) => item.facultyId === req.user.id);
  const submissions = db.submissions
    .filter((item) => assignments.some((a) => a.id === item.assignmentId))
    .map((item) => {
      const submission = ensureSubmissionFile(item);
      return {
        ...submission,
        assignment: db.assignments.find((assignment) => assignment.id === submission.assignmentId),
        student: publicUser(findUser(submission.studentId)),
      };
    });
  res.json({
    user: publicUser(findUser(req.user.id)),
    assignments: assignments.map((item) => assignmentView(item)),
    submissions,
    stats: {
      assignments: assignments.length,
      students: new Set(assignments.flatMap((item) => item.studentIds)).size,
      pending: submissions.filter((item) => item.status === 'submitted').length,
      graded: submissions.filter((item) => item.status === 'graded').length,
      upcoming: assignments.filter((item) => new Date(item.deadline) > Date.now()).length,
    },
    notifications: db.notifications.filter((item) => item.recipientId === req.user.id),
  });
});
app.post('/api/faculty/announcements', auth, allow('faculty'), (req, res) => {
  const subject = subjectFor(req.body.subjectId);
  if (!subject || subject.facultyId !== req.user.id || !req.body.title || !req.body.message)
    return fail(res, 400, 'Choose an assigned subject and provide announcement details.');
  const targetYears = (Array.isArray(req.body.targetYears) ? req.body.targetYears : []).filter((year) => ['FY', 'SY', 'TY'].includes(year));
  const recipients = (subject.studentIds || []).filter((studentId) => !targetYears.length || targetYears.includes(findUser(studentId)?.academicYear));
  if (!recipients.length) return fail(res, 400, 'No students in that subject belong to the selected year(s).');
  const announcement = {
    id: id('announcement'),
    facultyId: req.user.id,
    subjectId: subject.id,
    title: String(req.body.title).trim(),
    message: String(req.body.message).trim(),
    targetYears,
    createdAt: now(),
  };
  db.announcements.push(announcement);
  notify(recipients, { title: announcement.title, message: announcement.message, type: 'announcement', link: '/student/notifications', ref: { type: 'announcement', id: announcement.id } });
  audit(findUser(req.user.id), 'announcement.create', `${announcement.title} → ${targetYears.join(', ') || 'all years'}`);
  save();
  res.status(201).json({ announcement });
});
app.get('/api/faculty/announcements', auth, allow('faculty'), (req, res) =>
  res.json({
    announcements: db.announcements
      .filter((item) => item.facultyId === req.user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => { const report = seenReport('announcement', item.id); return { ...item, seen: { seen: report.seen, total: report.total } }; }),
  }),
);
app.get('/api/faculty/doubts', auth, allow('faculty'), (req, res) =>
  res.json({
    doubts: db.doubts
      .filter((item) => item.facultyId === req.user.id)
      .map((item) => {
        const assignment = db.assignments.find((candidate) => candidate.id === item.assignmentId);
        const questionIndex = assignment?.questions?.findIndex((question) => question.id === item.questionId) ?? -1;
        return {
          ...item,
          questionNumber: questionIndex >= 0 ? questionIndex + 1 : null,
          questionText: questionIndex >= 0 ? assignment.questions[questionIndex].questionText : '',
          student: publicUser(findUser(item.studentId)),
          assignment,
        };
      }),
  }),
);
app.patch('/api/faculty/doubts/:id', auth, allow('faculty'), (req, res) => {
  const doubt = db.doubts.find((item) => item.id === req.params.id && item.facultyId === req.user.id);
  if (!doubt || !req.body.reply) return fail(res, 400, 'A reply is required.');
  Object.assign(doubt, {
    reply: String(req.body.reply).trim(),
    status: req.body.status === 'resolved' ? 'resolved' : 'answered',
    repliedAt: now(),
  });
  db.notifications.push({
    id: id('notification'),
    recipientId: doubt.studentId,
    title: 'Faculty replied to your doubt',
    message: doubt.reply,
    type: 'doubt',
    read: false,
    createdAt: now(),
    link: '/student/doubts',
  });
  save();
  res.json({ doubt });
});
app.get('/api/faculty/assignments', auth, allow('faculty'), (req, res) =>
  res.json({ assignments: db.assignments.filter((item) => item.facultyId === req.user.id).map((item) => assignmentView(item)) }),
);
// Students an assignment can go to: the subject's own roster (its batch and department), optionally narrowed to chosen students.
const audienceFor = (subject, requested) => {
  const roster = subject.studentIds || [];
  if (!Array.isArray(requested) || !requested.length) return { students: [...roster] };
  const outside = requested.filter((studentId) => !roster.includes(studentId));
  if (outside.length) return { error: `${outside.length} selected student(s) are not enrolled in ${subject.name} (${subject.academicYear || 'TY'}). Choose students from this subject's class.` };
  return { students: [...new Set(requested)] };
};
app.post('/api/faculty/assignments', auth, allow('faculty'), (req, res) => {
  const {
    title,
    subjectId,
    description,
    instructions,
    deadline,
    maximumMarks,
    studentIds,
    allowedFileTypes,
    maxFileSize,
    attemptsAllowed,
    questions,
    estimatedHours,
  } = req.body;
  if (!title || !subjectId || !deadline || !maximumMarks)
    return fail(res, 400, 'Title, subject, deadline, and maximum marks are required.');
  const dueAt = new Date(deadline).getTime();
  if (Number.isNaN(dueAt)) return fail(res, 400, 'Please enter a valid deadline.');
  if (dueAt < Date.now() - 5 * 60 * 1000) return fail(res, 400, 'The deadline has already passed. Choose today or a later date and time.');
  const subject = subjectFor(subjectId);
  if (!subject || !subject.active || subject.facultyId !== req.user.id)
    return fail(res, 403, 'You can only create assignments for your assigned subjects.');
  const questionPaper = attachedPaper(req.body.questionPaper, req.user.id);
  if (questionPaper === undefined) return fail(res, 400, 'The question paper PDF could not be found. Please upload it again.');
  const answerKey = attachedFile(req.body.answerKey, req.user.id, 'Answer key');
  if (answerKey === undefined) return fail(res, 400, 'The answer key file could not be found. Please upload it again.');
  const questionError = questionPaper && !(Array.isArray(questions) && questions.length) ? null : validateQuestions(questions, maximumMarks);
  if (questionError) return fail(res, 400, questionError);
  // The audience always comes from the subject's own class: its batch and department, never students of other years.
  const audience = audienceFor(subject, studentIds);
  if (audience.error) return fail(res, 400, audience.error);
  const students = audience.students;
  const assignment = {
    id: id('assignment'),
    title,
    subjectId,
    description: description || '',
    instructions: instructions || '',
    deadline,
    maximumMarks: Number(maximumMarks),
    facultyId: req.user.id,
    targetClass: Array.isArray(studentIds) && studentIds.length && students.length < (subject.studentIds || []).length ? 'individual' : 'all',
    studentIds: students,
    questions: Array.isArray(questions) ? questions.map(normalizeQuestion) : [],
    ...(questionPaper ? { questionPaper } : {}),
    ...(answerKey ? { answerKey } : {}),
    allowedFileTypes: allowedFileTypes || ['pdf', 'docx', 'zip'],
    maxFileSize: Number(maxFileSize || 10),
    attemptsAllowed: Number(attemptsAllowed || 1),
    estimatedHours: Math.min(100, Math.max(0, Number(estimatedHours) || 0)),
    resources: [],
    active: true,
    createdAt: now(),
    updatedAt: now(),
  };
  db.assignments.push(assignment);
  notify(students, { title: 'New assignment posted', message: questionPaper ? `${title} has been assigned to you. Download the question paper (PDF) and upload your answers.` : `${title} has been assigned to you.`, type: 'assignment', link: `/student/assignments/${assignment.id}`, ref: { type: 'assignment', id: assignment.id } });
  save();
  res.status(201).json({ assignment: assignmentView(assignment) });
});
app.put('/api/faculty/assignments/:id', auth, allow('faculty'), (req, res) => {
  const assignment = db.assignments.find((item) => item.id === req.params.id && item.facultyId === req.user.id);
  if (!assignment) return fail(res, 404, 'Assignment not found.');
  const subject = subjectFor(req.body.subjectId || assignment.subjectId);
  if (!subject || subject.facultyId !== req.user.id) return fail(res, 403, 'You can only use your assigned subjects.');
  const maximumMarks = Number(req.body.maximumMarks || assignment.maximumMarks);
  if (req.body.questions) {
    const questionError = validateQuestions(req.body.questions, maximumMarks);
    if (questionError) return fail(res, 400, questionError);
    assignment.questions = req.body.questions.map(normalizeQuestion);
  }
  if (req.body.questionPaper !== undefined) {
    const paper = attachedPaper(req.body.questionPaper, req.user.id);
    if (paper === undefined) return fail(res, 400, 'The question paper PDF could not be found. Please upload it again.');
    if (paper) assignment.questionPaper = paper; else if (assignment.questions?.length) delete assignment.questionPaper;
  }
  if (req.body.answerKey !== undefined) {
    const key = attachedFile(req.body.answerKey, req.user.id, 'Answer key');
    if (key === undefined) return fail(res, 400, 'The answer key file could not be found. Please upload it again.');
    if (key) assignment.answerKey = key; else delete assignment.answerKey;
  }
  const audienceUpdate = Array.isArray(req.body.studentIds) ? audienceFor(subject, req.body.studentIds) : { students: assignment.studentIds };
  if (audienceUpdate.error) return fail(res, 400, audienceUpdate.error);
  Object.assign(assignment, {
    title: req.body.title || assignment.title,
    subjectId: subject.id,
    description: req.body.description ?? assignment.description,
    instructions: req.body.instructions ?? assignment.instructions,
    deadline: req.body.deadline || assignment.deadline,
    maximumMarks,
    allowedFileTypes: req.body.allowedFileTypes || assignment.allowedFileTypes,
    maxFileSize: Number(req.body.maxFileSize || assignment.maxFileSize),
    attemptsAllowed: Number(req.body.attemptsAllowed || assignment.attemptsAllowed),
    studentIds: audienceUpdate.students,
    estimatedHours: req.body.estimatedHours === undefined ? assignment.estimatedHours : Math.min(100, Math.max(0, Number(req.body.estimatedHours) || 0)),
    updatedAt: now(),
  });
  if (assignment.active !== false) notify(assignment.studentIds, { title: 'Assignment updated', message: `${assignment.title} was updated by your faculty. Please check the details and deadline.`, type: 'assignment', link: `/student/assignments/${assignment.id}`, ref: { type: 'assignment', id: assignment.id } });
  save();
  res.json({ assignment: assignmentView(assignment) });
});
app.delete('/api/faculty/assignments/:id', auth, allow('faculty'), (req, res) => {
  const assignment = db.assignments.find((item) => item.id === req.params.id && item.facultyId === req.user.id);
  if (!assignment) return fail(res, 404, 'Assignment not found.');
  assignment.active = false;
  assignment.updatedAt = now();
  notify(assignment.studentIds, { title: 'Assignment withdrawn', message: `${assignment.title} has been withdrawn by your faculty.`, type: 'assignment', link: '/student/assignments' });
  save();
  res.json({ message: 'Assignment deactivated.' });
});
app.get('/api/faculty/subjects', auth, allow('faculty'), (req, res) =>
  res.json({
    subjects: db.subjects
      .filter((item) => item.facultyId === req.user.id && item.active)
      .map((item) => ({ ...item, academicYear: item.academicYear || 'TY', departmentName: db.departments.find((department) => department.id === item.departmentId)?.name || '' }))
      .sort((a, b) => ['FY', 'SY', 'TY'].indexOf(a.academicYear) - ['FY', 'SY', 'TY'].indexOf(b.academicYear) || a.name.localeCompare(b.name)),
  }),
);
// A PDF of questions that faculty attach to an assignment instead of typing or importing questions.
app.post('/api/faculty/question-paper', auth, allow('faculty'), upload.single('file'), (req, res) => {
  if (!req.file || path.extname(req.file.originalname).slice(1).toLowerCase() !== 'pdf') {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    return fail(res, 400, 'Please choose a PDF file.');
  }
  if (!checkUploadedFile(req.file)) return fail(res, 400, 'That file does not look like a real PDF.');
  return res.status(201).json({ questionPaper: { file: req.file.filename, name: req.file.originalname, size: req.file.size } });
});
app.get('/api/assignments/:id/question-paper', auth, (req, res) => {
  const assignment = db.assignments.find((item) => item.id === req.params.id);
  const paper = assignment?.questionPaper;
  const allowed = assignment && (req.user.role === 'admin' || (req.user.role === 'faculty' && assignment.facultyId === req.user.id) || (req.user.role === 'student' && assignment.active !== false && assignment.studentIds.includes(req.user.id)));
  if (!allowed || !paper) return fail(res, 404, 'No question paper found for this assignment.');
  const filePath = path.join(uploadDir, path.basename(paper.file));
  if (!fs.existsSync(filePath)) return fail(res, 404, 'The question paper file is missing. Ask your faculty to upload it again.');
  return res.download(filePath, paper.name);
});
const attachedFile = (value, facultyId, defaultName) => {
  if (!value) return null;
  const file = path.basename(String(value.file || ''));
  const mine = !db.assignments.some((item) => (item.questionPaper?.file === file || item.answerKey?.file === file) && item.facultyId !== facultyId);
  if (!file || !mine || !fs.existsSync(path.join(uploadDir, file))) return undefined;
  return { file, name: String(value.name || defaultName).slice(0, 120), size: Number(value.size) || fs.statSync(path.join(uploadDir, file)).size };
};
const attachedPaper = (value, facultyId) => attachedFile(value, facultyId, 'Question paper.pdf');

// A private answer key file (PDF, Word or Excel) that only the faculty who owns the assignment and admins can open.
app.post('/api/faculty/answer-key', auth, allow('faculty'), upload.single('file'), (req, res) => {
  const extension = req.file ? path.extname(req.file.originalname).slice(1).toLowerCase() : '';
  if (!req.file || !['pdf', 'docx', 'doc', 'xlsx', 'xls'].includes(extension)) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    return fail(res, 400, 'Please choose a PDF, Word or Excel answer key.');
  }
  if (!checkUploadedFile(req.file)) return fail(res, 400, 'That file does not look like a real PDF, Word or Excel document.');
  return res.status(201).json({ answerKey: { file: req.file.filename, name: req.file.originalname, size: req.file.size } });
});
app.get('/api/assignments/:id/answer-key', auth, (req, res) => {
  const assignment = db.assignments.find((item) => item.id === req.params.id);
  const key = assignment?.answerKey;
  const allowed = assignment && (req.user.role === 'admin' || (req.user.role === 'faculty' && assignment.facultyId === req.user.id));
  if (!allowed || !key) return fail(res, 404, 'No answer key found for this assignment.');
  const filePath = path.join(uploadDir, path.basename(key.file));
  if (!fs.existsSync(filePath)) return fail(res, 404, 'The answer key file is missing. Upload it again.');
  return res.download(filePath, key.name);
});

// Reads an answer key file and returns the answers it finds as { "1": "B", ... } so the form can fill in the correct options.
app.post('/api/question-banks/answer-key', auth, allow('faculty'), upload.single('file'), async (req, res) => {
  const extension = req.file ? path.extname(req.file.originalname).slice(1).toLowerCase() : '';
  const cleanup = () => { if (req.file) fs.rmSync(req.file.path, { force: true }); };
  if (!req.file || !['pdf', 'docx', 'xlsx', 'xls'].includes(extension)) { cleanup(); return fail(res, 400, 'Please upload a PDF, DOCX or Excel answer key.'); }
  if (!checkUploadedFile(req.file)) return fail(res, 400, 'That file does not look like a real PDF, Word or Excel document.');
  try {
    const buffer = fs.readFileSync(req.file.path);
    let answers;
    let text = '';
    if (extension === 'xlsx' || extension === 'xls') answers = parseExcelAnswerKey(buffer);
    else {
      if (extension === 'pdf') {
        const parser = new PDFParse({ data: buffer });
        const result = await parser.getText();
        await parser.destroy();
        text = result.text;
      } else text = (await mammoth.extractRawText({ buffer })).value;
      // A file with the questions and the key together: read only the key part.
      answers = parseAnswerKey(splitKeySection(text).key || text);
    }
    cleanup();
    const count = Object.keys(answers).length;
    if (!count) {
      if (extension === 'pdf' && !text.replace(/--\s*\d+\s+of\s+\d+\s*--/g, '').trim()) return fail(res, 400, 'This PDF has no readable text (it may be a scanned image). Upload a PDF saved from Word or Docs, a DOCX, or an Excel file.');
      return fail(res, 400, `No answers were found in this file. Write the key as "1. B", "2. C" and so on. The file starts with: "${text.replace(/\s+/g, ' ').trim().slice(0, 80)}"`);
    }
    return res.json({ answers, count });
  } catch (error) {
    cleanup();
    console.error('Answer-key import error:', error.message);
    return fail(res, 400, 'The answer key could not be read. Please check that it is a valid file.');
  }
});
app.post('/api/question-banks/import', auth, allow('faculty'), upload.single('file'), async (req, res) => {
  if (!req.file) return fail(res, 400, 'Please upload a PDF, DOCX, or Excel question bank.');
  const extension = path.extname(req.file.originalname).slice(1).toLowerCase();
  if (!['pdf', 'docx', 'xlsx', 'xls'].includes(extension)) {
    fs.unlinkSync(req.file.path);
    return fail(res, 400, 'Only PDF, DOCX, XLSX, and XLS question banks are supported.');
  }
  if (!req.file.size) {
    fs.unlinkSync(req.file.path);
    return fail(res, 400, 'The question bank file is empty.');
  }
  try {
    const buffer = fs.readFileSync(req.file.path);
    let result;
    if (extension === 'xlsx' || extension === 'xls') {
      const questions = parseExcelQuestionBank(buffer);
      fs.unlinkSync(req.file.path);
      if (!questions.length) return fail(res, 400, 'No readable questions were found in the spreadsheet.');
      return res.json({ questions });
    }
    if (extension === 'pdf') {
      const parser = new PDFParse({ data: buffer });
      result = await parser.getText();
      await parser.destroy();
    } else {
      result = await mammoth.extractRawText({ buffer });
    }
    const questions = parseQuestionBank(result.text ?? result.value ?? '');
    fs.unlinkSync(req.file.path);
    if (!questions.length) return fail(res, 400, 'No readable questions were found in the document.');
    res.json({ questions });
  } catch (error) {
    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    console.error('Question-bank import error:', error.message);
    return fail(res, 400, 'The question bank could not be read. Please check that it is a valid PDF or DOCX file.');
  }
});
app.get('/api/faculty/students', auth, allow('faculty'), (req, res) => {
  const subjectIds = db.subjects.filter((item) => item.facultyId === req.user.id).map((item) => item.id);
  const studentIds = [
    ...new Set([
      ...db.subjects.filter((item) => subjectIds.includes(item.id)).flatMap((item) => item.studentIds || []),
      ...db.assignments
        .filter((item) => item.facultyId === req.user.id && subjectIds.includes(item.subjectId))
        .flatMap((item) => item.studentIds),
    ]),
  ];
  res.json({ students: studentIds.map((studentId) => publicUser(findUser(studentId))).filter(Boolean) });
});
app.get('/api/faculty/reports', auth, allow('faculty'), (req, res) => {
  const assignments = db.assignments.filter((item) => item.facultyId === req.user.id);
  const submissions = db.submissions.filter((item) => assignments.some((assignment) => assignment.id === item.assignmentId));
  const graded = submissions.filter((item) => item.status === 'graded');
  res.json({
    report: {
      submissionRate: assignments.length
        ? Math.round((submissions.length / (assignments.reduce((sum, item) => sum + item.studentIds.length, 0) || 1)) * 100)
        : 0,
      pending: submissions.filter((item) => item.status === 'submitted').length,
      averageMarks: graded.length
        ? Math.round(graded.reduce((sum, item) => sum + (item.marks / item.maximumMarks) * 100, 0) / graded.length)
        : 0,
      completion: assignments.map((item) => ({
        title: item.title,
        submitted: submissions.filter((submission) => submission.assignmentId === item.id).length,
        total: item.studentIds.length,
      })),
    },
  });
});
app.get('/api/faculty/submissions', auth, allow('faculty'), (req, res) => {
  const owned = db.assignments.filter((item) => item.facultyId === req.user.id).map((item) => item.id);
  res.json({
    submissions: db.submissions
      .filter((item) => owned.includes(item.assignmentId))
      .map((item) => {
        const submission = ensureSubmissionFile(item);
        return {
          ...submission,
          assignment: db.assignments.find((a) => a.id === submission.assignmentId),
          student: publicUser(findUser(submission.studentId)),
        };
      }),
  });
});
app.get('/api/faculty/submissions/:id', auth, allow('faculty'), (req, res) => {
  const submission = db.submissions.find((item) => item.id === req.params.id);
  const assignment = submission && db.assignments.find((item) => item.id === submission.assignmentId && item.facultyId === req.user.id);
  return submission && assignment
    ? res.json({ submission: { ...submission, assignment, student: publicUser(findUser(submission.studentId)) } })
    : fail(res, 404, 'Submission not found.');
});
app.get('/api/files/:filename', auth, (req, res) => {
  const submission = db.submissions.find((item) => item.file?.path === req.params.filename);
  if (
    !submission ||
    (req.user.role === 'student' && submission.studentId !== req.user.id) ||
    (req.user.role === 'faculty' && db.assignments.find((item) => item.id === submission.assignmentId)?.facultyId !== req.user.id)
  )
    return fail(res, 403, 'You cannot access this file.');
  if (req.user.role === 'student' && marksHidden(submission)) return fail(res, 403, 'Quiz reports are only visible to faculty.');
  res.download(path.join(uploadDir, req.params.filename), submission.file.name);
});
app.post('/api/faculty/submissions/:id/evaluate', auth, allow('faculty'), (req, res) => {
  const submission = db.submissions.find((item) => item.id === req.params.id);
  const assignment = submission && db.assignments.find((item) => item.id === submission.assignmentId && item.facultyId === req.user.id);
  if (!submission || !assignment) return fail(res, 404, 'Submission not found.');
  const marks = Number(req.body.marks);
  if (!Number.isFinite(marks) || marks < 0 || marks > assignment.maximumMarks)
    return fail(res, 400, 'Marks must be within the assignment maximum.');
  Object.assign(submission, {
    marks,
    feedback: String(req.body.feedback || ''),
    status: 'graded',
    evaluatedBy: req.user.id,
    evaluatedAt: now(),
    maximumMarks: assignment.maximumMarks,
  });
  db.notifications.push({
    id: id('notification'),
    recipientId: submission.studentId,
    title: 'Assignment graded',
    message: `${assignment.title} has been graded.`,
    type: 'grade',
    read: false,
    createdAt: now(),
    link: '/student/grades',
  });
  save();
  res.json({ submission });
});
app.post('/api/faculty/submissions/:id/resubmission', auth, allow('faculty'), (req, res) => {
  const submission = db.submissions.find((item) => item.id === req.params.id);
  const assignment = submission && db.assignments.find((item) => item.id === submission.assignmentId && item.facultyId === req.user.id);
  if (!submission || !assignment) return fail(res, 404, 'Submission not found.');
  submission.status = 'resubmission_required';
  db.notifications.push({
    id: id('notification'),
    recipientId: submission.studentId,
    title: 'Resubmission requested',
    message: `Please resubmit ${assignment.title}.`,
    type: 'resubmission',
    read: false,
    createdAt: now(),
    link: `/student/assignments/${assignment.id}`,
  });
  save();
  res.json({ submission });
});

export const facultyRoutes = app;

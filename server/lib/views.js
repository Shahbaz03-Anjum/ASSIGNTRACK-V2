import multer from 'multer';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';
import { uploadDir } from './config.js';
import { findUser, publicUser } from './http.js';
import { db, id, now, save } from './store.js';
import { seenReport } from './notify.js';
import { forStudent } from './visibility.js';

export const ensureSubmissionFile = (submission) => {
  const assignment = db.assignments.find((item) => item.id === submission.assignmentId);
  const questions = assignment?.questions || [];
  const isMcq = Boolean(
    submission.answers &&
    questions.length &&
    questions.every((question) => question.type === 'MCQ' || question.type === 'Multiple Choice' || question.options?.length === 4),
  );
  if (submission.file && !isMcq && !submission.file.path?.endsWith('.json')) return submission;
  const student = findUser(submission.studentId);
  const faculty = findUser(assignment?.facultyId);
  const subject = subjectFor(assignment?.subjectId);
  const filename = isMcq ? `${submission.id}-mcq.txt` : `${submission.id}.txt`;
  const filePath = path.join(uploadDir, filename);
  const report = isMcq
    ? [
        `Assignment: ${assignment?.title || 'Quiz'}`,
        `Subject: ${subject?.name || '-'}`,
        `Faculty: ${faculty?.name || '-'}`,
        `Student: ${student?.name || 'Student'}`,
        `Student email: ${student?.email || '-'}`,
        `Submitted: ${submission.submittedAt || '-'}`,
        `Attempt: ${submission.attemptNumber || '-'}`,
        `Status: ${submission.status || '-'}`,
        `Marks: ${submission.marks ?? '-'} / ${submission.maximumMarks ?? assignment?.maximumMarks ?? '-'}`,
        `Comment: ${submission.comment || '-'}`,
        '',
        'Questions and Answers:',
        ...questions.map((question, index) => {
          const selected = String(submission.answers?.[question.id] || '-').toUpperCase();
          const selectedText = selected.length === 1 ? question.options?.[selected.charCodeAt(0) - 65] || '-' : '-';
          const correct = String(question.correctAnswer || '-').toUpperCase();
          const correctText = correct.length === 1 ? question.options?.[correct.charCodeAt(0) - 65] || '-' : '-';
          return [
            `${index + 1}. ${question.questionText}`,
            ...(question.options || []).map((option, optionIndex) => `   ${String.fromCharCode(65 + optionIndex)}. ${option}`),
            `Student answer: ${selected}. ${selectedText}`,
            `Correct answer: ${correct}. ${correctText}`,
            '',
          ].join('\n');
        }),
        `Feedback: ${submission.feedback || '-'}`,
      ].join('\n')
    : [
        `Assignment: ${assignment?.title || 'Quiz'}`,
        `Student: ${student?.name || 'Student'}`,
        `Submitted: ${submission.submittedAt}`,
        `Marks: ${submission.marks ?? '-'} / ${submission.maximumMarks ?? '-'}`,
        '',
        'Answers:',
        ...Object.entries(submission.answers || {}).map(([questionId, answer]) => `${questionId}: ${answer}`),
      ].join('\n');
  fs.writeFileSync(filePath, report);
  submission.file = {
    name: `${assignment?.title || 'quiz'}-submission.txt`,
    path: filename,
    size: fs.statSync(filePath).size,
    type: 'text/plain',
  };
  save();
  return submission;
};

function ensureDemoData() {
  const faculty = db.users.find((user) => user.id === 'u_faculty');
  const student = db.users.find((user) => user.id === 'u_student');
  if (!faculty || !student) return;
  const admin = db.users.find((user) => user.id === 'u_admin');
  if (admin) admin.name = 'Admin User';
  faculty.name = 'Prof. Rahul Sharma';
  const databaseAssignment = db.assignments.find((assignment) => assignment.id === 'a_db');
  if (databaseAssignment) {
    databaseAssignment.title = 'MongoDB Database Design';
    databaseAssignment.description = 'Design a MongoDB data model and document the collections, relationships, and indexing decisions.';
  }
  const subjects = [
    ['sub_cloud', 'Cloud Computing', 'CLOUD603'],
    ['sub_se', 'Software Engineering', 'SE604'],
  ];
  subjects.forEach(([idValue, name, code]) => {
    if (!db.subjects.some((subject) => subject.id === idValue)) {
      db.subjects.push({
        id: idValue,
        name,
        code,
        facultyId: faculty.id,
        studentIds: [student.id, 'u_student2'],
        active: true,
        createdAt: now(),
      });
    }
  });
  db.subjects = db.subjects.filter((subject) => !subject.id.endsWith('_se607'));
  db.users
    .filter((user) => user.role === 'faculty' && !db.subjects.some((subject) => subject.facultyId === user.id))
    .forEach((unassignedFaculty) => {
      [
        ['Operating Systems', 'OS605'],
        ['Computer Networks', 'CN606'],
        ['Information Security', 'IS607'],
      ].forEach(([name, code]) => {
        if (!db.subjects.some((subject) => subject.name === name)) {
          db.subjects.push({
            id: `sub_${unassignedFaculty.id}_${code.toLowerCase()}`,
            name,
            code,
            facultyId: unassignedFaculty.id,
            studentIds: [student.id, 'u_student2'],
            active: true,
            createdAt: now(),
          });
        }
      });
    });
  const demoAssignments = [
    ['a_cloud', 'Cloud Architecture Report', 'sub_cloud', '2026-09-24T23:59:00.000Z', 20],
    ['a_se', 'Software Testing Assignment', 'sub_se', '2026-09-27T23:59:00.000Z', 20],
  ];
  demoAssignments.forEach(([idValue, title, subjectId, deadline, maximumMarks]) => {
    if (!db.assignments.some((assignment) => assignment.id === idValue)) {
      db.assignments.push({
        id: idValue,
        title,
        description: `Complete the ${title.toLowerCase()} and submit your work for review.`,
        instructions: 'Submit a readable PDF or ZIP file before the deadline.',
        subjectId,
        facultyId: faculty.id,
        studentIds: [student.id, 'u_student2'],
        deadline,
        maximumMarks,
        allowedFileTypes: ['pdf', 'zip'],
        maxFileSize: 10,
        attemptsAllowed: 2,
        resources: [],
        active: true,
        createdAt: now(),
        updatedAt: now(),
      });
    }
  });
  const seedSubmission = (submissionId, assignmentId, status, marks, feedback, filename) => {
    if (!db.submissions.some((submission) => submission.id === submissionId)) {
      const filePath = path.join(uploadDir, filename);
      if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, `AssignTrack demo file for ${assignmentId}`);
      db.submissions.push({
        id: submissionId,
        assignmentId,
        studentId: student.id,
        file: { name: filename, path: filename, size: fs.statSync(filePath).size, type: 'application/pdf' },
        comment: 'Development demo submission',
        submittedAt: now(),
        attemptNumber: 1,
        status,
        maximumMarks: db.assignments.find((item) => item.id === assignmentId).maximumMarks,
        ...(status === 'graded' ? { marks, feedback, evaluatedBy: faculty.id, evaluatedAt: now() } : {}),
      });
    }
  };
  seedSubmission('demo_submission_db', 'a_db', 'submitted', null, '', 'demo-database-design.pdf');
  seedSubmission(
    'demo_submission_cloud',
    'a_cloud',
    'graded',
    17,
    'Strong architecture choices. Add more detail to the cost analysis.',
    'demo-cloud-report.pdf',
  );
  const notification = (idValue, title, message, type, link) => {
    if (!db.notifications.some((item) => item.id === idValue))
      db.notifications.push({ id: idValue, recipientId: student.id, title, message, type, read: false, createdAt: now(), link });
  };
  notification(
    'demo_notification_cloud',
    'Assignment graded',
    'Cloud Architecture Report has been graded: 17/20.',
    'grade',
    '/student/grades',
  );
  notification(
    'demo_notification_db',
    'Submission received',
    'Your MongoDB Database Design submission is being reviewed.',
    'submission',
    '/student/submissions',
  );
  save();
}

ensureDemoData();
db.submissions.filter((submission) => !submission.file && submission.answers).forEach(ensureSubmissionFile);
export const subjectFor = (subjectId) => db.subjects.find((subject) => subject.id === subjectId);
const assignmentStatus = (assignment, submission) => {
  if (!submission) return { status: 'not_started', isLate: false };
  if (submission.status === 'resubmission_required') return { status: 'returned', isLate: false };
  if (submission.status === 'graded')
    return { status: 'evaluated', isLate: new Date(submission.submittedAt) > new Date(assignment.deadline) };
  return { status: 'under_review', isLate: new Date(submission.submittedAt) > new Date(assignment.deadline) };
};
export const assignmentView = (assignment, studentId) => {
  const latest = db.submissions
    .filter((item) => item.assignmentId === assignment.id && (!studentId || item.studentId === studentId))
    .sort((a, b) => b.attemptNumber - a.attemptNumber)[0] || null;
  const submission = studentId && latest ? forStudent(latest) : latest;
  const seen = studentId ? null : seenReport('assignment', assignment.id);
  return {
    ...assignment,
    seenBy: undefined,
    answerKey: studentId || !assignment.answerKey ? undefined : { name: assignment.answerKey.name, size: assignment.answerKey.size },
    questionPaper: assignment.questionPaper ? { name: assignment.questionPaper.name, size: assignment.questionPaper.size } : null,
    subject: subjectFor(assignment.subjectId),
    faculty: publicUser(findUser(assignment.facultyId) || {}),
    questions: (assignment.questions || []).map((question) => {
      const safeQuestion = { ...question };
      if (safeQuestion.type === 'Multiple Choice') safeQuestion.type = 'MCQ';
      if (Array.isArray(safeQuestion.options) && safeQuestion.options.length === 4) safeQuestion.type = 'MCQ';
      // Students see the marks of written questions, but never the marks of multiple-choice questions.
      if (studentId && safeQuestion.marks && safeQuestion.type !== 'MCQ') safeQuestion.questionText = `${safeQuestion.questionText} (Marks: ${safeQuestion.marks})`;
      delete safeQuestion.category;
      delete safeQuestion.tags;
      if (studentId) delete safeQuestion.correctAnswer;
      return safeQuestion;
    }),
    submission,
    ...(seen ? { seen: { seen: seen.seen, total: seen.total } } : {}),
    ...(studentId ? assignmentStatus(assignment, submission) : {}),
    ...(studentId ? { isNew: !submission && Date.now() - new Date(assignment.createdAt).getTime() < 3 * 86400000 } : {}),
  };
};
const questionTypes = new Set(['MCQ', 'Short Answer', 'Long Answer']);
const importedQuestionType = (value) => {
  const type = String(value || '')
    .trim()
    .toLowerCase();
  if (/multiple|mcq|choice/.test(type)) return 'MCQ';
  if (/long/.test(type)) return 'Long Answer';
  if (/short/.test(type)) return 'Short Answer';
  return null;
};
export const normalizeQuestion = (question, index = 0) => {
  const type = importedQuestionType(question.type) || question.type;
  const options = Array.isArray(question.options) ? question.options.map((option) => String(option || '').trim()) : ['', '', '', ''];
  const normalized = {
    id: question.id || id(`question_${index}`),
    questionText: String(question.questionText || '').trim(),
    type: questionTypes.has(type) ? type : 'Short Answer',
    marks: Number(question.marks || 1),
    options: type === 'MCQ' ? options.slice(0, 4) : [],
    correctAnswer: type === 'MCQ' ? String(question.correctAnswer || '').trim() : '',
    source: question.source === 'question-bank' ? 'question-bank' : 'manual',
  };
  return normalized;
};
export const validateQuestions = (questions, maximumMarks) => {
  if (!Array.isArray(questions) || !questions.length) return 'At least one question is required.';
  const normalized = questions.map(normalizeQuestion);
  for (const question of normalized) {
    if (!question.questionText) return 'Question text cannot be empty.';
    if (!Number.isFinite(question.marks) || question.marks <= 0 || question.marks * 2 !== Math.round(question.marks * 2))
      return 'Question marks must be positive values in 0.5 increments.';
    if (
      question.type === 'MCQ' &&
      (question.options.length !== 4 ||
        question.options.some((option) => !option) ||
        !['A', 'B', 'C', 'D'].includes(question.correctAnswer))
    )
      return 'MCQ questions require four options and a correct answer.';
  }
  if (normalized.reduce((sum, question) => sum + question.marks, 0) > Number(maximumMarks))
    return 'Total question marks cannot exceed maximum marks.';
  return null;
};
export const parseQuestionBank = (fullText) => {
  // A file can hold the questions followed by an "Answer Key" section; split it so key lines are not read as questions.
  const { body, key } = splitKeySection(fullText);
  const text = body;
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const questions = [];
  let current = null;
  const parseType = importedQuestionType;
  const push = () => {
    if (current?.questionText) {
      // "Answer: Paris" written as option text instead of a letter.
      if (current.type === 'MCQ' && !current.correctAnswer && current.rawAnswer) {
        const wanted = current.rawAnswer.toLowerCase();
        const found = (current.options || []).findIndex((option) => option.toLowerCase() === wanted);
        if (found >= 0) current.correctAnswer = String.fromCharCode(65 + found);
      }
      questions.push(current);
    }
    current = null;
  };
  lines.forEach((line) => {
    const match = line.match(/^(?:Q(?:uestion)?\s*)?(\d+)[-.):]\s*(.+)$/i);
    if (match) {
      push();
      const markMatch = match[2].match(/\s*[[(]\s*(\d+)\s*marks?\s*[\])]\s*$/i);
      const questionText = (markMatch ? match[2].slice(0, markMatch.index) : match[2]).trim();
      const typeMatch = questionText.match(/\s*[[(]\s*(multiple choice|mcq|short answer|long answer)\s*[\])]\s*$/i);
      current = {
        number: Number(match[1]),
        questionText: (typeMatch ? questionText.slice(0, typeMatch.index) : questionText).trim(),
        type: typeMatch ? parseType(typeMatch[1]) : 'Short Answer',
        marks: markMatch ? Number(markMatch[1]) : 1,
        options: [],
        correctAnswer: '',
        source: 'question-bank',
      };
      return;
    }
    const typeLine = line.match(/^(?:question\s*)?type\s*[:-]\s*(multiple choice|mcq|short answer|long answer)\s*$/i);
    if (typeLine && current) {
      current.type = parseType(typeLine[1]);
      return;
    }
    const option = line.match(/^\(?([A-D])[.)]\s*(.+)$/i);
    if (option && current) {
      current.type = 'MCQ';
      current.options = [...(current.options || []), option[2].trim()];
      return;
    }
    const answerLine = line.match(/^(?:correct\s+)?(?:ans(?:wer)?|correct\s+(?:option|choice))\s*(?:is\s*)?[:.\-\u2013]?\s*(.+)$/i);
    if (answerLine && current) {
      const value = answerLine[1].replace(/^option\s+/i, '').trim();
      const letter = value.match(/^\(?([A-D])(?:[).,;:\s]|$)/i);
      if (letter) current.correctAnswer = letter[1].toUpperCase();
      else current.rawAnswer = value;
      return;
    }
    if (current && !current.options?.length) current.questionText += ` ${line}`;
  });
  push();
  // Answers listed in a separate key section are matched to the questions by number (or by order when numbers are missing).
  if (key) {
    const answers = parseAnswerKey(key);
    questions.forEach((question, index) => {
      if (question.type !== 'MCQ' || question.correctAnswer) return;
      const letter = answers[question.number] || (questions.every((item) => !item.number) ? answers[index + 1] : undefined);
      if (letter) question.correctAnswer = letter;
    });
  }
  return questions.map((question, index) => normalizeQuestion({ ...question, id: id(`imported_${index}`) }, index));
};
export const parseExcelQuestionBank = (buffer) => {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  return rows
    .map((row, index) => {
      const values = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ''), value]));
      const options = ['a', 'b', 'c', 'd'].map((letter) => String(values[`option${letter}`] || values[letter] || '').trim());
      const rawType = values.type || values.questiontype || values.answertype || values.responsetype || values.format || values.kind || '';
      const type = options.some(Boolean) ? 'MCQ' : importedQuestionType(rawType) || 'Short Answer';
      let correctAnswer = String(values.correctanswer || values.answer || '')
        .trim()
        .toUpperCase()
        .replace(/^OPTION\s+/, '');
      if (!['A', 'B', 'C', 'D'].includes(correctAnswer)) correctAnswer = '';
      return normalizeQuestion(
        {
          id: id(`imported_${index}`),
          questionText: values.questiontext || values.question || values.text || String(Object.values(row)[0] || ''),
          type,
          options,
          correctAnswer,
          marks: Number(values.marks || values.mark || 1),
          source: 'question-bank',
        },
        index,
      );
    })
    .filter((question) => question.questionText);
};

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (_req, file, callback) => callback(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`),
});
export const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowed = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'zip', 'xlsx', 'xls'];
    const extension = path.extname(file.originalname).slice(1).toLowerCase();
    callback(null, allowed.includes(extension));
  },
});


// Splits text that holds questions followed by an answer key (a heading such as "Answer Key" or "Answers") into the question part and the key part.
// A file that is only a key, with the heading as its title, comes back with an empty body.
const KEY_HEADING = /^(?:[#*\s]*)(?:.{0,45}?\s)?(?:answer\s*keys?|answers|answer\s*sheet|solutions?|correct\s+answers|model\s+answers)\s*(?:\([^)]*\))?\s*[:.\-\u2013\u2014*]*\s*$/i;
export const splitKeySection = (text) => {
  const lines = String(text || '').split(/\r?\n/);
  let at = -1;
  lines.forEach((line, index) => { if (KEY_HEADING.test(line.trim())) at = index; });
  if (at < 0) return { body: String(text || ''), key: '' };
  const key = lines.slice(at + 1).join('\n');
  // A heading with no answers after it is just a title or a stray word, not a key section.
  if (!/\d\s*[.):\-\u2013\u2014=|\t ]\s*\(?[A-Da-d]\b/.test(key)) return { body: String(text || ''), key: '' };
  return { body: lines.slice(0, at).join('\n'), key };
};

// Reads an answer key written in the usual ways and returns { 1: 'B', 2: 'C', ... }:
// "1. B", "Q2: c", "3) (D)", "1-A 2-B 3-C", "4. B) Hyper Text...", "Q5. Answer: C", "6 - Option A", a table "Q.No | Answer", or numbers on one line with the letters on the next.
// A bare letter only counts when it is followed by punctuation, the end of the line or the next number, so a question like "1. A dog is..." is ignored.
const ENTRY_HEAD = String.raw`(?:^|[\s,;|(\[])(?:q(?:uestion)?\.?\s*)?(\d{1,3})\s*(?:[.):\-\u2013\u2014=|]\s*|\s+)`;
const CUE = String.raw`(?:(?:the\s+)?(?:correct\s+)?(?:ans(?:wer)?|option|choice)\s*(?:is\s*)?[:.\-\u2013\u2014=]*\s*)`;
const strictEntry = new RegExp(`${ENTRY_HEAD}${CUE}?[(\\[]?\\s*([A-Da-d])(?=\\s*(?:[)\\].:,;|\\-\\u2013\\u2014]|$)|\\s+[(\\[]?(?:q(?:uestion)?\\.?\\s*)?\\d)`, 'gim');
const cuedEntry = new RegExp(`${ENTRY_HEAD}${CUE}[(\\[]?\\s*([A-Da-d])(?![A-Za-z0-9])`, 'gim');
export const parseAnswerKey = (text) => {
  const source = String(text || '').replace(/--\s*\d+\s+of\s+\d+\s*--/gi, '\n').replace(/\u00a0/g, ' ');
  const answers = {};
  for (const pattern of [strictEntry, cuedEntry]) {
    for (const match of source.matchAll(pattern)) {
      const number = Number(match[1]);
      if (number >= 1 && !answers[number]) answers[number] = match[2].toUpperCase();
    }
  }
  if (Object.keys(answers).length) return answers;
  // Table read column by column: a line of numbers followed by a line of letters.
  const rows = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let index = 0; index + 1 < rows.length; index += 1) {
    const numbers = rows[index].split(/[\s,|]+/).filter(Boolean);
    const letters = rows[index + 1].split(/[\s,|]+/).filter(Boolean);
    if (numbers.length >= 2 && numbers.length === letters.length && numbers.every((value) => /^\d{1,3}$/.test(value)) && letters.every((value) => /^[A-Da-d]$/.test(value)))
      numbers.forEach((value, position) => { if (!answers[Number(value)]) answers[Number(value)] = letters[position].toUpperCase(); });
  }
  return answers;
};

export const parseExcelAnswerKey = (buffer) => {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return {};
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  const norm = (key) => String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
  const keys = rows[0] ? Object.keys(rows[0]) : [];
  const answerKey = keys.find((key) => /^(correct)?(answer|ans|key|option)$/.test(norm(key)));
  const numberKey = keys.find((key) => /^(q|que|question|sr|sl|s)?(no|num|number)$/.test(norm(key)) || norm(key) === 'q');
  if (answerKey) {
    const answers = {};
    rows.forEach((row, index) => {
      const letter = String(row[answerKey]).trim().toUpperCase().replace(/^OPTION\s+/, '');
      const number = numberKey ? Number(row[numberKey]) : index + 1;
      if (['A', 'B', 'C', 'D'].includes(letter) && number >= 1 && !answers[number]) answers[number] = letter;
    });
    if (Object.keys(answers).length) return answers;
  }
  return parseAnswerKey(XLSX.utils.sheet_to_csv(sheet, { FS: ' ', blankrows: false }));
};

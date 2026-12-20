import { db } from './store.js';
import { notify } from './notify.js';

const shouldBeEnrolled = (subject, student) =>
  subject.active !== false && subject.academicYear === student.academicYear && (!subject.departmentId || subject.departmentId === student.departmentId);

// Keeps subject rosters in step with a student's class and department. A new student is also added to assignments
// that were published to the whole class (every current subject student), so they see existing work.
export function syncEnrollment(student) {
  let changed = false;
  db.subjects.forEach((subject) => {
    const enrolled = subject.studentIds.includes(student.id);
    const wanted = shouldBeEnrolled(subject, student);
    if (wanted && !enrolled) {
      const roster = [...subject.studentIds];
      subject.studentIds.push(student.id);
      db.assignments
        .filter((assignment) => assignment.subjectId === subject.id && assignment.active !== false && Array.isArray(assignment.studentIds))
        .filter((assignment) => roster.length > 0 && roster.every((studentId) => assignment.studentIds.includes(studentId)))
        .forEach((assignment) => {
          assignment.studentIds.push(student.id);
          // Tell the new student about work that was already posted, so it is tracked as seen / unseen for the faculty.
          if (new Date(assignment.deadline) > Date.now()) {
            notify([student.id], { title: 'New assignment posted', message: `${assignment.title} has been assigned to you.`, type: 'assignment', link: `/student/assignments/${assignment.id}`, ref: { type: 'assignment', id: assignment.id } });
          }
        });
      changed = true;
    } else if (!wanted && enrolled) {
      subject.studentIds = subject.studentIds.filter((studentId) => studentId !== student.id);
      changed = true;
    }
  });
  return changed;
}

export const classStudentIds = (academicYear, departmentId) =>
  db.users.filter((user) => user.role === 'student' && user.academicYear === academicYear && (!departmentId || user.departmentId === departmentId)).map((user) => user.id);

// MCQ quizzes are graded automatically, but students should not see those marks (or the answer key).
export const marksHidden = (submission) =>
  Boolean(submission && !submission.evaluatedBy && (submission.autoGraded || /^Automatically graded/.test(submission.feedback || '')));

export function forStudent(submission) {
  // A mixed assignment keeps its automatic MCQ score for faculty only.
  if (!marksHidden(submission)) { const { mcqCorrect, mcqTotal, ...visible } = submission; void mcqCorrect; void mcqTotal; return visible; }
  const { marks, feedback, maximumMarks, evaluatedAt, file, ...rest } = submission;
  void marks; void feedback; void maximumMarks; void evaluatedAt; void file;
  return { ...rest, status: 'submitted', marksHidden: true };
}

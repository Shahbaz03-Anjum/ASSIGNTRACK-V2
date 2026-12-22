import { settings } from './settings.js';
import { COLLEGE_DOMAIN } from './config.js';

export const isCollegeEmail = (email) => new RegExp(`^[^\\s@]+@${COLLEGE_DOMAIN.replace(/\./g, '\\.')}$`, 'i').test(String(email || '').trim());
export const SHORT_CODE_PATTERN = /^[a-z]{2,8}$/;
export const normalizeShortCode = (value) => String(value || '').toLowerCase().replace(/[^a-z]/g, '');

// "BSc IT" -> "bit", "BSc Computer Science" -> "bcs", "BCom" -> "bcom"
export function suggestShortCode(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  let code = '';
  words.forEach((word, index) => {
    const letters = word.replace(/[^a-zA-Z]/g, '');
    if (!letters) return;
    if (index === 0 && /^b\.?sc\.?$/i.test(word)) code += 'b';
    else if (index === 0 && words.length === 1) code += letters;
    else code += letters.length <= 3 ? letters : letters[0];
  });
  return normalizeShortCode(code).slice(0, 8);
}

export const buildStudentLoginId = (batchYear, shortCode, rollNo) => `${String(batchYear).slice(-2)}${shortCode}${String(rollNo).padStart(2, '0')}`;

// Parses "24bit14@aiktc.ac.in" against the department list.
export function parseStudentLoginId(email, departments) {
  const local = String(email || '').trim().toLowerCase().split('@')[0];
  const match = /^(\d{2})([a-z]{2,8})(\d{1,3})$/.exec(local);
  if (!match) return null;
  const department = departments.find((item) => item.shortCode === match[2]);
  if (!department) return null;
  return { batchYear: 2000 + Number(match[1]), shortCode: match[2], rollNo: Number(match[3]), department };
}

// Academic year starts in June: batch 2024 is TY (semester V in Jun-Nov, VI otherwise) during 2026-27.
export function derivedClass(batchYear, date = new Date()) {
  const month = date.getMonth();
  const startYear = month >= 5 ? date.getFullYear() : date.getFullYear() - 1;
  const academicYear = ['FY', 'SY', 'TY'][Math.min(Math.max(startYear - Number(batchYear), 0), 2)];
  const semesters = { FY: ['I', 'II'], SY: ['III', 'IV'], TY: ['V', 'VI'] }[academicYear];
  return { academicYear, semester: semesters[month >= 5 && month <= 10 ? 0 : 1] };
}

// A temporary password only has to meet the minimum length, because the user must replace it at first login.
export function passwordProblem(password, { temporary = false } = {}) {
  const value = String(password || '');
  const minimum = settings().minPasswordLength;
  if (value.length < minimum) return `Password must be at least ${minimum} characters long.`;
  if (temporary) return null;
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return 'Password must contain at least one letter and one number.';
  return null;
}

// Mirrors server/lib/identity.js: "BSc IT" -> "bit", "BSc Computer Science" -> "bcs", "BCom" -> "bcom".
export const normalizeShortCode = (value) => String(value || '').toLowerCase().replace(/[^a-z]/g, '');

export function suggestShortCode(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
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

export const loginIdFor = (batchYear, shortCode, rollNo) => `${String(batchYear).slice(-2)}${shortCode}${String(rollNo).padStart(2, '0')}`;

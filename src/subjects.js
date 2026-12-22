// Subjects belong to one batch (FY, SY or TY) of one department. These helpers keep that visible everywhere.
export const YEARS = [['FY', 'First Year'], ['SY', 'Second Year'], ['TY', 'Third Year']];
export const yearName = (year) => YEARS.find(([code]) => code === (year || 'TY'))?.[1] || year;
export const subjectLabel = (subject) => `${subject.name} (${subject.academicYear || 'TY'}${subject.departmentName ? ` \u00b7 ${subject.departmentName}` : ''})`;
export const groupByYear = (subjects) => YEARS.map(([code, name]) => ({ code, name, subjects: subjects.filter((subject) => (subject.academicYear || 'TY') === code) })).filter((group) => group.subjects.length);

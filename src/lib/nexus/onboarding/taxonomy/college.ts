/**
 * Undergraduate catalogue.
 *
 * Branch-specific subject lists are suggestions for a term, not a university
 * curriculum. Every list is editable and every field accepts a custom value, so
 * a programme that is not here still works.
 */
import { group, opts, type Option, type OptionGroup, type SubjectGroup } from './types';

export const DEGREES: Option[] = opts([
  'B.Tech', 'B.E.', 'B.Sc.', 'B.Com', 'B.A.', 'BBA', 'BMS', 'MBBS', 'BDS',
  'B.Pharm', 'BPT', 'B.Arch', 'B.Des', 'LLB', 'Integrated Degree', 'Other',
]);

export const ENGINEERING_BRANCHES: Option[] = opts([
  'Computer Science Engineering',
  'Information Technology',
  'Artificial Intelligence and Machine Learning',
  'Data Science',
  'Cybersecurity',
  'Electronics and Communication',
  'Electrical and Electronics',
  'Mechanical Engineering',
  'Civil Engineering',
  'Mechatronics',
  'Aerospace Engineering',
  'Robotics',
  'Chemical Engineering',
  'Biotechnology',
  'Other',
]);

export const SCIENCE_MAJORS: Option[] = opts([
  'Physics', 'Chemistry', 'Mathematics', 'Statistics', 'Biology', 'Biotechnology',
  'Microbiology', 'Computer Science', 'Data Science', 'Environmental Science', 'Other',
]);

export const COMMERCE_MAJORS: Option[] = opts([
  'Accounting and Finance', 'Banking and Insurance', 'Business Analytics',
  'Taxation', 'Economics', 'Other',
]);

export const ARTS_MAJORS: Option[] = opts([
  'Economics', 'Psychology', 'Sociology', 'Political Science', 'History', 'English',
  'Journalism', 'Philosophy', 'Fine Arts', 'Other',
]);

export const ACADEMIC_YEARS: Option[] = Array.from({ length: 6 }, (_, index) => ({
  id: String(index + 1),
  label: `Year ${index + 1}`,
}));

export const SEMESTERS: Option[] = Array.from({ length: 8 }, (_, index) => ({
  id: String(index + 1),
  label: `Semester ${index + 1}`,
}));

export const STRUCTURES: Option[] = opts(['Semester system', 'Year system', 'Trimester system', 'Custom structure']);

const CSE: SubjectGroup[] = [
  group('programming', 'Programming', [
    'Programming for Problem Solving', 'C Programming', 'Python Programming', 'Java Programming',
    'Object-Oriented Programming', 'Web Development',
  ], 'coding'),
  group('core-cs', 'Core computer science', [
    'Data Structures', 'Algorithms', 'Database Management Systems', 'Operating Systems',
    'Computer Networks', 'Software Engineering', 'Theory of Computation', 'Compiler Design',
    'Computer Architecture',
  ]),
  group('modern', 'Modern computing', [
    'Artificial Intelligence', 'Machine Learning', 'Deep Learning', 'Cloud Computing', 'Cybersecurity',
  ], 'coding'),
  group('maths', 'Mathematics', [
    'Mathematics', 'Linear Algebra', 'Calculus', 'Discrete Mathematics', 'Probability and Statistics',
  ]),
  group('sciences', 'Sciences and skills', [
    'Engineering Physics', 'Engineering Chemistry', 'Communication Skills',
    'Laboratory Practicals', 'Project Work',
  ]),
];

const ECE: SubjectGroup[] = [
  group('core', 'Core', [
    'Network Theory', 'Signals and Systems', 'Digital Electronics', 'Analog Circuits',
    'Electromagnetic Theory', 'Microprocessors', 'Communication Systems', 'VLSI Design',
  ]),
  group('maths', 'Mathematics', ['Mathematics', 'Probability and Statistics', 'Transforms']),
];

const MECH: SubjectGroup[] = [
  group('core', 'Core', [
    'Engineering Mechanics', 'Thermodynamics', 'Fluid Mechanics', 'Strength of Materials',
    'Manufacturing Processes', 'Machine Design', 'Heat Transfer', 'CAD',
  ]),
  group('maths', 'Mathematics', ['Mathematics', 'Numerical Methods']),
];

const SCIENCE: SubjectGroup[] = [
  group('core', 'Core', ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Laboratory Practicals']),
  group('skills', 'Skills', ['Scientific Writing', 'Data Analysis', 'Research Methods']),
];

const COMMERCE: SubjectGroup[] = [
  group('core', 'Core', [
    'Financial Accounting', 'Business Law', 'Business Economics', 'Corporate Accounting',
    'Cost Accounting', 'Taxation', 'Auditing',
  ]),
  group('skills', 'Skills', ['Business Analytics', 'Communication Skills', 'Spreadsheets']),
];

const ARTS: SubjectGroup[] = [
  group('core', 'Core', [
    'English Literature', 'History', 'Political Science', 'Sociology', 'Psychology', 'Economics',
  ]),
  group('skills', 'Skills', ['Academic Writing', 'Research Methods', 'Presentation Skills']),
];

const MEDICAL: SubjectGroup[] = [
  group('core', 'Core', [
    'Anatomy', 'Physiology', 'Biochemistry', 'Pathology', 'Pharmacology', 'Microbiology',
    'Forensic Medicine', 'Community Medicine',
  ]),
  group('clinical', 'Clinical', ['Medicine', 'Surgery', 'Obstetrics and Gynaecology', 'Paediatrics']),
];

const GENERIC: SubjectGroup[] = [
  group('core', 'Common first-year subjects', [
    'Mathematics', 'Physics', 'Chemistry', 'English', 'Computer Fundamentals',
    'Laboratory Practicals', 'Project Work',
  ]),
];

/** Suggested subjects for a degree + branch/major. */
export function collegeSubjectGroups(degree: string, branch: string): SubjectGroup[] {
  if (/MBBS|BDS|B\.Pharm|BPT/i.test(degree)) return MEDICAL;
  if (/B\.Tech|B\.E\.|B\.Arch|B\.Des|Integrated/i.test(degree)) {
    if (/Computer|Information Technology|Artificial Intelligence|Data Science|Cybersecurity/i.test(branch)) return CSE;
    if (/Electronics|Electrical/i.test(branch)) return ECE;
    if (/Mechanical|Civil|Mechatronics|Aerospace|Robotics|Chemical/i.test(branch)) return MECH;
    return GENERIC;
  }
  if (/B\.Sc/i.test(degree)) return SCIENCE;
  if (/B\.Com|BBA|BMS/i.test(degree)) return COMMERCE;
  if (/B\.A\b|LLB/i.test(degree)) return ARTS;
  return GENERIC;
}

export const CAMPUS_ACTIVITIES: OptionGroup = {
  id: 'campus-activities',
  label: 'Campus routines',
  options: opts([
    'Attend all lectures', 'Finish lab records', 'Revise same day', 'Coding practice',
    'Assignment check-in', 'Sleep 7+ hours',
  ]),
};

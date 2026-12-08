/**
 * Competitive examination catalogue.
 *
 * A track can be the user's whole persona, or an extra track beside school or
 * college. Subjects and activities here are starting suggestions for a study
 * plan, not an exam board's syllabus.
 */
import { opts, type Option, type OptionGroup } from './types';

export interface ExamDefinition {
  id: string;
  label: string;
  category: 'Engineering' | 'Medical' | 'Other';
  subjects: string[];
  activities: string[];
}

const ENGINEERING_ACTIVITIES = [
  'Daily Practice Problems', 'Previous Year Questions', 'Mock Tests', 'Mock Test Analysis',
  'Formula Revision', 'Error Log', 'Concept Revision',
];

const MEDICAL_ACTIVITIES = [
  'NCERT Revision', 'MCQ Practice', 'Previous Year Questions', 'Mock Tests',
  'Error Analysis', 'Biology Revision',
];

export const EXAMS: ExamDefinition[] = [
  { id: 'jee-main', label: 'JEE Main', category: 'Engineering',
    subjects: ['Physics', 'Physical Chemistry', 'Organic Chemistry', 'Inorganic Chemistry', 'Mathematics'],
    activities: ENGINEERING_ACTIVITIES },
  { id: 'jee-advanced', label: 'JEE Advanced', category: 'Engineering',
    subjects: ['Physics', 'Physical Chemistry', 'Organic Chemistry', 'Inorganic Chemistry', 'Mathematics'],
    activities: ENGINEERING_ACTIVITIES },
  { id: 'bitsat', label: 'BITSAT', category: 'Engineering',
    subjects: ['Physics', 'Chemistry', 'Mathematics', 'English Proficiency', 'Logical Reasoning'],
    activities: ENGINEERING_ACTIVITIES },
  { id: 'viteee', label: 'VITEEE', category: 'Engineering',
    subjects: ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Aptitude'],
    activities: ENGINEERING_ACTIVITIES },
  { id: 'srmjee', label: 'SRMJEEE', category: 'Engineering',
    subjects: ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Aptitude'],
    activities: ENGINEERING_ACTIVITIES },
  { id: 'state-engineering', label: 'State Engineering Entrance', category: 'Engineering',
    subjects: ['Physics', 'Chemistry', 'Mathematics'],
    activities: ENGINEERING_ACTIVITIES },
  { id: 'neet-ug', label: 'NEET UG', category: 'Medical',
    subjects: ['Physics', 'Chemistry', 'Botany', 'Zoology'],
    activities: MEDICAL_ACTIVITIES },
  { id: 'other-medical', label: 'Other Medical Entrance', category: 'Medical',
    subjects: ['Physics', 'Chemistry', 'Biology'],
    activities: MEDICAL_ACTIVITIES },
  { id: 'cuet', label: 'CUET', category: 'Other',
    subjects: ['General Test', 'Domain Subjects', 'English'],
    activities: ['Mock Tests', 'Previous Year Questions', 'Revision'] },
  { id: 'clat', label: 'CLAT', category: 'Other',
    subjects: ['English', 'Current Affairs', 'Legal Reasoning', 'Logical Reasoning', 'Quantitative Techniques'],
    activities: ['Daily Reading', 'Passage Practice', 'Mock Tests', 'Previous Year Questions'] },
  { id: 'nda', label: 'NDA', category: 'Other',
    subjects: ['Mathematics', 'General Ability', 'English'],
    activities: ['Mock Tests', 'Previous Year Questions', 'Physical Training'] },
  { id: 'ipmat', label: 'IPMAT', category: 'Other',
    subjects: ['Quantitative Aptitude', 'Verbal Ability', 'Logical Reasoning'],
    activities: ['Mock Tests', 'Sectional Practice', 'Previous Year Questions'] },
  { id: 'ca-foundation', label: 'CA Foundation', category: 'Other',
    subjects: ['Accounting', 'Business Laws', 'Quantitative Aptitude', 'Business Economics'],
    activities: ['Chapter Tests', 'Revision', 'Mock Tests'] },
  { id: 'gate', label: 'GATE', category: 'Other',
    subjects: ['Engineering Mathematics', 'Core Subject', 'General Aptitude'],
    activities: ['Previous Year Questions', 'Mock Tests', 'Revision', 'Error Log'] },
  { id: 'cat', label: 'CAT', category: 'Other',
    subjects: ['Verbal Ability', 'Data Interpretation', 'Quantitative Aptitude', 'Logical Reasoning'],
    activities: ['Sectional Tests', 'Mock Tests', 'Analysis', 'Previous Year Questions'] },
  { id: 'upsc', label: 'UPSC', category: 'Other',
    subjects: ['Prelims GS', 'CSAT', 'Optional Subject', 'Essay'],
    activities: ['Daily Reading', 'Answer Writing', 'Mock Tests', 'Revision'] },
  { id: 'ssc', label: 'SSC', category: 'Other',
    subjects: ['Quantitative Aptitude', 'Reasoning', 'English', 'General Awareness'],
    activities: ['Sectional Practice', 'Mock Tests', 'Previous Year Questions'] },
  { id: 'banking', label: 'Banking Exams', category: 'Other',
    subjects: ['Quantitative Aptitude', 'Reasoning', 'English', 'Banking Awareness'],
    activities: ['Speed Drills', 'Mock Tests', 'Previous Year Questions'] },
  { id: 'government', label: 'Other Government Exam', category: 'Other',
    subjects: ['General Studies', 'Aptitude', 'Reasoning'],
    activities: ['Mock Tests', 'Revision'] },
];

export const EXAM_GROUPS: OptionGroup[] = ['Engineering', 'Medical', 'Other'].map((category) => ({
  id: `exam-${category.toLowerCase()}`,
  label: category,
  options: EXAMS.filter((exam) => exam.category === category).map((exam) => ({ id: exam.id, label: exam.label })),
}));

export const STATUS_OPTIONS: Option[] = [
  { id: 'exploring', label: 'Exploring' },
  { id: 'preparing', label: 'Preparing' },
  { id: 'revision', label: 'Revision phase' },
  { id: 'mock', label: 'Mock-test phase' },
];

export function examById(id: string): ExamDefinition | undefined {
  return EXAMS.find((exam) => exam.id === id);
}

/** Suggestions for a track, including a custom exam the user typed. */
export function examSuggestions(examination: string, category: string): { subjects: string[]; activities: string[] } {
  const known = examById(examination) ?? EXAMS.find((exam) => exam.label === examination);
  if (known) return { subjects: known.subjects, activities: known.activities };
  if (category === 'Medical') {
    return { subjects: ['Physics', 'Chemistry', 'Biology'], activities: MEDICAL_ACTIVITIES };
  }
  if (category === 'Engineering') {
    return {
      subjects: ['Physics', 'Chemistry', 'Mathematics'],
      activities: ENGINEERING_ACTIVITIES,
    };
  }
  return { subjects: [], activities: ['Revision', 'Practice', 'Mock Tests'] };
}

export const TARGET_YEARS: Option[] = Array.from({ length: 8 }, (_, index) => {
  const year = new Date().getFullYear() + index;
  return { id: String(year), label: String(year) };
});

export { opts };

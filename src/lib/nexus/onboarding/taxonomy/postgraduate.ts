/** Postgraduate and research catalogue. */
import { group, opts, type Option, type OptionGroup, type SubjectGroup } from './types';

export const PROGRAMMES: Option[] = opts([
  'M.Tech', 'M.E.', 'M.Sc.', 'MBA', 'M.Com', 'M.A.', 'MCA', 'M.Pharm', 'Ph.D.', 'Other',
]);

export const SPECIALIZATIONS: Record<string, Option[]> = {
  'M.Tech': opts([
    'Computer Science', 'Data Science', 'Artificial Intelligence', 'VLSI', 'Structural Engineering',
    'Thermal Engineering', 'Power Systems', 'Other',
  ]),
  'M.Sc.': opts(['Physics', 'Chemistry', 'Mathematics', 'Data Science', 'Biotechnology', 'Other']),
  MBA: opts(['Finance', 'Marketing', 'Operations', 'Human Resources', 'Business Analytics', 'Other']),
  'M.A.': opts(['Economics', 'English', 'Psychology', 'Sociology', 'History', 'Other']),
  'Ph.D.': opts(['Computer Science', 'Engineering', 'Sciences', 'Management', 'Humanities', 'Other']),
};

export const THESIS_STAGES: Option[] = opts([
  'Coursework', 'Literature review', 'Proposal / synopsis', 'Data collection',
  'Experiments', 'Writing', 'Submission', 'Defence',
]);

export const RESEARCH_ACTIVITIES: OptionGroup = {
  id: 'research-activities',
  label: 'Research routines',
  options: opts([
    'Literature Review', 'Research Paper Reading', 'Research Writing', 'Experiment Planning',
    'Data Analysis', 'Thesis Milestones', 'Lab Work', 'Dissertation',
    'Presentation Preparation', 'Teaching Assistantship', 'Conference Preparation',
  ]),
};

const RESEARCH: SubjectGroup[] = [
  group('core', 'Core courses', [
    'Advanced Algorithms', 'Machine Learning', 'Research Methodology', 'Statistical Methods',
    'Seminar', 'Elective Course',
  ]),
  group('research', 'Research work', [
    'Literature Review', 'Paper Reading', 'Experiment Design', 'Thesis Writing',
    'Lab Work', 'Conference Paper',
  ]),
];

export function postgraduateSubjectGroups(programme: string): SubjectGroup[] {
  if (/M\.Tech|M\.E\.|MCA|M\.Sc/i.test(programme)) return RESEARCH;
  return [
    group('core', 'Core courses', ['Core Course', 'Elective Course', 'Seminar', 'Project Work']),
    group('research', 'Project work', ['Dissertation', 'Case Study', 'Literature Review']),
  ];
}

export const SPECIALIZATION_OPTIONS: Option[] = opts([
  'Computer Science', 'Data Science', 'Artificial Intelligence', 'Engineering', 'Sciences',
  'Management', 'Humanities', 'Other',
]);

/**
 * School catalogue (Class 1–12).
 *
 * These are *suggestions* a student can edit, add to, or ignore. They are not a
 * claim about any board's official subject list: board rules differ by year and
 * by school, and this file has not been verified against any of them. The UI
 * says so on the step, and custom entries are always available.
 */
import { group, opts, subjects, type Option, type OptionGroup, type SubjectGroup } from './types';

export const CLASS_LEVELS: Option[] = Array.from({ length: 12 }, (_, index) => {
  const level = index + 1;
  return { id: String(level), label: `Class ${level}` };
});

export const BOARDS: Option[] = opts([
  'CBSE',
  'ICSE / CISCE',
  'Tamil Nadu State Board',
  'Maharashtra State Board',
  'Karnataka State Board',
  'Andhra Pradesh State Board',
  'Telangana State Board',
  'Kerala State Board',
  'Uttar Pradesh State Board',
  'West Bengal State Board',
  'IB',
  'Cambridge IGCSE',
  'Other',
]);

export const MATHS_LEVELS: Option[] = opts(['Mathematics Standard', 'Mathematics Basic', 'Other']);

export const STREAMS: Option[] = opts([
  'PCM',
  'PCB',
  'PCMB',
  'Commerce with Mathematics',
  'Commerce without Mathematics',
  'Humanities / Arts',
  'Vocational',
]);

const PRIMARY: SubjectGroup[] = [
  group('core', 'Core', [
    'English', 'Mathematics', 'Environmental Studies', 'Science', 'Social Studies', 'Computer Basics',
  ]),
  group('languages', 'Languages', [
    'Hindi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Bengali', 'Marathi', 'Gujarati', 'Urdu',
  ], 'language'),
];

const MIDDLE: SubjectGroup[] = [
  group('sciences', 'Sciences', [
    'Mathematics', 'Science', 'Physics Introduction', 'Chemistry Introduction', 'Biology Introduction',
  ]),
  group('humanities', 'Humanities', [
    'History', 'Geography', 'Civics', 'English',
  ]),
  group('languages', 'Languages', ['Second Language', 'Third Language'], 'language'),
  group('technology', 'Technology', [
    'Computer Science', 'Coding', 'Robotics', 'Artificial Intelligence Basics',
  ], 'coding'),
];

const SECONDARY: SubjectGroup[] = [
  group('core', 'Core', ['English', 'Mathematics', 'Science', 'Social Science']),
  group('languages', 'Languages', [
    'Hindi', 'Tamil', 'Sanskrit', 'French', 'German', 'Other Language',
  ], 'language'),
  group('electives', 'Electives', [
    'Computer Applications', 'Information Technology', 'Artificial Intelligence',
    'Physical Education', 'Economics', 'Other Electives',
  ]),
];

const VOCATIONAL: SubjectGroup[] = [
  group('vocational', 'Vocational', [
    'Retail', 'Information Technology', 'Automotive', 'Beauty and Wellness', 'Agriculture',
    'Construction', 'Electronics', 'Other Vocational Subject',
  ]),
];

/** Class 11–12 subject suggestions per stream. */
export const STREAM_SUBJECTS: Record<string, SubjectGroup[]> = {
  PCM: [
    group('core', 'Core', ['Physics', 'Chemistry', 'Mathematics', 'English']),
    group('electives', 'Electives', [
      'Computer Science', 'Informatics Practices', 'Physical Education',
      'Engineering Graphics', 'Economics', 'Artificial Intelligence', 'Other Electives',
    ]),
  ],
  PCB: [
    group('core', 'Core', ['Physics', 'Chemistry', 'Biology', 'English']),
    group('electives', 'Electives', [
      'Psychology', 'Biotechnology', 'Physical Education', 'Mathematics',
      'Informatics Practices', 'Other Electives',
    ]),
  ],
  PCMB: [
    group('core', 'Core', ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'English']),
    group('electives', 'Electives', ['Other Electives']),
  ],
  'Commerce with Mathematics': [
    group('core', 'Core', ['Accountancy', 'Business Studies', 'Economics', 'Mathematics', 'English']),
    group('electives', 'Electives', [
      'Applied Mathematics', 'Entrepreneurship', 'Legal Studies',
      'Informatics Practices', 'Physical Education', 'Other Electives',
    ]),
  ],
  'Commerce without Mathematics': [
    group('core', 'Core', ['Accountancy', 'Business Studies', 'Economics', 'English']),
    group('electives', 'Electives', [
      'Entrepreneurship', 'Legal Studies', 'Informatics Practices',
      'Physical Education', 'Other Electives',
    ]),
  ],
  'Humanities / Arts': [
    group('core', 'Core', ['History', 'Political Science', 'Geography', 'English']),
    group('electives', 'Electives', [
      'Economics', 'Sociology', 'Psychology', 'Legal Studies', 'Philosophy',
      'Fine Arts', 'Other Electives',
    ]),
  ],
  Vocational: VOCATIONAL,
};

/** Suggested subject groups for a class level (and stream, for 11–12). */
export function schoolSubjectGroups(classLevel: number | null, stream: string): SubjectGroup[] {
  if (stream && STREAM_SUBJECTS[stream]) return STREAM_SUBJECTS[stream];
  const level = classLevel ?? 1;
  if (level <= 5) return PRIMARY;
  if (level <= 8) return MIDDLE;
  if (level <= 10) return SECONDARY;
  // Class 11–12 without a stream picked yet: show the broadest suggestion set so
  // the step is never empty, and let the stream change it.
  return [
    ...STREAM_SUBJECTS.PCM,
    group('commerce', 'Commerce', ['Accountancy', 'Business Studies', 'Entrepreneurship']),
    group('humanities', 'Humanities', ['History', 'Political Science', 'Psychology', 'Sociology']),
  ];
}

/** Activities a school user can turn into habits. */
export const SCHOOL_ACTIVITIES: OptionGroup = {
  id: 'school-activities',
  label: 'Routines that help',
  options: opts([
    'Homework first', 'Read 20 minutes', 'Revise yesterday', 'Practice maths problems',
    'Pack bag the night before', 'Outdoor play', 'Sleep by 22:00',
  ]),
};

export { subjects };

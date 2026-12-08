/**
 * Persona metadata and the lazy catalogue loader.
 *
 * Only `PERSONAS` (six short strings) is eager. Every catalogue is loaded with
 * a dynamic `import()` when the user reaches the step that needs it, so the
 * first paint of the wizard never ships Class 1–12 subjects, CSE semester lists
 * and 19 exam syllabi to someone who came to log today's study time.
 */
import type { UserPersona } from '../types';
import type { OptionGroup, SubjectGroup } from './types';

export interface PersonaMeta {
  id: UserPersona;
  title: string;
  short: string;
  description: string;
  /** Copy shown on the detail step, so nobody has to guess what is asked. */
  detailHint: string;
}

export const PERSONAS: PersonaMeta[] = [
  {
    id: 'school',
    title: 'School student',
    short: 'School',
    description: 'Class 1 to 12 — track subjects, homework and revision.',
    detailHint: 'Your class and board decide which subjects we suggest.',
  },
  {
    id: 'competitive',
    title: 'Competitive aspirant',
    short: 'Exam prep',
    description: 'JEE, NEET, CUET, UPSC and other entrance exams.',
    detailHint: 'Pick the exam you are working towards and when you sit it.',
  },
  {
    id: 'college',
    title: 'College student',
    short: 'College',
    description: 'Undergraduate degrees, semesters, labs and projects.',
    detailHint: 'Your degree and branch decide which subjects we suggest.',
  },
  {
    id: 'postgraduate',
    title: 'Postgraduate / researcher',
    short: 'Postgrad',
    description: 'Masters, MCA, MBA, M.Phil and Ph.D. work.',
    detailHint: 'Tell us the programme and what your research is about.',
  },
  {
    id: 'professional',
    title: 'Working professional',
    short: 'Work',
    description: 'Full-time work, freelancing, founding something.',
    detailHint: 'Your role and schedule decide which work blocks we suggest.',
  },
  {
    id: 'independent',
    title: 'Independent learner',
    short: 'Self-taught',
    description: 'Learning for yourself — skills, languages, hobbies.',
    detailHint: 'Nothing here is required. Add what you are learning.',
  },
];

export function personaMeta(id: UserPersona): PersonaMeta {
  return PERSONAS.find((persona) => persona.id === id) ?? PERSONAS[0];
}

export interface PersonaContext {
  persona: UserPersona;
  classLevel: number | null;
  stream: string;
  degree: string;
  branch: string;
  programme: string;
  domain: string;
}

/** Option lists a detail step may need. Only the chosen persona's are loaded. */
export interface DetailsCatalogue {
  classes?: { id: string; label: string }[];
  boards?: { id: string; label: string }[];
  streams?: { id: string; label: string }[];
  mathsLevels?: { id: string; label: string }[];
  degrees?: { id: string; label: string }[];
  branches?: { id: string; label: string }[];
  academicYears?: { id: string; label: string }[];
  semesters?: { id: string; label: string }[];
  structures?: { id: string; label: string }[];
  programmes?: { id: string; label: string }[];
  specializations?: { id: string; label: string }[];
  thesisStages?: { id: string; label: string }[];
  domains?: { id: string; label: string }[];
  roles?: { id: string; label: string }[];
  industries?: { id: string; label: string }[];
  workModes?: { id: string; label: string }[];
  shifts?: { id: string; label: string }[];
  workdays?: { id: string; label: string }[];
  exams?: { id: string; label: string }[];
  examGroups?: { id: string; label: string; options: { id: string; label: string }[] }[];
  statuses?: { id: string; label: string }[];
  targetYears?: { id: string; label: string }[];
}

/** Detail-step options for one persona, loaded as its own chunk. */
export async function loadDetailsCatalogue(persona: UserPersona, domain = ''): Promise<DetailsCatalogue> {
  switch (persona) {
    case 'school': {
      const school = await import('./school');
      return {
        classes: school.CLASS_LEVELS,
        boards: school.BOARDS,
        streams: school.STREAMS,
        mathsLevels: school.MATHS_LEVELS,
      };
    }
    case 'college': {
      const college = await import('./college');
      return {
        degrees: college.DEGREES,
        branches: college.ENGINEERING_BRANCHES,
        academicYears: college.ACADEMIC_YEARS,
        semesters: college.SEMESTERS,
        structures: college.STRUCTURES,
      };
    }
    case 'postgraduate': {
      const postgraduate = await import('./postgraduate');
      return {
        programmes: postgraduate.PROGRAMMES,
        specializations: postgraduate.SPECIALIZATION_OPTIONS,
        thesisStages: postgraduate.THESIS_STAGES,
        academicYears: Array.from({ length: 6 }, (_, index) => ({
          id: String(index + 1),
          label: `Year ${index + 1}`,
        })),
        semesters: Array.from({ length: 8 }, (_, index) => ({
          id: String(index + 1),
          label: `Semester ${index + 1}`,
        })),
      };
    }
    case 'professional': {
      const professional = await import('./professional');
      return {
        domains: professional.DOMAINS,
        roles: professional.ROLES[domain] ?? professional.ROLES.Technology,
        industries: professional.INDUSTRIES,
        workModes: professional.WORK_MODES,
        shifts: professional.SHIFTS,
        workdays: professional.WORKDAYS,
      };
    }
    case 'competitive': {
      const competitive = await import('./competitive');
      return {
        exams: competitive.EXAMS.map((exam) => ({ id: exam.id, label: exam.label })),
        examGroups: competitive.EXAM_GROUPS,
        statuses: competitive.STATUS_OPTIONS,
        targetYears: competitive.TARGET_YEARS,
      };
    }
    case 'independent':
    default:
      return {};
  }
}

export interface PersonaTaxonomy {
  /** Suggested subjects for the select step. */
  subjectGroups: SubjectGroup[];
  /** Suggested routines/activities the user can turn into habits. */
  activities: OptionGroup[];
  /** Short line explaining where the suggestions come from. */
  note: string;
}

/**
 * Load only the catalogue branch this person needs.
 *
 * Each `await import()` is its own async chunk, which is the point: a Class 5
 * student should never download the CSE semester list.
 */
export async function loadPersonaTaxonomy(context: PersonaContext): Promise<PersonaTaxonomy> {
  switch (context.persona) {
    case 'school': {
      const school = await import('./school');
      return {
        subjectGroups: school.schoolSubjectGroups(context.classLevel, context.stream),
        activities: [school.SCHOOL_ACTIVITIES],
        note: 'Suggestions only — board subject rules vary, so edit anything that does not match your school.',
      };
    }
    case 'college': {
      const college = await import('./college');
      return {
        subjectGroups: college.collegeSubjectGroups(context.degree, context.branch),
        activities: [college.CAMPUS_ACTIVITIES],
        note: 'A starting list for your term. Replace it with your actual subjects and course codes.',
      };
    }
    case 'postgraduate': {
      const postgraduate = await import('./postgraduate');
      return {
        subjectGroups: postgraduate.postgraduateSubjectGroups(context.programme),
        activities: [postgraduate.RESEARCH_ACTIVITIES],
        note: 'Coursework and research both count. Add your own research activities if they are missing.',
      };
    }
    case 'professional': {
      const professional = await import('./professional');
      return {
        subjectGroups: professional.professionalSkillGroups(context.domain),
        activities: [professional.PRODUCTIVITY_BLOCKS],
        note: 'These are work areas you can track time against, not a performance rating.',
      };
    }
    case 'independent': {
      const independent = await import('./independent');
      return {
        subjectGroups: independent.LEARNING_AREAS,
        activities: [independent.SELF_STUDY_ACTIVITIES],
        note: 'Pick whatever you are actually doing. Nothing here is mandatory.',
      };
    }
    case 'competitive':
    default: {
      const competitive = await import('./competitive');
      const exam =
        competitive.examById(context.programme) ??
        competitive.EXAMS.find((candidate) => candidate.label === context.programme) ?? {
          subjects: [] as string[],
          activities: ['Revision', 'Practice', 'Mock Tests'],
        };
      return {
        subjectGroups: [
          {
            id: 'exam-subjects',
            label: 'Exam subjects',
            hint: 'Add or remove any of these.',
            options: exam.subjects.map((label) => ({
              id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
              label,
              category: 'college' as const,
            })),
          },
        ],
        activities: [
          {
            id: 'exam-activities',
            label: 'Preparation activities',
            options: (exam.activities ?? []).map((label) => ({
              id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
              label,
            })),
          },
        ],
        note: 'These are common preparation activities, not an official syllabus.',
      };
    }
  }
}

/** Exam catalogue for the competitive step (same lazy branch). */
export async function loadExamCatalogue() {
  return import('./competitive');
}

/** Hobbies and interests, shared by every persona. */
export async function loadHobbyGroups(): Promise<OptionGroup[]> {
  const hobbies = await import('./hobbies');
  return hobbies.HOBBY_GROUPS;
}

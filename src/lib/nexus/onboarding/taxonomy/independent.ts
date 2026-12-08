/** Independent / hobby learner catalogue. */
import { group, opts, type Option, type OptionGroup, type SubjectGroup } from './types';

export const LEARNING_AREAS: SubjectGroup[] = [
  group('technology', 'Technology', ['Programming', 'Web Development', 'Python', 'AI and ML', 'Game Development'], 'coding'),
  group('languages', 'Languages', ['English', 'Japanese', 'Spanish', 'German', 'French', 'Hindi'], 'language'),
  group('creative', 'Creative', ['Drawing', 'Design', 'Photography', 'Writing', 'Video Editing']),
  group('personal', 'Personal', ['Reading', 'Music', 'Public Speaking', 'Finance', 'Chess']),
];

export const SKILL_LEVELS: Option[] = opts(['Just starting', 'Beginner', 'Intermediate', 'Advanced']);

export const OUTCOMES: Option[] = opts([
  'Finish a course', 'Build a project', 'Pass a certification', 'Reach conversational level',
  'Publish something public', 'Practice consistently',
]);

export const SELF_STUDY_ACTIVITIES: OptionGroup = {
  id: 'self-study',
  label: 'Practice routines',
  options: opts([
    'Practice 30 minutes', 'Watch a lesson', 'Read 20 pages', 'Build something small',
    'Review yesterday', 'Share progress',
  ]),
};

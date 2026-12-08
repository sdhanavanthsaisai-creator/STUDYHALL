/** Interests and hobbies, shared by every persona. */
import { opts, type OptionGroup } from './types';

export const HOBBY_GROUPS: OptionGroup[] = [
  {
    id: 'sports',
    label: 'Sports',
    options: opts(['Cricket', 'Football', 'Badminton', 'Basketball', 'Swimming', 'Cycling', 'Running', 'Gym']),
  },
  {
    id: 'creative',
    label: 'Creative',
    options: opts(['Drawing', 'Painting', 'Photography', 'Writing', 'Design', 'Video Editing']),
  },
  {
    id: 'music',
    label: 'Music',
    options: opts(['Singing', 'Guitar', 'Piano', 'Keyboard', 'Music Production', 'Dance']),
  },
  {
    id: 'technology',
    label: 'Technology',
    options: opts(['Coding', 'Robotics', 'Electronics', 'AI', 'Game Development', 'Open Source']),
  },
  {
    id: 'personal',
    label: 'Personal',
    options: opts(['Reading', 'Journaling', 'Chess', 'Languages', 'Entrepreneurship', 'Cooking']),
  },
];

/** Every hobby label, de-duplicated, for validation and the coach context. */
export const HOBBY_LABELS: string[] = Array.from(
  new Set(HOBBY_GROUPS.flatMap((group) => group.options.map((option) => option.label))),
);

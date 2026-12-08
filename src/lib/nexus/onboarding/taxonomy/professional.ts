/** Working professional and independent-work catalogue. */
import { group, opts, type Option, type OptionGroup, type SubjectGroup } from './types';

export const DOMAINS: Option[] = opts(['Technology', 'Business and Finance', 'Independent work', 'Other']);

export const ROLES: Record<string, Option[]> = {
  Technology: opts([
    'Software Engineer', 'Frontend Developer', 'Backend Developer', 'Full Stack Developer',
    'AI Engineer', 'Machine Learning Engineer', 'Data Analyst', 'Data Scientist',
    'DevOps Engineer', 'Cybersecurity Engineer', 'Product Manager', 'UI/UX Designer', 'Other',
  ]),
  'Business and Finance': opts([
    'Financial Analyst', 'Accountant', 'Consultant', 'Human Resources', 'Marketing', 'Sales',
    'Operations', 'Legal', 'Management', 'Other',
  ]),
  'Independent work': opts([
    'Freelancer', 'Founder', 'Entrepreneur', 'Content Creator', 'Independent Consultant', 'Other',
  ]),
  Other: opts(['Researcher', 'Teacher', 'Student worker', 'Other']),
};

export const INDUSTRIES: Option[] = opts([
  'Software and Internet', 'Banking and Financial Services', 'Consulting', 'Manufacturing',
  'Healthcare', 'Education', 'Media and Entertainment', 'E-commerce', 'Government', 'Other',
]);

export const WORK_MODES: Option[] = opts(['On-site', 'Remote', 'Hybrid']);

export const SHIFTS: Option[] = opts(['Day shift', 'Evening shift', 'Night shift', 'Flexible hours']);

export const PRODUCTIVITY_BLOCKS: OptionGroup = {
  id: 'productivity-blocks',
  label: 'Suggested work blocks',
  options: opts([
    'Deep Work', 'Meetings', 'Client Deliverables', 'Project Work', 'Code Reviews',
    'Learning and Upskilling', 'Planning', 'Administrative Work', 'Breaks', 'Personal Time',
  ]),
};

const TECH_SKILLS: SubjectGroup[] = [
  group('engineering', 'Engineering practice', [
    'System Design', 'Code Review', 'Testing', 'Debugging', 'Incident Response',
  ], 'coding'),
  group('stack', 'Stack and tooling', ['TypeScript', 'React', 'Node.js', 'SQL', 'Cloud', 'CI/CD'], 'coding'),
  group('growth', 'Career growth', ['Technical Writing', 'Mentoring', 'Interview Prep', 'Public Speaking']),
];

const BUSINESS_SKILLS: SubjectGroup[] = [
  group('core', 'Core skills', ['Financial Modelling', 'Excel', 'Data Analysis', 'Negotiation', 'Presentation Skills']),
  group('growth', 'Career growth', ['Networking', 'Certification', 'Portfolio', 'Leadership']),
];

const INDEPENDENT_SKILLS: SubjectGroup[] = [
  group('business', 'Running the work', ['Client Communication', 'Pricing', 'Proposals', 'Bookkeeping']),
  group('craft', 'Craft', ['Portfolio', 'Marketing', 'Content', 'Product Thinking']),
];

export function professionalSkillGroups(domain: string): SubjectGroup[] {
  if (domain === 'Technology') return TECH_SKILLS;
  if (domain === 'Business and Finance') return BUSINESS_SKILLS;
  return INDEPENDENT_SKILLS;
}

export const CAREER_GOALS: Option[] = opts([
  'Get promoted', 'Switch companies', 'Learn a new stack', 'Ship a side project',
  'Start freelancing', 'Grow my business', 'Improve work-life balance', 'Build a portfolio',
]);

export const WORKDAYS: Option[] = [
  { id: '1', label: 'Mon' }, { id: '2', label: 'Tue' }, { id: '3', label: 'Wed' },
  { id: '4', label: 'Thu' }, { id: '5', label: 'Fri' }, { id: '6', label: 'Sat' },
  { id: '0', label: 'Sun' },
];

// PROTOTYPE fixtures. Realistic shape, sample specifics (UTSA course codes and
// credits for future semesters are invented). Reused from the Opus, DeepSeek,
// GLM-5.3-flash and Sol bake-off fixtures. Today is fixed at 19 Nov 2026.

export const TODAY = '2026-11-19';

const DAY = 86400000;
const ms = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
export const toMs = ms;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDay = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
export const monthName = (i) => MONTHS[i];

export function untilLabel(iso) {
  const d = daysBetween(TODAY, iso);
  if (d <= 0) return 'now';
  if (d < 14) return `in ${d} days`;
  if (d < 92) return `in ${Math.round(d / 7)} wk`;
  return `in ${Math.round(d / 30.4)} mo`;
}

export const goals = [
  { id: 'g1', short: 'Internship', title: 'Land a summer 2027 software engineering internship', target: 'May 2027' },
  { id: 'g2', short: 'Go backend', title: 'Build working fluency in Go and backend systems', target: 'Dec 2027' },
  { id: 'g3', short: 'ML test', title: 'Test an ML specialization with one small real project', target: 'Aug 2027' },
];

export const periods = [
  { id: 'summer26', name: 'Summer 2026', start: '2026-06-01', end: '2026-08-15' },
  { id: 'fall26', name: 'Fall 2026', start: '2026-08-24', end: '2026-12-11' },
  { id: 'winter26', name: 'Winter break', start: '2026-12-12', end: '2027-01-18' },
  { id: 'spring27', name: 'Spring 2027', start: '2027-01-19', end: '2027-05-08' },
  { id: 'summer27', name: 'Summer 2027', start: '2027-05-24', end: '2027-08-13' },
  { id: 'fall27', name: 'Fall 2027', start: '2027-08-23', end: '2027-12-10' },
  { id: 'spring28', name: 'Spring 2028', start: '2028-01-18', end: '2028-05-06' },
];

export const periodById = (id) => periods.find((p) => p.id === id);
export const isEnded = (p) => p.end < TODAY;
export const isCurrent = (p) => p.start <= TODAY && TODAY <= p.end;
export const currentPeriod = () => periods.find(isCurrent);

// The roadmap window: the current period plus the next N that start after it.
export function windowPeriods(n = 2) {
  const cur = currentPeriod();
  const next = periods.filter((p) => p.start > TODAY).sort((a, b) => (a.start < b.start ? -1 : 1));
  return [cur, ...next.slice(0, n)].filter(Boolean);
}

export const TYPE_LABEL = {
  university: 'University course',
  course: 'Course',
  certification: 'Certification',
  reading: 'Reading',
  video: 'Video',
  practice: 'Practice',
  project: 'Project',
};

export const initialCommitments = [
  {
    id: 'ds', title: 'Data Structures', type: 'university', code: 'CS 2124', credits: 3,
    state: 'active', workload: 'heavy', periods: ['fall26'], goals: ['g1'], touched: '2026-11-17',
    scope: 'Full course', resource: 'CS 2124 Canvas',
    resume: 'AVL rotations. Assignment 7 is half-written: insert works, rebalance skips the zig-zag case.',
  },
  {
    id: 'shelf', title: 'Skill Shelf CLI', type: 'project',
    state: 'active', workload: 'medium', periods: [], goals: ['g2', 'g1'], touched: '2026-11-18',
    scope: 'v1.1: cache and import', resource: 'skill-shelf repo',
    resume: 'Parser refactor merged. Command dispatch is half-wired; the SQLite cache table exists but nothing reads it.',
  },
  {
    id: 'c', title: 'C Programming', type: 'university', code: 'CS 1713', credits: 3,
    state: 'active', workload: 'medium', periods: ['fall26'], goals: ['g2', 'g1'], touched: '2026-11-15',
    scope: 'Full course', resource: 'CS 1713 lab manual',
    resume: 'Pointers and malloc. Lab 5 compiles and runs; chasing a double free in unload().',
  },
  {
    id: 'rec', title: 'Club record-store app', type: 'project',
    state: 'active', workload: 'medium', periods: ['fall26', 'spring27'], goals: ['g1'], touched: '2026-11-18',
    scope: 'Catalogue, cart and checkout; admin tools out of scope', resource: 'club repo',
    resume: 'Cart API merged. On the checkout branch; Stripe test mode is half-wired.',
  },
  {
    id: 'dm', title: 'Discrete Math', type: 'university', code: 'MAT 2313', credits: 3,
    state: 'active', workload: 'medium', periods: ['fall26'], goals: ['g1'], touched: '2026-11-12',
    scope: 'Full course', resource: 'MAT 2313 syllabus',
    resume: 'Graph proofs are done. Counting and recurrences next; problem set 9 is open.',
  },
  {
    id: 'la', title: 'Applied Linear Algebra', type: 'university', code: 'MAT 2213', credits: 3,
    state: 'active', workload: 'light', periods: ['fall26'], goals: ['g3'], touched: '2026-11-10',
    scope: 'Full course', resource: 'MAT 2213 syllabus',
    resume: 'Eigenvectors. Rework last week’s change-of-basis problems before the quiz.',
  },
  // Placed in the current period but not started: one period notice.
  {
    id: 'cloud', title: 'Cloud & Systems Fundamentals', type: 'course',
    state: 'planned', workload: 'medium', periods: ['fall26'], goals: ['g2'],
    scope: 'Modules 1–4', resource: 'AWS Cloud Essentials', resume: '',
  },
  // Unfinished and placed only in an ended period: two period notices.
  {
    id: 'cs50ai', title: 'CS50 Introduction to AI', type: 'course',
    state: 'planned', workload: 'medium', periods: ['summer26'], goals: ['g3'],
    scope: 'Weeks 1–4', resource: 'CS50 AI on edX', resume: '',
  },
  {
    id: 'goconc', title: 'Go concurrency practice', type: 'practice',
    state: 'paused', workload: 'light', periods: ['summer26'], goals: ['g2'],
    scope: 'Worker pools and pipelines', resource: 'Go by Example',
    resume: 'Worker pools done; stopped before the pipeline exercises.',
  },
  {
    id: 'http', title: 'Build a tiny HTTP server in Go', type: 'project',
    state: 'planned', workload: 'medium', periods: ['winter26'], goals: ['g2', 'g1'],
    scope: 'One service, standard library only', resource: null, resume: '',
  },
  {
    id: 'torch', title: 'Introductory PyTorch', type: 'course',
    state: 'planned', workload: 'light', periods: ['winter26'], goals: ['g3'],
    scope: 'Modules 1–3', resource: 'PyTorch in 60 Minutes', resume: '',
  },
  {
    id: 'os', title: 'Operating Systems', type: 'university', code: 'CS 3733', credits: 3,
    state: 'planned', workload: 'heavy', periods: ['spring27'], goals: ['g2'], scope: 'Full course', resource: null, resume: '',
  },
  {
    id: 'algo', title: 'Analysis of Algorithms', type: 'university', code: 'CS 3343', credits: 3,
    state: 'planned', workload: 'heavy', periods: ['spring27'], goals: ['g1', 'g2'], scope: 'Full course', resource: null, resume: '',
  },
  {
    id: 'stats', title: 'Probability & Statistics', type: 'university', code: 'STA 3533', credits: 3,
    state: 'planned', workload: 'medium', periods: ['spring27'], goals: ['g3'], scope: 'Full course', resource: null, resume: '',
  },
  {
    id: 'interview', title: 'Interview practice: DS&A', type: 'practice',
    state: 'planned', workload: 'medium', periods: ['summer27'], goals: ['g1'], scope: 'Two sessions a week', resource: null, resume: '',
  },
  {
    id: 'ddia', title: 'Designing Data-Intensive Applications', type: 'reading',
    state: 'planned', workload: 'light', periods: [], goals: ['g2'], scope: 'Chapters 1–4', resource: 'DDIA', resume: '',
  },
  // Future semesters, shown only in the University projection.
  { id: 'sysprog', title: 'Systems Programming', type: 'university', code: 'CS 3423', credits: 3, state: 'planned', workload: 'heavy', periods: ['fall27'], goals: ['g2'], scope: 'Full course', resource: null, resume: '' },
  { id: 'arch', title: 'Computer Organization', type: 'university', code: 'CS 3843', credits: 3, state: 'planned', workload: 'medium', periods: ['fall27'], goals: [], scope: 'Full course', resource: null, resume: '' },
  { id: 'swe', title: 'Software Engineering', type: 'university', code: 'CS 3443', credits: 3, state: 'planned', workload: 'medium', periods: ['fall27'], goals: ['g1'], scope: 'Full course', resource: null, resume: '' },
  { id: 'pl', title: 'Programming Languages', type: 'university', code: 'CS 3723', credits: 3, state: 'planned', workload: 'medium', periods: ['spring28'], goals: [], scope: 'Full course', resource: null, resume: '' },
  { id: 'ml', title: 'Machine Learning', type: 'university', code: 'CS 4593', credits: 3, state: 'planned', workload: 'heavy', periods: ['spring28'], goals: ['g3'], scope: 'Full course', resource: null, resume: '' },
  { id: 'net', title: 'Computer Networks', type: 'university', code: 'CS 4323', credits: 3, state: 'planned', workload: 'medium', periods: ['spring28'], goals: ['g2'], scope: 'Full course', resource: null, resume: '' },
];

// Period notices (issue #6): passive, change nothing, not a backlog.
// A notice exists only while its commitment is unstarted in the current
// period, or unfinished and placed only in ended periods.
export function periodNotices(commitments) {
  const out = [];
  for (const c of commitments) {
    if (c.state === 'completed' || c.state === 'dropped' || c.periods.length === 0) continue;
    const placed = c.periods.map(periodById);
    const cur = placed.find(isCurrent);
    if (cur && c.state === 'planned') out.push({ c, period: cur, kind: 'not-started' });
    else if (placed.every(isEnded)) out.push({ c, period: placed[placed.length - 1], kind: 'unfinished' });
  }
  return out;
}

export const initialResources = [
  {
    id: 'llm', title: 'LLMs from Scratch', domain: 'github.com/rasbt/LLMs-from-scratch', saved: '2026-11-12',
    note: 'Build intuition for transformers before choosing ML electives.',
    evaluation: {
      date: '2026-11-18',
      rows: [
        ['Verdict', 'Good fit after PyTorch basics.'],
        ['Prerequisites', 'Python (advanced) · linear algebra (in progress) · PyTorch unreported'],
        ['Overlap', 'Chapter 2 repeats some linear algebra.'],
        ['Cost / time', 'Free · about 20 hours'],
        ['Inspected', 'Repository README, chapters 1–2'],
        ['Not inspected', 'Chapters 3–7, exercises'],
        ['Revisit', 'After Introductory PyTorch'],
      ],
    },
  },
  { id: 'torch', title: 'PyTorch in 60 Minutes', domain: 'pytorch.org/tutorials', saved: '2026-11-14', note: 'The prerequisite the LLM book evaluation flagged.', linked: 'torch', evaluation: null },
  { id: 'missing', title: 'The Missing Semester', domain: 'missing.csail.mit.edu', saved: '2026-11-09', note: 'Shell, git and tooling gaps.', evaluation: null },
  {
    id: 'mit', title: 'MIT 6.1810 Operating Systems', domain: 'pdos.csail.mit.edu/6.1810', saved: '2026-10-02', note: 'Labs look excellent.',
    evaluation: {
      date: '2026-10-03',
      rows: [
        ['Verdict', 'Strong, but wait until after CS 3733.'],
        ['Prerequisites', 'C (beginner) · pointers (beginner) · RISC-V unreported'],
        ['Overlap', 'Large overlap with CS 3733 in Spring 2027.'],
        ['Cost / time', 'Free · about 120 hours'],
        ['Inspected', 'Schedule, lab 1 (util)'],
        ['Not inspected', 'Labs 2–10, lecture videos'],
        ['Revisit', 'Summer 2027'],
      ],
    },
  },
  {
    id: 'aws', title: 'AWS Cloud Essentials', domain: 'skillbuilder.aws', saved: '2026-09-28', note: 'A cheap test of whether cloud work is interesting.', linked: 'cloud',
    evaluation: {
      date: '2026-09-29',
      rows: [
        ['Verdict', 'Reasonable overview; not enough depth alone.'],
        ['Prerequisites', 'None stated · networking helps'],
        ['Overlap', 'Little overlap with current courses.'],
        ['Cost / time', 'Free · about 6 hours'],
        ['Inspected', 'Course outline'],
        ['Not inspected', 'Labs (account required)'],
        ['Revisit', 'Pair with a real deployment'],
      ],
    },
  },
  { id: 'ddia', title: 'Designing Data-Intensive Applications', domain: 'dataintensive.net', saved: '2026-09-28', note: 'The systems book people keep citing.', linked: 'ddia', evaluation: null },
  { id: 'gobyex', title: 'Go by Example', domain: 'gobyexample.com', saved: '2026-09-06', note: 'Quick syntax checks.', linked: 'goconc', evaluation: null },
];

export const LEVELS = ['none', 'beginner', 'intermediate', 'advanced', 'expert'];
export const LEVEL_FILL = { none: 0, beginner: 1, intermediate: 2, advanced: 3, expert: 4 };

export const initialTopics = [
  { id: 'python', name: 'Python', level: 'advanced', children: [
    { id: 'decorators', name: 'Decorators', level: 'intermediate' },
    { id: 'asyncio', name: 'asyncio', level: null },
    { id: 'typing', name: 'Type hints', level: 'intermediate' },
  ] },
  { id: 'go', name: 'Go', level: 'beginner', children: [
    { id: 'interfaces', name: 'Interfaces', level: 'intermediate' },
    { id: 'goroutines', name: 'Goroutines', level: 'beginner' },
    { id: 'channels', name: 'Channels', level: null },
  ] },
  { id: 'cl', name: 'C', level: 'beginner', children: [
    { id: 'pointers', name: 'Pointers', level: 'beginner' },
    { id: 'memory', name: 'Memory management', level: 'none' },
  ] },
  { id: 'dsa', name: 'Data structures', level: 'intermediate', children: [
    { id: 'trees', name: 'Balanced trees', level: 'beginner' },
    { id: 'graphs', name: 'Graphs', level: 'intermediate' },
    { id: 'hashing', name: 'Hash tables', level: 'advanced' },
  ] },
  { id: 'java', name: 'Java', level: 'intermediate', children: [
    { id: 'generics', name: 'Generics', level: 'intermediate' },
    { id: 'streams', name: 'Streams', level: null },
  ] },
  { id: 'linalg', name: 'Linear algebra', level: 'beginner', children: [] },
  { id: 'sql', name: 'SQL', level: 'intermediate', children: [] },
  { id: 'git', name: 'Git', level: 'advanced', children: [] },
  { id: 'mlearn', name: 'Machine learning', level: 'none', children: [
    { id: 'pytorch', name: 'PyTorch', level: null },
  ] },
  { id: 'cloud', name: 'Cloud infrastructure', level: null, children: [] },
];

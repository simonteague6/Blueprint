/**
 * One atomic seed batch for a fresh dataset: every change is a create with
 * request-local refs, so it lands whole or not at all and never needs read
 * tokens beyond the career direction. Dates are derived from today so the
 * dataset always shows a current period, a future period, an ended period,
 * and both notice kinds.
 */

const day = (offset) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};

/** A period name that only exists once this seed has landed. */
export const SEED_MARKER = 'Blueprint demo semester';

export function buildSeedChanges() {
  const changes = [
    {
      op: 'set_career_direction',
      data: {
        text: 'Senior full-stack / local-first engineering direction. I want to build small, durable tools that respect their users, and to keep learning in public while I do it.',
      },
    },
  ];

  const goals = [
    {
      ref: 'g_ship',
      title: 'Ship Blueprint 1.0',
      specific: 'Blueprint 1.0 is published on npm and a stranger can plan their learning with it.',
      measurable:
        'The package installs with npx, the MCP server registers, and the five screens work end to end.',
      achievable: 'The MVP surfaces are built; what remains is packaging polish and docs.',
      relevant: 'Blueprint is the record my own learning agent reasons over.',
      target_timeframe: 'by next summer',
    },
    {
      ref: 'g_degree',
      title: 'Finish the computer science degree',
      specific: 'Complete the remaining coursework for the CS degree with a databases focus.',
      measurable: 'Pass the remaining eight courses, including the databases sequence.',
      achievable: 'Two courses per semester keeps the load reasonable alongside work.',
      relevant: 'The degree grounds the systems work I already do by feel.',
      target_timeframe: 'within three years',
    },
    {
      ref: 'g_typescript',
      title: 'Reach an advanced TypeScript level',
      specific:
        'Design library-grade TypeScript APIs and read the compiler source without flinching.',
      measurable:
        'Ship a typed public API and explain variance, inference, and emit to someone else.',
      achievable: 'I already write TypeScript daily; depth is the missing piece.',
      relevant: 'Every tool I want to build starts here.',
      target_timeframe: 'by the end of next year',
    },
    {
      ref: 'g_writing',
      title: 'Write consistently about what I learn',
      specific: 'Publish a short technical note whenever a topic in Blueprint reaches advanced.',
      measurable: 'One note per finished commitment, at least ten a year.',
      achievable: 'Notes can be short; the constraint is finishing them.',
      relevant: 'Writing is how I check that I actually understood something.',
      target_timeframe: 'ongoing',
    },
  ];
  for (const { ref, ...data } of goals) {
    changes.push({ op: 'create_goal', ref, data });
  }

  const periods = [
    { ref: 'p_now', name: SEED_MARKER, start_date: day(-45), end_date: day(75), university: true },
    { ref: 'p_focus', name: 'Blueprint focus quarter', start_date: day(-20), end_date: day(70) },
    { ref: 'p_past', name: 'Last summer', start_date: day(-200), end_date: day(-100) },
    {
      ref: 'p_next',
      name: 'Next semester',
      start_date: day(76),
      end_date: day(230),
      university: true,
    },
  ];
  for (const { ref, university, ...data } of periods) {
    changes.push({
      op: 'create_period',
      ref,
      data: university === undefined ? data : { ...data, university },
    });
  }

  const topics = [
    { ref: 't_programming', data: { name: 'Programming', proficiency: 'advanced' } },
    {
      ref: 't_typescript',
      data: { name: 'TypeScript', parent_id: { ref: 't_programming' }, proficiency: 'advanced' },
    },
    {
      ref: 't_types',
      data: {
        name: 'Type system',
        parent_id: { ref: 't_typescript' },
        proficiency: 'intermediate',
      },
    },
    {
      ref: 't_generics',
      data: { name: 'Generics', parent_id: { ref: 't_typescript' }, proficiency: 'intermediate' },
    },
    {
      ref: 't_rust',
      data: { name: 'Rust', parent_id: { ref: 't_programming' }, proficiency: 'beginner' },
    },
    { ref: 't_cs', data: { name: 'Computer science', proficiency: 'intermediate' } },
    {
      ref: 't_databases',
      data: { name: 'Databases', parent_id: { ref: 't_cs' }, proficiency: 'intermediate' },
    },
    {
      ref: 't_queries',
      data: { name: 'Query planning', parent_id: { ref: 't_databases' }, proficiency: 'beginner' },
    },
    { ref: 't_design', data: { name: 'Design', proficiency: 'intermediate' } },
    {
      ref: 't_ui',
      data: { name: 'UI hierarchy', parent_id: { ref: 't_design' }, proficiency: 'beginner' },
    },
    { ref: 't_writing', data: { name: 'Technical writing', proficiency: 'beginner' } },
    { ref: 't_aws', data: { name: 'Cloud infrastructure', proficiency: null } },
  ];
  for (const topic of topics) {
    changes.push({ op: 'create_topic', ref: topic.ref, data: topic.data });
  }

  const resources = [
    {
      ref: 'r_ddia',
      data: {
        title: 'Designing Data-Intensive Applications',
        url: 'https://dataintensive.net/',
        latest_evaluation: {
          review_date: day(-3),
          verdict:
            'The chapter on storage engines is worth the whole book, and the rest is a map rather than a lesson.',
          prerequisites: 'Comfortable SQL and one exposure to a log-structured store.',
          overlap: 'The first third overlaps any decent databases course, so skim it.',
          cost_time: 'About forty hours read properly, which I did over two commutes a week.',
          inspected: [
            {
              label: 'Chapter 3, storage and retrieval',
              url: 'https://dataintensive.net/chapter3.txt',
            },
          ],
          not_inspected:
            'The replication and partitioning chapters, which I saved for after the degree course.',
          revisit: 'Reread the consistency chapter once the databases course reaches transactions.',
        },
      },
    },
    {
      ref: 'r_handbook',
      data: {
        title: 'The TypeScript Handbook',
        url: 'https://www.typescriptlang.org/docs/handbook/intro.html',
        note: 'The reference for the type system chapters.',
      },
    },
    { ref: 'r_aws', data: { url: 'https://aws.amazon.com/certification/' } },
    { ref: 'r_react', data: { title: 'Epic React', url: 'https://epicreact.dev/' } },
    {
      ref: 'r_rust',
      data: {
        title: 'The Rust Programming Language',
        url: 'https://doc.rust-lang.org/book/',
        latest_evaluation: {
          review_date: day(-40),
          verdict: 'Still the best introduction to ownership, and free.',
          prerequisites: 'Any systems programming exposure.',
          overlap: 'None that mattered.',
          cost_time: 'Twenty hours for the first ten chapters.',
          inspected: [{ label: 'Chapters 1 to 10', url: 'https://doc.rust-lang.org/book/' }],
          not_inspected: 'The async chapters.',
        },
      },
    },
  ];
  for (const resource of resources) {
    changes.push({ op: 'create_resource', ref: resource.ref, data: resource.data });
  }

  const commitments = [
    {
      ref: 'c_dbcourse',
      data: {
        title: 'Databases and query processing',
        type: 'university_course',
        state: 'active',
        course_code: 'CS-3140',
        credits: 350,
        started_date: day(-45),
        workload: 'medium',
        goal_ids: [{ ref: 'g_degree' }],
        period_ids: [{ ref: 'p_now' }],
        topic_ids: [{ ref: 't_databases' }, { ref: 't_queries' }],
        main_resource_id: { ref: 'r_ddia' },
      },
    },
    {
      ref: 'c_compiler',
      data: {
        title: 'Compilers and language implementation',
        type: 'university_course',
        state: 'planned',
        course_code: 'CS-4230',
        credits: 750,
        goal_ids: [{ ref: 'g_degree' }],
        period_ids: [{ ref: 'p_now' }, { ref: 'p_next' }],
        topic_ids: [{ ref: 't_cs' }],
      },
    },
    {
      ref: 'c_ddia',
      data: {
        title: 'Read Designing Data-Intensive Applications',
        type: 'reading',
        state: 'active',
        started_date: day(-15),
        workload: 'light',
        scope: 'Chapters on storage and retrieval, then transactions.',
        goal_ids: [{ ref: 'g_degree' }, { ref: 'g_typescript' }],
        period_ids: [{ ref: 'p_focus' }],
        main_resource_id: { ref: 'r_ddia' },
      },
    },
    {
      ref: 'c_ts_patterns',
      data: {
        title: 'Advanced TypeScript patterns',
        type: 'course',
        state: 'completed',
        started_date: day(-190),
        finished_date: day(-110),
        workload: 'medium',
        goal_ids: [{ ref: 'g_typescript' }],
        period_ids: [{ ref: 'p_past' }],
        topic_ids: [{ ref: 't_typescript' }, { ref: 't_types' }],
        main_resource_id: { ref: 'r_handbook' },
      },
    },
    {
      ref: 'c_aws',
      data: {
        title: 'AWS Solutions Architect Associate',
        type: 'certification',
        state: 'active',
        started_date: day(-10),
        workload: 'medium',
        goal_ids: [{ ref: 'g_degree' }],
        period_ids: [{ ref: 'p_focus' }],
        topic_ids: [{ ref: 't_aws' }],
        main_resource_id: { ref: 'r_aws' },
      },
    },
    {
      ref: 'c_rustbook',
      data: {
        title: 'Write a small database engine in Rust',
        type: 'project',
        state: 'paused',
        started_date: day(-195),
        resume_note: 'Stopped at the page cache. Revisit after the databases course covers WAL.',
        workload: 'heavy',
        goal_ids: [{ ref: 'g_degree' }],
        period_ids: [{ ref: 'p_past' }],
        topic_ids: [{ ref: 't_rust' }],
        supporting_resource_ids: [{ ref: 'r_rust' }],
      },
    },
    {
      ref: 'c_cleanarch',
      data: {
        title: 'Read Clean Architecture',
        type: 'reading',
        state: 'dropped',
        started_date: day(-198),
        finished_date: day(-150),
        goal_ids: [{ ref: 'g_typescript' }],
        period_ids: [{ ref: 'p_past' }],
      },
    },
    {
      ref: 'c_react',
      data: {
        title: 'Epic React fundamentals',
        type: 'video',
        state: 'active',
        started_date: day(-8),
        workload: 'light',
        goal_ids: [{ ref: 'g_ship' }],
        period_ids: [{ ref: 'p_focus' }],
        topic_ids: [{ ref: 't_ui' }],
        main_resource_id: { ref: 'r_react' },
      },
    },
    {
      ref: 'c_practice',
      data: {
        title: 'Weekly query-writing practice',
        type: 'practice',
        state: 'active',
        started_date: day(-30),
        workload: 'light',
        goal_ids: [{ ref: 'g_degree' }],
        period_ids: [{ ref: 'p_focus' }],
        topic_ids: [{ ref: 't_queries' }],
      },
    },
    {
      ref: 'c_blueprint',
      data: {
        title: 'Blueprint CLI prototype',
        type: 'project',
        state: 'completed',
        started_date: day(-18),
        finished_date: day(-2),
        workload: 'medium',
        goal_ids: [{ ref: 'g_ship' }],
        period_ids: [{ ref: 'p_focus' }],
        topic_ids: [{ ref: 't_typescript' }],
      },
    },
  ];
  for (const commitment of commitments) {
    changes.push({ op: 'create_commitment', ref: commitment.ref, data: commitment.data });
  }

  return changes;
}

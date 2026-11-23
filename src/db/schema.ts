import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

const revision = () => integer('revision').notNull().default(1);

const singleLine = (column: string) =>
  sql`instr(${sql.raw(column)}, char(10)) = 0 and instr(${sql.raw(column)}, char(13)) = 0`;

export const careerDirection = sqliteTable(
  'career_direction',
  {
    id: text('id').primaryKey(),
    text: text('text'),
    revision: revision(),
  },
  (table) => [
    check('career_direction_singleton', sql`${table.id} = 'career_direction'`),
    check(
      'career_direction_text_length',
      sql`${table.text} is null or length(${table.text}) <= 1000`,
    ),
  ],
);

export const goals = sqliteTable(
  'goals',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    specific: text('specific').notNull(),
    measurable: text('measurable').notNull(),
    achievable: text('achievable').notNull(),
    relevant: text('relevant').notNull(),
    targetTimeframe: text('target_timeframe').notNull(),
    revision: revision(),
  },
  (table) => [
    check('goals_title_length', sql`length(${table.title}) between 1 and 140`),
    check('goals_title_single_line', singleLine('title')),
    check('goals_specific_length', sql`length(${table.specific}) <= 280`),
    check('goals_specific_single_line', singleLine('specific')),
    check('goals_measurable_length', sql`length(${table.measurable}) <= 280`),
    check('goals_measurable_single_line', singleLine('measurable')),
    check('goals_achievable_length', sql`length(${table.achievable}) <= 280`),
    check('goals_achievable_single_line', singleLine('achievable')),
    check('goals_relevant_length', sql`length(${table.relevant}) <= 280`),
    check('goals_relevant_single_line', singleLine('relevant')),
    check('goals_target_timeframe_length', sql`length(${table.targetTimeframe}) <= 280`),
    check('goals_target_timeframe_single_line', singleLine('target_timeframe')),
  ],
);

export const commitments = sqliteTable(
  'commitments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    type: text('type').notNull(),
    state: text('state').notNull().default('planned'),
    scope: text('scope'),
    resumeNote: text('resume_note'),
    workload: text('workload'),
    startedDate: text('started_date'),
    finishedDate: text('finished_date'),
    courseCode: text('course_code'),
    credits: integer('credits'),
    revision: revision(),
  },
  (table) => [
    check(
      'commitments_type',
      sql`${table.type} in ('university_course', 'course', 'certification', 'reading', 'video', 'practice', 'project')`,
    ),
    check(
      'commitments_state',
      sql`${table.state} in ('planned', 'active', 'paused', 'completed', 'dropped')`,
    ),
    check(
      'commitments_workload',
      sql`${table.workload} is null or ${table.workload} in ('light', 'medium', 'heavy')`,
    ),
    check('commitments_title_length', sql`length(${table.title}) between 1 and 140`),
    check('commitments_title_single_line', singleLine('title')),
    check('commitments_scope_length', sql`${table.scope} is null or length(${table.scope}) <= 280`),
    check('commitments_scope_single_line', sql`${table.scope} is null or (${singleLine('scope')})`),
    check(
      'commitments_resume_note_length',
      sql`${table.resumeNote} is null or length(${table.resumeNote}) <= 280`,
    ),
    check(
      'commitments_resume_note_single_line',
      sql`${table.resumeNote} is null or (${singleLine('resume_note')})`,
    ),
    check(
      'commitments_course_code_length',
      sql`${table.courseCode} is null or length(${table.courseCode}) <= 16`,
    ),
    check(
      'commitments_course_code_single_line',
      sql`${table.courseCode} is null or (${singleLine('course_code')})`,
    ),
    check(
      'commitments_credits_range',
      sql`${table.credits} is null or (typeof(${table.credits}) = 'integer' and ${table.credits} between 0 and 9900)`,
    ),
    check(
      'commitments_finished_date_state',
      sql`${table.finishedDate} is null or ${table.state} in ('completed', 'dropped')`,
    ),
    check(
      'commitments_course_details_university_only',
      sql`${table.type} = 'university_course' or (${table.courseCode} is null and ${table.credits} is null)`,
    ),
    check(
      'commitments_date_order',
      sql`${table.startedDate} is null or ${table.finishedDate} is null or ${table.startedDate} <= ${table.finishedDate}`,
    ),
  ],
);

export const periods = sqliteTable(
  'periods',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    university: integer('university').notNull().default(0),
    revision: revision(),
  },
  (table) => [
    check('periods_name_length', sql`length(trim(${table.name})) between 1 and 100`),
    check('periods_name_single_line', singleLine('name')),
    check('periods_date_order', sql`${table.endDate} >= ${table.startDate}`),
    check('periods_university_flag', sql`${table.university} in (0, 1)`),
    uniqueIndex('periods_name_unique').on(sql`${table.name} COLLATE NOCASE`),
  ],
);

export const resources = sqliteTable(
  'resources',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title'),
    url: text('url'),
    note: text('note'),
    savedDate: text('saved_date').notNull(),
    revision: revision(),
  },
  (table) => [
    check('resources_title_or_url', sql`${table.title} is not null or ${table.url} is not null`),
    check(
      'resources_title_length',
      sql`${table.title} is null or length(${table.title}) between 1 and 200`,
    ),
    check('resources_title_single_line', sql`${table.title} is null or (${singleLine('title')})`),
    check(
      'resources_url_length',
      sql`${table.url} is null or length(${table.url}) between 1 and 2048`,
    ),
    check('resources_note_length', sql`${table.note} is null or length(${table.note}) <= 280`),
    check('resources_note_single_line', sql`${table.note} is null or (${singleLine('note')})`),
    index('resources_url_index').on(table.url),
  ],
);

export const evaluations = sqliteTable(
  'evaluations',
  {
    resourceId: integer('resource_id')
      .primaryKey()
      .references(() => resources.id, { onDelete: 'cascade' }),
    reviewDate: text('review_date').notNull(),
    verdict: text('verdict').notNull(),
    prerequisites: text('prerequisites').notNull(),
    overlap: text('overlap').notNull(),
    costTime: text('cost_time').notNull(),
    inspected: text('inspected').notNull(),
    notInspected: text('not_inspected').notNull(),
    revisit: text('revisit'),
  },
  (table) => [
    check('evaluations_verdict_length', sql`length(${table.verdict}) <= 280`),
    check('evaluations_prerequisites_length', sql`length(${table.prerequisites}) <= 280`),
    check('evaluations_overlap_length', sql`length(${table.overlap}) <= 280`),
    check('evaluations_cost_time_length', sql`length(${table.costTime}) <= 280`),
    check('evaluations_not_inspected_length', sql`length(${table.notInspected}) <= 280`),
    check(
      'evaluations_revisit_length',
      sql`${table.revisit} is null or length(${table.revisit}) <= 280`,
    ),
    check(
      'evaluations_inspected_shape',
      sql`json_valid(${table.inspected}) and json_type(${table.inspected}) = 'array' and json_array_length(${table.inspected}) <= 5`,
    ),
  ],
);

export const topics = sqliteTable(
  'topics',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    parentId: integer('parent_id').references((): AnySQLiteColumn => topics.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    proficiency: text('proficiency'),
    revision: revision(),
  },
  (table) => [
    check('topics_name_length', sql`length(trim(${table.name})) between 1 and 100`),
    check('topics_name_single_line', singleLine('name')),
    check(
      'topics_proficiency',
      sql`${table.proficiency} is null or ${table.proficiency} in ('none', 'beginner', 'intermediate', 'advanced', 'expert')`,
    ),
    uniqueIndex('topics_parent_name_unique').on(
      sql`coalesce(${table.parentId}, 0)`,
      sql`${table.name} COLLATE NOCASE`,
    ),
  ],
);

export const commitmentGoals = sqliteTable(
  'commitment_goals',
  {
    commitmentId: integer('commitment_id')
      .notNull()
      .references(() => commitments.id, { onDelete: 'cascade' }),
    goalId: integer('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.commitmentId, table.goalId] })],
);

export const commitmentPeriods = sqliteTable(
  'commitment_periods',
  {
    commitmentId: integer('commitment_id')
      .notNull()
      .references(() => commitments.id, { onDelete: 'cascade' }),
    periodId: integer('period_id')
      .notNull()
      .references(() => periods.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.commitmentId, table.periodId] })],
);

export const commitmentTopics = sqliteTable(
  'commitment_topics',
  {
    commitmentId: integer('commitment_id')
      .notNull()
      .references(() => commitments.id, { onDelete: 'cascade' }),
    topicId: integer('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.commitmentId, table.topicId] })],
);

export const commitmentResources = sqliteTable(
  'commitment_resources',
  {
    commitmentId: integer('commitment_id')
      .notNull()
      .references(() => commitments.id, { onDelete: 'cascade' }),
    resourceId: integer('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.commitmentId, table.resourceId] }),
    check('commitment_resources_role', sql`${table.role} in ('main', 'supporting')`),
    uniqueIndex('commitment_resources_one_main')
      .on(table.commitmentId)
      .where(sql`${table.role} = 'main'`),
  ],
);

export const appMeta = sqliteTable(
  'app_meta',
  {
    id: integer('id').primaryKey(),
    datasetId: text('dataset_id').notNull(),
    tokenKey: text('token_key').notNull(),
  },
  (table) => [check('app_meta_singleton', sql`${table.id} = 1`)],
);

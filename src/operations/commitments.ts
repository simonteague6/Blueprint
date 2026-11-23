import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import {
  commitmentGoals,
  commitmentPeriods,
  commitmentResources,
  commitmentTopics,
  commitments,
  goals,
  periods,
  resources,
  topics,
} from '../db/schema.js';
import type { Today } from '../shared/today.js';
import {
  idInputSchema,
  markRefCreated,
  requestIdOf,
  resolveIdInput,
  type IdInput,
  type IdKind,
  type RefTable,
} from './ids.js';
import {
  loadCommitmentLinks,
  writeCommitmentLinks,
  type CommitmentLinkData,
} from './commitment-links.js';
import {
  bumpCommitmentRevision,
  bumpGoalRevision,
  bumpPeriodRevision,
  bumpResourceRevision,
  bumpTopicRevision,
  type BumpedRevisions,
} from './revisions.js';
import { paginate } from './cursor.js';
import { noticeOf } from './notices.js';
import {
  coveredRevisions,
  signReadToken,
  type Coverage,
  type ReadTokenContext,
} from './read-token.js';
import {
  writeError,
  COMMITMENT_STATES,
  COMMITMENT_TYPES,
  COMMITMENT_WORKLOADS,
  type AppliedChange,
  type CommitmentFields,
  type CommitmentItem,
  type CommitmentState,
  type CommitmentSummary,
  type CommitmentType,
  type ErrorCode,
  type ListResult,
  type ReadResult,
  type WriteError,
} from './types.js';

export type CommitmentsDatabase = BetterSQLite3Database;

const COMMITMENT_ID = /^commitment_([1-9]\d*)$/;
const GOAL_ID = /^goal_([1-9]\d*)$/;
const PERIOD_ID = /^period_([1-9]\d*)$/;
const RESOURCE_ID = /^resource_([1-9]\d*)$/;
const TOPIC_ID = /^topic_([1-9]\d*)$/;

const isSingleLine = (value: string) => !value.includes('\n') && !value.includes('\r');

function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= daysInMonth;
}

const title = z
  .string()
  .min(1, 'title is required')
  .max(140, 'title must be at most 140 characters')
  .refine(isSingleLine, 'title must be a single line');

const optionalText = (field: string, max: number) =>
  z
    .string()
    .max(max, `${field} must be at most ${max} characters`)
    .refine(isSingleLine, `${field} must be a single line`)
    .nullish();

const calendarDate = (field: string) =>
  z.string().refine(isCalendarDate, `${field} must be a real date in YYYY-MM-DD form`).nullish();

const type = z.enum(COMMITMENT_TYPES, 'type must be a valid commitment type');
const state = z.enum(COMMITMENT_STATES, 'state must be a valid commitment state');
const workload = z.enum(COMMITMENT_WORKLOADS, 'workload must be light, medium, or heavy').nullish();

const linkIds = (kind: IdKind, field: string) =>
  z.array(idInputSchema(kind, `${field} must contain ${kind} IDs such as ${kind}_1`));

const commitmentLinkFields = {
  goal_ids: linkIds('goal', 'goal_ids').optional(),
  period_ids: linkIds('period', 'period_ids').optional(),
  topic_ids: linkIds('topic', 'topic_ids').optional(),
  main_resource_id: idInputSchema(
    'resource',
    'main_resource_id must be a resource ID such as resource_1',
  )
    .nullable()
    .optional(),
  supporting_resource_ids: linkIds('resource', 'supporting_resource_ids').optional(),
};

const commitmentFields = z
  .object({
    title,
    type,
    state,
    scope: optionalText('scope', 280),
    resume_note: optionalText('resume_note', 280),
    workload,
    started_date: calendarDate('started_date'),
    finished_date: calendarDate('finished_date'),
    course_code: optionalText('course_code', 16),
    credits: z
      .number()
      .int('credits must be an integer number of hundredths')
      .min(0, 'credits must be from 0 to 9900')
      .max(9900, 'credits must be from 0 to 9900')
      .nullish(),
    ...commitmentLinkFields,
  })
  .strict();

const createCommitmentData = commitmentFields.partial({ state: true });

const createCommitmentChange = z
  .object({
    op: z.literal('create_commitment'),
    ref: z.string().min(1, 'ref must be a non-empty string').optional(),
    data: createCommitmentData,
  })
  .strict();

const updateCommitmentChange = z
  .object({
    op: z.literal('update_commitment'),
    id: idInputSchema('commitment'),
    data: commitmentFields.partial(),
  })
  .strict();

const deleteCommitmentChange = z
  .object({
    op: z.literal('delete_commitment'),
    id: idInputSchema('commitment'),
  })
  .strict();

const listCommitmentsRequest = z
  .object({
    query: z.string().optional(),
    state: state.optional(),
    type: type.optional(),
    goal_id: z.string().regex(GOAL_ID, 'goal_id must be a goal ID such as goal_1').optional(),
    period_id: z
      .string()
      .regex(PERIOD_ID, 'period_id must be a period ID such as period_1')
      .optional(),
    resource_id: z
      .string()
      .regex(RESOURCE_ID, 'resource_id must be a resource ID such as resource_1')
      .optional(),
    topic_id: z.string().regex(TOPIC_ID, 'topic_id must be a topic ID such as topic_1').optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .strict();

export type RawCommitmentChange =
  | { op: 'create_commitment'; ref?: string; data: z.infer<typeof createCommitmentData> }
  | {
      op: 'update_commitment';
      id: IdInput;
      data: Partial<z.infer<typeof commitmentFields>>;
    }
  | { op: 'delete_commitment'; id: IdInput };

export type CreateCommitmentData = Omit<
  z.infer<typeof createCommitmentData>,
  'goal_ids' | 'period_ids' | 'topic_ids' | 'main_resource_id' | 'supporting_resource_ids'
> &
  CommitmentLinkData;

export type UpdateCommitmentData = Partial<CommitmentFields> & CommitmentLinkData;

export type ParsedCommitmentChange =
  | { op: 'create_commitment'; ref?: string; requestId?: number; data: CreateCommitmentData }
  | { op: 'update_commitment'; commitmentId: number; data: UpdateCommitmentData }
  | { op: 'delete_commitment'; commitmentId: number };

/** The values a state/date/type rule depends on, before or after a change. */
export interface CommitmentEffective {
  state: CommitmentState;
  type: CommitmentType;
  startedDate: string | null;
  finishedDate: string | null;
  courseCode: string | null;
  credits: number | null;
}

export interface CommitmentSnapshot extends CommitmentEffective {
  revision: number;
}

export function isCommitmentOp(op: unknown): boolean {
  return op === 'create_commitment' || op === 'update_commitment' || op === 'delete_commitment';
}

export function parseCommitmentChange(
  change: unknown,
  index: number,
): { change: RawCommitmentChange } | { error: WriteError } {
  const op = (change as { op?: unknown }).op;
  if (op === 'create_commitment') {
    const result = createCommitmentChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return {
      change: {
        op: 'create_commitment',
        ...(result.data.ref === undefined ? {} : { ref: result.data.ref }),
        data: result.data.data,
      },
    };
  }
  if (op === 'update_commitment') {
    const result = updateCommitmentChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return {
      change: { op: 'update_commitment', id: result.data.id, data: result.data.data },
    };
  }
  const result = deleteCommitmentChange.safeParse(change);
  if (!result.success) return invalid(result.error.issues[0]?.message, index);
  return { change: { op: 'delete_commitment', id: result.data.id } };
}

/** Resolves request-local references and writes every ID as its numeric placeholder. */
export function resolveCommitmentChange(
  change: RawCommitmentChange,
  index: number,
  refs: RefTable,
): { change: ParsedCommitmentChange } | { error: WriteError } {
  if (change.op === 'create_commitment') {
    const links = resolveLinkInputs(change.data, refs, index);
    if ('error' in links) return links;
    const {
      goal_ids: _goals,
      period_ids: _periods,
      topic_ids: _topics,
      main_resource_id: _main,
      supporting_resource_ids: _supporting,
      ...fields
    } = change.data;
    const requestId = requestIdOf(refs, change.ref);
    markRefCreated(refs, change.ref);
    return {
      change: {
        op: 'create_commitment',
        ...(change.ref === undefined ? {} : { ref: change.ref }),
        ...(requestId === undefined ? {} : { requestId }),
        data: { ...fields, ...links.data },
      },
    };
  }
  if (change.op === 'update_commitment') {
    const target = resolveIdInput(refs, change.id, 'commitment', index);
    if ('error' in target) return target;
    const links = resolveLinkInputs(change.data, refs, index);
    if ('error' in links) return links;
    const {
      goal_ids: _goals,
      period_ids: _periods,
      topic_ids: _topics,
      main_resource_id: _main,
      supporting_resource_ids: _supporting,
      ...fields
    } = change.data;
    return {
      change: {
        op: 'update_commitment',
        commitmentId: target.id,
        data: { ...fields, ...links.data },
      },
    };
  }
  const target = resolveIdInput(refs, change.id, 'commitment', index);
  if ('error' in target) return target;
  return { change: { op: 'delete_commitment', commitmentId: target.id } };
}

function resolveLinkInputs(
  data: {
    goal_ids?: IdInput[];
    period_ids?: IdInput[];
    topic_ids?: IdInput[];
    main_resource_id?: IdInput | null;
    supporting_resource_ids?: IdInput[];
  },
  refs: RefTable,
  index: number,
): { data: CommitmentLinkData } | { error: WriteError } {
  const resolved: CommitmentLinkData = {};
  for (const [field, kind] of [
    ['goal_ids', 'goal'],
    ['period_ids', 'period'],
    ['topic_ids', 'topic'],
    ['supporting_resource_ids', 'resource'],
  ] as const) {
    const inputs = data[field];
    if (inputs === undefined) continue;
    const ids: number[] = [];
    for (const input of inputs) {
      const target = resolveIdInput(refs, input, kind, index);
      if ('error' in target) return target;
      ids.push(target.id);
    }
    if (new Set(ids).size !== ids.length) {
      return {
        error: writeError(index, 'VALIDATION_ERROR', `${field} must not contain duplicate IDs.`),
      };
    }
    resolved[field] = ids;
  }
  if (data.main_resource_id !== undefined) {
    if (data.main_resource_id === null) {
      resolved.main_resource_id = null;
    } else {
      const target = resolveIdInput(refs, data.main_resource_id, 'resource', index);
      if ('error' in target) return target;
      resolved.main_resource_id = target.id;
    }
  }
  if (
    resolved.main_resource_id !== null &&
    resolved.main_resource_id !== undefined &&
    resolved.supporting_resource_ids?.includes(resolved.main_resource_id)
  ) {
    return {
      error: writeError(
        index,
        'VALIDATION_ERROR',
        'main_resource_id must not also appear in supporting_resource_ids.',
      ),
    };
  }
  return { data: resolved };
}

/** The effective values a creation would store. */
export function commitmentCreateValues(data: CreateCommitmentData): CommitmentEffective {
  return {
    state: data.state ?? 'planned',
    type: data.type,
    startedDate: data.started_date ?? null,
    finishedDate: data.finished_date ?? null,
    courseCode: data.course_code ?? null,
    credits: data.credits ?? null,
  };
}

/** Applies one update's supplied fields over the values already in effect. */
export function nextCommitmentEffective(
  current: CommitmentEffective,
  data: Partial<CommitmentFields>,
): CommitmentEffective {
  return {
    state: data.state ?? current.state,
    type: data.type ?? current.type,
    startedDate: data.started_date !== undefined ? data.started_date : current.startedDate,
    finishedDate: data.finished_date !== undefined ? data.finished_date : current.finishedDate,
    courseCode: data.course_code !== undefined ? data.course_code : current.courseCode,
    credits: data.credits !== undefined ? data.credits : current.credits,
  };
}

/**
 * Checks the couplings the database also holds. Leaving completed or dropped
 * with a stored finished date is a CONFLICT, never an automatic clear.
 */
export function checkCommitmentRules(
  effective: CommitmentEffective,
  index: number,
  finishedDateCode: ErrorCode,
): WriteError | undefined {
  if (
    effective.finishedDate !== null &&
    effective.state !== 'completed' &&
    effective.state !== 'dropped'
  ) {
    return writeError(
      index,
      finishedDateCode,
      'finished_date is only valid while completed or dropped. Clear it in the same change.',
    );
  }
  if (
    effective.type !== 'university_course' &&
    (effective.courseCode !== null || effective.credits !== null)
  ) {
    return writeError(
      index,
      'VALIDATION_ERROR',
      'course_code and credits are only valid on university courses.',
    );
  }
  if (
    effective.startedDate !== null &&
    effective.finishedDate !== null &&
    effective.startedDate > effective.finishedDate
  ) {
    return writeError(index, 'VALIDATION_ERROR', 'started_date must not be after finished_date.');
  }
  return undefined;
}

/** Summaries for one page, with a token covering exactly the shown commitments. */
export function listCommitments(
  db: CommitmentsDatabase,
  context: ReadTokenContext,
  request: unknown,
): ListResult<CommitmentSummary> {
  const parsed = listCommitmentsRequest.safeParse(request === undefined ? {} : request);
  if (!parsed.success) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid list request.',
      },
    };
  }

  const {
    query,
    state: stateFilter,
    type: typeFilter,
    goal_id: goalFilter,
    period_id: periodFilter,
    resource_id: resourceFilter,
    topic_id: topicFilter,
  } = parsed.data;
  const rows = db
    .select({
      id: commitments.id,
      title: commitments.title,
      type: commitments.type,
      state: commitments.state,
      revision: commitments.revision,
    })
    .from(commitments)
    .all();

  const linkedTo = (filter: string | undefined, kind: 'goal' | 'period' | 'resource' | 'topic') => {
    if (filter === undefined) return undefined;
    const id = numericIdOf(filter);
    switch (kind) {
      case 'goal':
        return new Set(
          db
            .select({ id: commitmentGoals.commitmentId })
            .from(commitmentGoals)
            .where(eq(commitmentGoals.goalId, id))
            .all()
            .map((row) => row.id),
        );
      case 'period':
        return new Set(
          db
            .select({ id: commitmentPeriods.commitmentId })
            .from(commitmentPeriods)
            .where(eq(commitmentPeriods.periodId, id))
            .all()
            .map((row) => row.id),
        );
      case 'resource':
        return new Set(
          db
            .select({ id: commitmentResources.commitmentId })
            .from(commitmentResources)
            .where(eq(commitmentResources.resourceId, id))
            .all()
            .map((row) => row.id),
        );
      case 'topic':
        return new Set(
          db
            .select({ id: commitmentTopics.commitmentId })
            .from(commitmentTopics)
            .where(eq(commitmentTopics.topicId, id))
            .all()
            .map((row) => row.id),
        );
    }
  };

  const goalMatches = linkedTo(goalFilter, 'goal');
  const periodMatches = linkedTo(periodFilter, 'period');
  const resourceMatches = linkedTo(resourceFilter, 'resource');
  const topicMatches = linkedTo(topicFilter, 'topic');

  const matches = rows.filter(
    (row) =>
      (query === undefined || row.title.toLowerCase().includes(query.toLowerCase())) &&
      (stateFilter === undefined || row.state === stateFilter) &&
      (typeFilter === undefined || row.type === typeFilter) &&
      (goalMatches === undefined || goalMatches.has(row.id)) &&
      (periodMatches === undefined || periodMatches.has(row.id)) &&
      (resourceMatches === undefined || resourceMatches.has(row.id)) &&
      (topicMatches === undefined || topicMatches.has(row.id)),
  );

  const page = paginate(matches, {
    collection: 'commitment',
    query: {
      query,
      state: stateFilter,
      type: typeFilter,
      goal_id: goalFilter,
      period_id: periodFilter,
      resource_id: resourceFilter,
      topic_id: topicFilter,
    },
    limit: parsed.data.limit,
    cursor: parsed.data.cursor,
  });
  if ('error' in page) return page;

  return {
    items: page.items.map((row) => ({
      id: formatCommitmentId(row.id),
      title: row.title,
      type: row.type as CommitmentType,
      state: row.state as CommitmentState,
    })),
    read_token: signReadToken(
      context,
      page.items.map((row) => ({
        kind: 'commitment',
        id: formatCommitmentId(row.id),
        revision: row.revision,
      })),
    ),
    next_cursor: page.next_cursor,
  };
}

/** One commitment's own fields, its short linked references, gathered notices, and a token. */
export function getCommitment(
  db: CommitmentsDatabase,
  context: ReadTokenContext,
  id: unknown,
  today: Today,
): ReadResult<CommitmentItem> {
  const commitmentId = typeof id === 'string' ? parseCommitmentId(id) : undefined;
  if (commitmentId === undefined) return commitmentNotFound();

  const row = db.select().from(commitments).where(eq(commitments.id, commitmentId)).get();
  if (!row) return commitmentNotFound();
  const localToday = today();

  const linkedGoals = db
    .select({ id: goals.id, title: goals.title, revision: goals.revision })
    .from(commitmentGoals)
    .innerJoin(goals, eq(commitmentGoals.goalId, goals.id))
    .where(eq(commitmentGoals.commitmentId, commitmentId))
    .orderBy(goals.id)
    .all();
  const linkedPeriods = db
    .select({
      id: periods.id,
      name: periods.name,
      startDate: periods.startDate,
      endDate: periods.endDate,
      revision: periods.revision,
    })
    .from(commitmentPeriods)
    .innerJoin(periods, eq(commitmentPeriods.periodId, periods.id))
    .where(eq(commitmentPeriods.commitmentId, commitmentId))
    .orderBy(periods.id)
    .all();
  const linkedTopics = db
    .select({ id: topics.id, name: topics.name, revision: topics.revision })
    .from(commitmentTopics)
    .innerJoin(topics, eq(commitmentTopics.topicId, topics.id))
    .where(eq(commitmentTopics.commitmentId, commitmentId))
    .orderBy(topics.id)
    .all();
  const linkedResources = db
    .select({
      id: resources.id,
      title: resources.title,
      role: commitmentResources.role,
      revision: resources.revision,
    })
    .from(commitmentResources)
    .innerJoin(resources, eq(commitmentResources.resourceId, resources.id))
    .where(eq(commitmentResources.commitmentId, commitmentId))
    .orderBy(resources.id)
    .all();

  const item: CommitmentItem = {
    id: formatCommitmentId(row.id),
    title: row.title,
    type: row.type as CommitmentType,
    state: row.state as CommitmentState,
    scope: row.scope,
    resume_note: row.resumeNote,
    workload: row.workload as CommitmentFields['workload'],
    started_date: row.startedDate,
    finished_date: row.finishedDate,
    course_code: row.courseCode,
    credits: row.credits,
    goals: linkedGoals.map((goal) => ({ id: formatGoalId(goal.id), title: goal.title })),
    periods: linkedPeriods.map((period) => ({
      id: formatPeriodId(period.id),
      name: period.name,
    })),
    topics: linkedTopics.map((topic) => ({ id: formatTopicId(topic.id), name: topic.name })),
    resources: linkedResources.map((resource) => ({
      id: formatResourceId(resource.id),
      title: resource.title,
      role: resource.role as 'main' | 'supporting',
    })),
    notices: linkedPeriods.flatMap((period) => {
      const type = noticeOf(
        row.state as CommitmentState,
        { startDate: period.startDate, endDate: period.endDate },
        localToday,
      );
      return type === null
        ? []
        : [{ type, period: { id: formatPeriodId(period.id), name: period.name } }];
    }),
  };
  return {
    item,
    read_token: signReadToken(context, [
      { kind: 'commitment', id: item.id, revision: row.revision },
      ...linkedGoals.map((goal) => ({
        kind: 'goal',
        id: formatGoalId(goal.id),
        revision: goal.revision,
      })),
      ...linkedPeriods.map((period) => ({
        kind: 'period',
        id: formatPeriodId(period.id),
        revision: period.revision,
      })),
      ...linkedTopics.map((topic) => ({
        kind: 'topic',
        id: formatTopicId(topic.id),
        revision: topic.revision,
      })),
      ...linkedResources.map((resource) => ({
        kind: 'resource',
        id: formatResourceId(resource.id),
        revision: resource.revision,
      })),
    ]),
  };
}

/** The commitment's pre-write values and revision, or null when it does not exist. */
export function commitmentSnapshot(
  db: CommitmentsDatabase,
  commitmentId: number,
): CommitmentSnapshot | null {
  return (db
    .select({
      revision: commitments.revision,
      state: commitments.state,
      type: commitments.type,
      startedDate: commitments.startedDate,
      finishedDate: commitments.finishedDate,
      courseCode: commitments.courseCode,
      credits: commitments.credits,
    })
    .from(commitments)
    .where(eq(commitments.id, commitmentId))
    .get() ?? null) as CommitmentSnapshot | null;
}

export function checkCommitmentFreshness(
  coverage: Coverage,
  commitmentId: number,
  revision: number,
  index: number,
): WriteError | undefined {
  const covered = coveredRevisions(coverage, 'commitment', formatCommitmentId(commitmentId));
  if (!covered) {
    return writeError(index, 'READ_REQUIRED', 'Read the commitment before changing it.');
  }
  if (!covered.has(revision)) {
    return writeError(
      index,
      'STALE_READ',
      'The commitment changed since it was read. Read it again before retrying.',
    );
  }
  return undefined;
}

export function applyCreateCommitment(
  db: CommitmentsDatabase,
  change: Extract<ParsedCommitmentChange, { op: 'create_commitment' }>,
  index: number,
  resolve: (id: number) => number,
  bumped: BumpedRevisions,
): { result: AppliedChange } | { error: WriteError } {
  const data = change.data;
  const row = db
    .insert(commitments)
    .values({
      title: data.title,
      type: data.type,
      state: data.state ?? 'planned',
      scope: data.scope ?? null,
      resumeNote: data.resume_note ?? null,
      workload: data.workload ?? null,
      startedDate: data.started_date ?? null,
      finishedDate: data.finished_date ?? null,
      courseCode: data.course_code ?? null,
      credits: data.credits ?? null,
    })
    .returning({ id: commitments.id })
    .get();
  const links = writeCommitmentLinks(db, row.id, data, resolve, index, bumped);
  if ('error' in links) return links;
  return {
    result: {
      change_index: index,
      ...(change.ref === undefined ? {} : { ref: change.ref }),
      id: formatCommitmentId(row.id),
    },
  };
}

export function applyUpdateCommitment(
  db: CommitmentsDatabase,
  change: Extract<ParsedCommitmentChange, { op: 'update_commitment' }>,
  index: number,
  resolve: (id: number) => number,
  bumped: BumpedRevisions,
): { error: WriteError } | undefined {
  const values: {
    title?: string;
    type?: string;
    state?: string;
    scope?: string | null;
    resumeNote?: string | null;
    workload?: string | null;
    startedDate?: string | null;
    finishedDate?: string | null;
    courseCode?: string | null;
    credits?: number | null;
  } = {};
  const data = change.data;
  if (data.title !== undefined) values.title = data.title;
  if (data.type !== undefined) values.type = data.type;
  if (data.state !== undefined) values.state = data.state;
  if (data.scope !== undefined) values.scope = data.scope;
  if (data.resume_note !== undefined) values.resumeNote = data.resume_note;
  if (data.workload !== undefined) values.workload = data.workload;
  if (data.started_date !== undefined) values.startedDate = data.started_date;
  if (data.finished_date !== undefined) values.finishedDate = data.finished_date;
  if (data.course_code !== undefined) values.courseCode = data.course_code;
  if (data.credits !== undefined) values.credits = data.credits;

  const fieldsChanged = Object.keys(values).length > 0;
  const links = writeCommitmentLinks(db, change.commitmentId, data, resolve, index, bumped);
  if ('error' in links) return links;
  if (fieldsChanged) {
    db.update(commitments).set(values).where(eq(commitments.id, change.commitmentId)).run();
  }
  if (fieldsChanged || links.changed) {
    bumpCommitmentRevision(db, change.commitmentId, bumped);
  }
  return undefined;
}

export function applyDeleteCommitment(
  db: CommitmentsDatabase,
  change: Extract<ParsedCommitmentChange, { op: 'delete_commitment' }>,
  bumped: BumpedRevisions,
): void {
  const links = loadCommitmentLinks(db, change.commitmentId);
  db.delete(commitments).where(eq(commitments.id, change.commitmentId)).run();
  for (const id of links.goals) bumpGoalRevision(db, id, bumped);
  for (const id of links.periods) bumpPeriodRevision(db, id, bumped);
  for (const id of links.topics) bumpTopicRevision(db, id, bumped);
  for (const id of links.resources.keys()) bumpResourceRevision(db, id, bumped);
}

export function commitmentNotFound(): { error: { code: 'NOT_FOUND'; message: string } } {
  return { error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' } };
}

function formatCommitmentId(id: number): string {
  return `commitment_${id}`;
}

function formatGoalId(id: number): string {
  return `goal_${id}`;
}

function formatPeriodId(id: number): string {
  return `period_${id}`;
}

function formatResourceId(id: number): string {
  return `resource_${id}`;
}

function formatTopicId(id: number): string {
  return `topic_${id}`;
}

function numericIdOf(id: string): number {
  return Number(id.slice(id.indexOf('_') + 1));
}

function parseCommitmentId(id: string): number | undefined {
  const match = COMMITMENT_ID.exec(id);
  return match ? Number(match[1]) : undefined;
}

function invalid(message: string | undefined, index: number) {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid commitment change.') };
}

import { eq, sql, type SQL } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { commitments } from '../db/schema.js';
import { paginate } from './cursor.js';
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
    id: z.string().regex(COMMITMENT_ID, 'id must be a commitment ID such as commitment_1'),
    data: commitmentFields.partial(),
  })
  .strict();

const deleteCommitmentChange = z
  .object({
    op: z.literal('delete_commitment'),
    id: z.string().regex(COMMITMENT_ID, 'id must be a commitment ID such as commitment_1'),
  })
  .strict();

const listCommitmentsRequest = z
  .object({
    query: z.string().optional(),
    state: state.optional(),
    type: type.optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .strict();

export type CreateCommitmentData = z.infer<typeof createCommitmentData>;

export type ParsedCommitmentChange =
  | { op: 'create_commitment'; ref?: string; data: CreateCommitmentData }
  | { op: 'update_commitment'; id: string; commitmentId: number; data: Partial<CommitmentFields> }
  | { op: 'delete_commitment'; id: string; commitmentId: number };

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
): { change: ParsedCommitmentChange } | { error: WriteError } {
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
      change: {
        op: 'update_commitment',
        id: result.data.id,
        commitmentId: commitmentIdOf(result.data.id),
        data: result.data.data,
      },
    };
  }
  const result = deleteCommitmentChange.safeParse(change);
  if (!result.success) return invalid(result.error.issues[0]?.message, index);
  return {
    change: {
      op: 'delete_commitment',
      id: result.data.id,
      commitmentId: commitmentIdOf(result.data.id),
    },
  };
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

  const { query, state: stateFilter, type: typeFilter } = parsed.data;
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
  const matches = rows.filter(
    (row) =>
      (query === undefined || row.title.toLowerCase().includes(query.toLowerCase())) &&
      (stateFilter === undefined || row.state === stateFilter) &&
      (typeFilter === undefined || row.type === typeFilter),
  );

  const page = paginate(matches, {
    collection: 'commitment',
    query: { query, state: stateFilter, type: typeFilter },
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

/** One commitment's own fields, its short linked references, and a covering token. */
export function getCommitment(
  db: CommitmentsDatabase,
  context: ReadTokenContext,
  id: unknown,
): ReadResult<CommitmentItem> {
  const commitmentId = typeof id === 'string' ? parseCommitmentId(id) : undefined;
  if (commitmentId === undefined) return commitmentNotFound();

  const row = db.select().from(commitments).where(eq(commitments.id, commitmentId)).get();
  if (!row) return commitmentNotFound();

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
    goals: [],
    periods: [],
    topics: [],
    resources: [],
  };
  return {
    item,
    read_token: signReadToken(context, [
      { kind: 'commitment', id: item.id, revision: row.revision },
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
): AppliedChange {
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
  return {
    change_index: index,
    ...(change.ref === undefined ? {} : { ref: change.ref }),
    id: formatCommitmentId(row.id),
  };
}

export function applyUpdateCommitment(
  db: CommitmentsDatabase,
  change: Extract<ParsedCommitmentChange, { op: 'update_commitment' }>,
  bumpRevision: boolean,
): void {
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
    revision?: number | SQL;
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
  if (bumpRevision) values.revision = sql`${commitments.revision} + 1`;
  if (Object.keys(values).length === 0) return;

  db.update(commitments).set(values).where(eq(commitments.id, change.commitmentId)).run();
}

export function applyDeleteCommitment(
  db: CommitmentsDatabase,
  change: Extract<ParsedCommitmentChange, { op: 'delete_commitment' }>,
): void {
  db.delete(commitments).where(eq(commitments.id, change.commitmentId)).run();
}

export function commitmentNotFound(): { error: { code: 'NOT_FOUND'; message: string } } {
  return { error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' } };
}

function commitmentIdOf(id: string): number {
  const match = COMMITMENT_ID.exec(id);
  if (!match) throw new Error(`Invalid commitment ID: ${id}`);
  return Number(match[1]);
}

function formatCommitmentId(id: number): string {
  return `commitment_${id}`;
}

function parseCommitmentId(id: string): number | undefined {
  const match = COMMITMENT_ID.exec(id);
  return match ? Number(match[1]) : undefined;
}

function invalid(message: string | undefined, index: number) {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid commitment change.') };
}

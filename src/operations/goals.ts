import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { commitmentGoals, commitments, goals } from '../db/schema.js';
import {
  idInputSchema,
  markRefCreated,
  requestIdOf,
  resolveIdInput,
  type IdInput,
  type RefTable,
} from './ids.js';
import { bumpCommitmentRevision, bumpGoalRevision, type BumpedRevisions } from './revisions.js';
import { paginate } from './cursor.js';
import {
  coveredRevisions,
  signReadToken,
  type Coverage,
  type ReadTokenContext,
} from './read-token.js';
import {
  writeError,
  type AppliedChange,
  type GoalFields,
  type GoalItem,
  type GoalSummary,
  type ListResult,
  type ReadResult,
  type WriteError,
} from './types.js';

export type GoalsDatabase = BetterSQLite3Database;

const GOAL_ID = /^goal_([1-9]\d*)$/;

const isSingleLine = (value: string) => !value.includes('\n') && !value.includes('\r');

const title = z
  .string()
  .min(1, 'title is required')
  .max(140, 'title must be at most 140 characters')
  .refine(isSingleLine, 'title must be a single line');

const smartComponent = (field: string) =>
  z
    .string()
    .max(280, `${field} must be at most 280 characters`)
    .refine(isSingleLine, `${field} must be a single line`);

const goalFields = z
  .object({
    title,
    specific: smartComponent('specific'),
    measurable: smartComponent('measurable'),
    achievable: smartComponent('achievable'),
    relevant: smartComponent('relevant'),
    target_timeframe: smartComponent('target_timeframe'),
  })
  .strict();

const createGoalChange = z
  .object({
    op: z.literal('create_goal'),
    ref: z.string().min(1, 'ref must be a non-empty string').optional(),
    data: goalFields,
  })
  .strict();

const updateGoalChange = z
  .object({
    op: z.literal('update_goal'),
    id: idInputSchema('goal'),
    data: goalFields.partial(),
  })
  .strict();

const deleteGoalChange = z
  .object({
    op: z.literal('delete_goal'),
    id: idInputSchema('goal'),
  })
  .strict();

const listGoalsRequest = z
  .object({
    query: z.string().optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .strict();

export type RawGoalChange =
  | { op: 'create_goal'; ref?: string; data: GoalFields }
  | { op: 'update_goal'; id: IdInput; data: Partial<GoalFields> }
  | { op: 'delete_goal'; id: IdInput };

export type ParsedGoalChange =
  | { op: 'create_goal'; ref?: string; requestId?: number; data: GoalFields }
  | { op: 'update_goal'; goalId: number; data: Partial<GoalFields> }
  | { op: 'delete_goal'; goalId: number };

export function isGoalOp(op: unknown): boolean {
  return op === 'create_goal' || op === 'update_goal' || op === 'delete_goal';
}

export function parseGoalChange(
  change: unknown,
  index: number,
): { change: RawGoalChange } | { error: WriteError } {
  const op = (change as { op?: unknown }).op;
  if (op === 'create_goal') {
    const result = createGoalChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return {
      change: {
        op: 'create_goal',
        ...(result.data.ref === undefined ? {} : { ref: result.data.ref }),
        data: result.data.data,
      },
    };
  }
  if (op === 'update_goal') {
    const result = updateGoalChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return { change: { op: 'update_goal', id: result.data.id, data: result.data.data } };
  }
  const result = deleteGoalChange.safeParse(change);
  if (!result.success) return invalid(result.error.issues[0]?.message, index);
  return { change: { op: 'delete_goal', id: result.data.id } };
}

/** Resolves request-local references and writes every ID as its numeric placeholder. */
export function resolveGoalChange(
  change: RawGoalChange,
  index: number,
  refs: RefTable,
): { change: ParsedGoalChange } | { error: WriteError } {
  if (change.op === 'create_goal') {
    const requestId = requestIdOf(refs, change.ref);
    markRefCreated(refs, change.ref);
    return {
      change: {
        op: 'create_goal',
        ...(change.ref === undefined ? {} : { ref: change.ref }),
        ...(requestId === undefined ? {} : { requestId }),
        data: change.data,
      },
    };
  }
  const target = resolveIdInput(refs, change.id, 'goal', index);
  if ('error' in target) return target;
  if (change.op === 'update_goal') {
    return { change: { op: 'update_goal', goalId: target.id, data: change.data } };
  }
  return { change: { op: 'delete_goal', goalId: target.id } };
}

/** Summaries for one page, with a token covering exactly the shown goals. */
export function listGoals(
  db: GoalsDatabase,
  context: ReadTokenContext,
  request: unknown,
): ListResult<GoalSummary> {
  const parsed = listGoalsRequest.safeParse(request === undefined ? {} : request);
  if (!parsed.success) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid list request.',
      },
    };
  }

  const search = parsed.data.query;
  const filters = search === undefined ? {} : { query: search };
  const rows = db
    .select({ id: goals.id, title: goals.title, revision: goals.revision })
    .from(goals)
    .all();
  const matches =
    search === undefined
      ? rows
      : rows.filter((row) => row.title.toLowerCase().includes(search.toLowerCase()));

  const page = paginate(matches, {
    collection: 'goal',
    query: filters,
    limit: parsed.data.limit,
    cursor: parsed.data.cursor,
  });
  if ('error' in page) return page;

  return {
    items: page.items.map((row) => ({ id: formatGoalId(row.id), title: row.title })),
    read_token: signReadToken(
      context,
      page.items.map((row) => ({
        kind: 'goal',
        id: formatGoalId(row.id),
        revision: row.revision,
      })),
    ),
    next_cursor: page.next_cursor,
  };
}

/** One goal's own fields, its short linked references, and a token covering it. */
export function getGoal(
  db: GoalsDatabase,
  context: ReadTokenContext,
  id: unknown,
): ReadResult<GoalItem> {
  const goalId = typeof id === 'string' ? parseGoalId(id) : undefined;
  if (goalId === undefined) return goalNotFound();

  const row = db.select().from(goals).where(eq(goals.id, goalId)).get();
  if (!row) return goalNotFound();

  const linked = db
    .select({ id: commitments.id, title: commitments.title, revision: commitments.revision })
    .from(commitmentGoals)
    .innerJoin(commitments, eq(commitmentGoals.commitmentId, commitments.id))
    .where(eq(commitmentGoals.goalId, goalId))
    .orderBy(commitments.id)
    .all();

  const item: GoalItem = {
    id: formatGoalId(row.id),
    title: row.title,
    specific: row.specific,
    measurable: row.measurable,
    achievable: row.achievable,
    relevant: row.relevant,
    target_timeframe: row.targetTimeframe,
    commitments: linked.map((commitment) => ({
      id: `commitment_${commitment.id}`,
      title: commitment.title,
    })),
  };
  return {
    item,
    read_token: signReadToken(context, [
      { kind: 'goal', id: item.id, revision: row.revision },
      ...linked.map((commitment) => ({
        kind: 'commitment',
        id: `commitment_${commitment.id}`,
        revision: commitment.revision,
      })),
    ]),
  };
}

/** The goal's pre-write revision, or null when it does not exist. */
export function goalSnapshot(db: GoalsDatabase, goalId: number): { revision: number } | null {
  return (
    db.select({ revision: goals.revision }).from(goals).where(eq(goals.id, goalId)).get() ?? null
  );
}

export function checkGoalFreshness(
  coverage: Coverage,
  goalId: number,
  revision: number,
  index: number,
): WriteError | undefined {
  const covered = coveredRevisions(coverage, 'goal', formatGoalId(goalId));
  if (!covered) return writeError(index, 'READ_REQUIRED', 'Read the goal before changing it.');
  if (!covered.has(revision)) {
    return writeError(
      index,
      'STALE_READ',
      'The goal changed since it was read. Read it again before retrying.',
    );
  }
  return undefined;
}

export function applyCreateGoal(
  db: GoalsDatabase,
  change: Extract<ParsedGoalChange, { op: 'create_goal' }>,
  index: number,
): AppliedChange {
  const row = db
    .insert(goals)
    .values({
      title: change.data.title,
      specific: change.data.specific,
      measurable: change.data.measurable,
      achievable: change.data.achievable,
      relevant: change.data.relevant,
      targetTimeframe: change.data.target_timeframe,
    })
    .returning({ id: goals.id })
    .get();
  return {
    change_index: index,
    ...(change.ref === undefined ? {} : { ref: change.ref }),
    id: formatGoalId(row.id),
  };
}

export function applyUpdateGoal(
  db: GoalsDatabase,
  change: Extract<ParsedGoalChange, { op: 'update_goal' }>,
  bumped: BumpedRevisions,
): void {
  const values: {
    title?: string;
    specific?: string;
    measurable?: string;
    achievable?: string;
    relevant?: string;
    targetTimeframe?: string;
  } = {};
  if (change.data.title !== undefined) values.title = change.data.title;
  if (change.data.specific !== undefined) values.specific = change.data.specific;
  if (change.data.measurable !== undefined) values.measurable = change.data.measurable;
  if (change.data.achievable !== undefined) values.achievable = change.data.achievable;
  if (change.data.relevant !== undefined) values.relevant = change.data.relevant;
  if (change.data.target_timeframe !== undefined) {
    values.targetTimeframe = change.data.target_timeframe;
  }
  if (Object.keys(values).length === 0) return;

  db.update(goals).set(values).where(eq(goals.id, change.goalId)).run();
  bumpGoalRevision(db, change.goalId, bumped);
}

export function applyDeleteGoal(
  db: GoalsDatabase,
  change: Extract<ParsedGoalChange, { op: 'delete_goal' }>,
  bumped: BumpedRevisions,
): void {
  const linked = db
    .selectDistinct({ id: commitmentGoals.commitmentId })
    .from(commitmentGoals)
    .where(eq(commitmentGoals.goalId, change.goalId))
    .all();
  db.delete(goals).where(eq(goals.id, change.goalId)).run();
  for (const commitment of linked) bumpCommitmentRevision(db, commitment.id, bumped);
}

export function goalNotFound(): { error: { code: 'NOT_FOUND'; message: string } } {
  return { error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' } };
}

function formatGoalId(id: number): string {
  return `goal_${id}`;
}

function parseGoalId(id: string): number | undefined {
  const match = GOAL_ID.exec(id);
  return match ? Number(match[1]) : undefined;
}

function invalid(message: string | undefined, index: number) {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid goal change.') };
}

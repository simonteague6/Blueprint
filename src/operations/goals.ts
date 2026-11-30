import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { commitmentGoals, commitments, goals } from '../db/schema.js';
import {
  formatRecordId,
  markRefCreated,
  parseRecordId,
  recordIdSchema,
  requestIdOf,
  resolveIdInput,
  type IdInput,
  type RefTable,
} from './ids.js';
import { bumpRevision, type BumpedRevisions } from './revisions.js';
import { paginateRequest } from './cursor.js';
import { coverPage, signReadToken, type ReadTokenContext } from './read-token.js';
import {
  type AppliedChange,
  type CommitmentState,
  type CommitmentType,
  type GoalFields,
  type GoalItem,
  type GoalSummary,
  type ListResult,
  type ReadResult,
  type WriteError,
} from './types.js';

type GoalsDatabase = BetterSQLite3Database;

export const goalIdSchema = recordIdSchema('goal');
export type GoalId = z.infer<typeof goalIdSchema>;

export const listGoalsRequest = z
  .object({
    query: z.string().optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .strict();

export type ListGoalsRequest = z.infer<typeof listGoalsRequest>;

export type RawGoalChange =
  | { op: 'create_goal'; ref?: string; data: GoalFields }
  | { op: 'update_goal'; id: IdInput; data: Partial<GoalFields> }
  | { op: 'delete_goal'; id: IdInput };

export type ParsedGoalChange =
  | { op: 'create_goal'; ref?: string; requestId?: number; data: GoalFields }
  | { op: 'update_goal'; goalId: number; data: Partial<GoalFields> }
  | { op: 'delete_goal'; goalId: number };

/** Resolves request-local references and writes every ID as its numeric placeholder. */
function resolveGoalChange(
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
  request?: ListGoalsRequest,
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
  const rows = db
    .select({ id: goals.id, title: goals.title, revision: goals.revision })
    .from(goals)
    .all();
  const matches =
    search === undefined
      ? rows
      : rows.filter((row) => row.title.toLowerCase().includes(search.toLowerCase()));

  const page = paginateRequest(matches, 'goal', parsed.data);
  if ('error' in page) return page;

  return {
    items: page.items.map((row) => ({ id: formatRecordId('goal', row.id), title: row.title })),
    read_token: coverPage(context, 'goal', page.items),
    next_cursor: page.next_cursor,
  };
}

/** One goal's own fields, its short linked references, and a token covering it. */
export function getGoal(
  db: GoalsDatabase,
  context: ReadTokenContext,
  id: GoalId,
): ReadResult<GoalItem> {
  const goalId = typeof id === 'string' ? parseRecordId('goal', id) : undefined;
  if (goalId === undefined) return goalNotFound();

  const row = db.select().from(goals).where(eq(goals.id, goalId)).get();
  if (!row) return goalNotFound();

  const linked = db
    .select({
      id: commitments.id,
      title: commitments.title,
      type: commitments.type,
      courseCode: commitments.courseCode,
      state: commitments.state,
      revision: commitments.revision,
    })
    .from(commitmentGoals)
    .innerJoin(commitments, eq(commitmentGoals.commitmentId, commitments.id))
    .where(eq(commitmentGoals.goalId, goalId))
    .orderBy(commitments.id)
    .all();

  const item: GoalItem = {
    id: formatRecordId('goal', row.id),
    title: row.title,
    specific: row.specific,
    measurable: row.measurable,
    achievable: row.achievable,
    relevant: row.relevant,
    target_timeframe: row.targetTimeframe,
    commitments: linked.map((commitment) => ({
      id: formatRecordId('commitment', commitment.id),
      title: commitment.title,
      type: commitment.type as CommitmentType,
      course_code: commitment.courseCode,
      state: commitment.state as CommitmentState,
    })),
  };
  return {
    item,
    read_token: signReadToken(context, [
      { kind: 'goal', id: item.id, revision: row.revision },
      ...linked.map((commitment) => ({
        kind: 'commitment',
        id: formatRecordId('commitment', commitment.id),
        revision: commitment.revision,
      })),
    ]),
  };
}

/** The goal's pre-write revision, or null when it does not exist. */
function goalSnapshot(db: GoalsDatabase, goalId: number): { revision: number } | null {
  return (
    db.select({ revision: goals.revision }).from(goals).where(eq(goals.id, goalId)).get() ?? null
  );
}

function applyCreateGoal(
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
    id: formatRecordId('goal', row.id),
  };
}

function applyUpdateGoal(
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
  bumpRevision(db, 'goal', change.goalId, bumped);
}

function applyDeleteGoal(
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
  for (const commitment of linked) bumpRevision(db, 'commitment', commitment.id, bumped);
}

function goalNotFound(): { error: { code: 'NOT_FOUND'; message: string } } {
  return { error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' } };
}

/** Write stages the pipeline table wires for goals. */
export const goalWrites = {
  resolve: resolveGoalChange,
  snapshot: goalSnapshot,
  applyCreate: applyCreateGoal,
  applyUpdate: applyUpdateGoal,
  applyDelete: applyDeleteGoal,
};

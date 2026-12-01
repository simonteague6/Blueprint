import { eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { careerDirection, commitmentResources, commitments } from '../db/schema.js';
import { systemToday, type Today } from '../shared/today.js';
import {
  commitmentWrites,
  type CommitmentEffective,
  type CommitmentSnapshot,
  type ParsedCommitmentChange,
  type RawCommitmentChange,
} from './commitments.js';
import {
  checkLinkedRecord,
  emptyCommitmentLinks,
  loadCommitmentLinks,
  planCommitmentLinks,
  type CommitmentLinkData,
  type CommitmentLinkSets,
} from './commitment-links.js';
import { calendarDate } from './dates.js';
import { checkRecordFreshness } from './freshness.js';
import { goalWrites, type ParsedGoalChange, type RawGoalChange } from './goals.js';
import {
  buildRefTable,
  CAREER_DIRECTION_ID,
  formatRecordId,
  idInputSchema,
  parseRecordId,
  type IdKind,
  type RefTable,
} from './ids.js';
import { CAREER_DIRECTION_MAX, GOAL_COMPONENT_MAX, GOAL_TITLE_MAX } from './limits.js';
import { periodWrites, type ParsedPeriodChange, type RawPeriodChange } from './periods.js';
import { readCoverage, type Coverage, type ReadTokenContext } from './read-token.js';
import {
  resourceWrites,
  type ParsedResourceChange,
  type RawResourceChange,
  type ResourceSnapshot,
} from './resources.js';
import { createBumpedRevisions, type BumpedRevisions } from './revisions.js';
import {
  topicWrites,
  type ParsedTopicChange,
  type RawTopicChange,
  type TopicRow,
} from './topics.js';
import {
  writeError,
  type AppliedChange,
  type ApplyChangesResult,
  type WriteError,
} from './types.js';

const isSingleLine = (value: string) => !value.includes('\n') && !value.includes('\r');

const title = z
  .string()
  .min(1, 'title is required')
  .max(GOAL_TITLE_MAX, `title must be at most ${GOAL_TITLE_MAX} characters`)
  .refine(isSingleLine, 'title must be a single line');

const smartComponent = (field: string) =>
  z
    .string()
    .max(GOAL_COMPONENT_MAX, `${field} must be at most ${GOAL_COMPONENT_MAX} characters`)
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

const periodName = z
  .string()
  .refine(isSingleLine, 'name must be a single line')
  .transform((value) => value.trim())
  .refine((value) => value.length >= 1, 'name is required')
  .refine((value) => value.length <= 100, 'name must be at most 100 characters');

const periodDateOrder = {
  message: 'end_date must not be before start_date',
  path: ['end_date'],
};

const createPeriodData = z
  .object({
    name: periodName,
    start_date: calendarDate('start_date'),
    end_date: calendarDate('end_date'),
    university: z.boolean().optional(),
  })
  .strict()
  .refine((data) => data.end_date >= data.start_date, periodDateOrder);

const createPeriodChange = z
  .object({
    op: z.literal('create_period'),
    ref: z.string().min(1, 'ref must be a non-empty string').optional(),
    data: createPeriodData,
  })
  .strict();

const updatePeriodChange = z
  .object({
    op: z.literal('update_period'),
    id: idInputSchema('period'),
    data: z
      .object({
        name: periodName.optional(),
        start_date: calendarDate('start_date').optional(),
        end_date: calendarDate('end_date').optional(),
        university: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();

const deletePeriodChange = z
  .object({
    op: z.literal('delete_period'),
    id: idInputSchema('period'),
  })
  .strict();

const setCareerDirectionSchema = z
  .object({
    op: z.literal('set_career_direction'),
    data: z
      .object({
        text: z
          .string()
          .max(CAREER_DIRECTION_MAX, `text must be at most ${CAREER_DIRECTION_MAX} characters`)
          .nullable(),
      })
      .strict(),
  })
  .strict();

/**
 * Declares the writer envelope for every surface. The checks below stay hand-written
 * because their order and messages are part of the contract; the schema names the
 * shape without replacing the runtime validator.
 */
export const applyChangesRequest = z
  .object({
    read_tokens: z.array(z.string()),
    changes: z.array(z.unknown()).min(1),
  })
  .strict();

export type ApplyChangesRequest = z.infer<typeof applyChangesRequest>;

type RawCareerDirection = { op: 'set_career_direction'; text: string | null };

type ParsedCareerDirection = RawCareerDirection;

type RawChange =
  | RawCareerDirection
  | RawGoalChange
  | RawCommitmentChange
  | RawTopicChange
  | RawPeriodChange
  | RawResourceChange;

type ParsedChange =
  | ParsedCareerDirection
  | ParsedGoalChange
  | ParsedCommitmentChange
  | ParsedTopicChange
  | ParsedPeriodChange
  | ParsedResourceChange;

/** Records deleted earlier in this call, so later links cannot point at them. */
type Deletions = Record<Exclude<IdKind, 'commitment'>, Set<number>>;

interface FreshnessContext {
  db: BetterSQLite3Database;
  coverage: Coverage;
  deleted: Deletions;
  deletedCommitments: Set<number>;
  /** The topic table as it stood before this call wrote anything. */
  topicRows: readonly TopicRow[];
  snapshots: {
    goal: Map<number, { revision: number } | null>;
    period: Map<number, { revision: number } | null>;
    resource: Map<number, ResourceSnapshot | null>;
    commitment: Map<number, CommitmentSnapshot | null>;
  };
  createdResources: Map<number, ResourceValues>;
  effectiveCommitments: Map<number, CommitmentEffective>;
  commitmentLinks: Map<number, CommitmentLinkSets>;
}

interface ApplyContext {
  bumped: BumpedRevisions;
  resolve: (id: number) => number;
  today: Today;
  coverage: Coverage;
  preWriteTopics: ReadonlyMap<number, TopicRow>;
}

/** One row per record kind; every stage a change travels through lives here. */
interface KindDescriptor {
  readonly kind: IdKind;
  readonly ops: readonly string[];
  readonly parse: (change: unknown, index: number) => { change: RawChange } | { error: WriteError };
  readonly resolve: (
    change: RawChange,
    index: number,
    refs: RefTable,
  ) => { change: ParsedChange } | { error: WriteError };
  /** One pass in request order; the context accumulates this call's deletions. */
  readonly freshness: (
    context: FreshnessContext,
    change: ParsedChange,
    index: number,
  ) => WriteError | undefined;
  /** Request-wide domain rules, run after freshness and before any write. */
  readonly preflight?: (
    db: BetterSQLite3Database,
    changes: readonly ParsedChange[],
  ) => WriteError | undefined;
  readonly apply: (
    db: BetterSQLite3Database,
    change: ParsedChange,
    index: number,
    context: ApplyContext,
  ) => AppliedChange;
}

interface KindDefinition<TRaw extends RawChange, TParsed extends ParsedChange> {
  readonly kind: IdKind;
  readonly ops: readonly string[];
  readonly parse: (change: unknown, index: number) => { change: TRaw } | { error: WriteError };
  readonly resolve: (
    change: TRaw,
    index: number,
    refs: RefTable,
  ) => { change: TParsed } | { error: WriteError };
  readonly freshness: (
    context: FreshnessContext,
    change: TParsed,
    index: number,
  ) => WriteError | undefined;
  readonly preflight?: (
    db: BetterSQLite3Database,
    changes: readonly TParsed[],
  ) => WriteError | undefined;
  readonly apply: (
    db: BetterSQLite3Database,
    change: TParsed,
    index: number,
    context: ApplyContext,
  ) => AppliedChange;
}

/** Fits one kind's typed stages into the op-indexed table without per-row casts. */
function defineKind<TRaw extends RawChange, TParsed extends ParsedChange>(
  definition: KindDefinition<TRaw, TParsed>,
): KindDescriptor {
  return definition as unknown as KindDescriptor;
}

function applyGoalChange(
  db: BetterSQLite3Database,
  change: ParsedGoalChange,
  index: number,
  context: ApplyContext,
): AppliedChange {
  if (change.op === 'create_goal') return goalWrites.applyCreate(db, change, index);
  const goalId = context.resolve(change.goalId);
  if (change.op === 'update_goal') {
    goalWrites.applyUpdate(db, { ...change, goalId }, context.bumped);
  } else {
    goalWrites.applyDelete(db, { ...change, goalId }, context.bumped);
  }
  return { change_index: index, id: formatRecordId('goal', goalId) };
}

function checkGoalFreshness(
  context: FreshnessContext,
  change: ParsedGoalChange,
  index: number,
): WriteError | undefined {
  if (change.op === 'create_goal') return undefined;
  return checkChangedRecord(context, 'goal', change.goalId, index, context.deleted.goal, {
    deleting: change.op === 'delete_goal',
    notFound: 'This goal no longer exists.',
    snapshots: context.snapshots.goal,
    loadSnapshot: goalWrites.snapshot,
  });
}

function applyPeriodChange(
  db: BetterSQLite3Database,
  change: ParsedPeriodChange,
  index: number,
  context: ApplyContext,
): AppliedChange {
  if (change.op === 'create_period') return periodWrites.applyCreate(db, change, index);
  const periodId = context.resolve(change.periodId);
  if (change.op === 'update_period') {
    periodWrites.applyUpdate(db, { ...change, periodId }, context.bumped);
  } else {
    periodWrites.applyDelete(db, { ...change, periodId }, context.bumped);
  }
  return { change_index: index, id: formatRecordId('period', periodId) };
}

function checkPeriodFreshness(
  context: FreshnessContext,
  change: ParsedPeriodChange,
  index: number,
): WriteError | undefined {
  if (change.op === 'create_period') return undefined;
  return checkChangedRecord(context, 'period', change.periodId, index, context.deleted.period, {
    deleting: change.op === 'delete_period',
    notFound: 'This period no longer exists.',
    snapshots: context.snapshots.period,
    loadSnapshot: periodWrites.snapshot,
  });
}

function applyResourceChange(
  db: BetterSQLite3Database,
  change: ParsedResourceChange,
  index: number,
  context: ApplyContext,
): AppliedChange {
  if (change.op === 'create_resource') {
    return resourceWrites.applyCreate(db, change, index, context.today);
  }
  const resourceId = context.resolve(change.resourceId);
  if (change.op === 'update_resource') {
    resourceWrites.applyUpdate(db, { ...change, resourceId }, context.bumped);
  } else {
    resourceWrites.applyDelete(db, { ...change, resourceId }, context.bumped);
  }
  return { change_index: index, id: formatRecordId('resource', resourceId) };
}

function checkResourceFreshness(
  context: FreshnessContext,
  change: ParsedResourceChange,
  index: number,
): WriteError | undefined {
  if (change.op === 'create_resource') {
    if (change.requestId !== undefined) {
      context.createdResources.set(change.requestId, {
        title: change.data.title ?? null,
        url: change.data.url ?? null,
      });
    }
    return undefined;
  }

  if (change.op === 'delete_resource') {
    const stale = checkChangedRecord(
      context,
      'resource',
      change.resourceId,
      index,
      context.deleted.resource,
      {
        deleting: true,
        notFound: 'This resource no longer exists.',
        snapshots: context.snapshots.resource,
        loadSnapshot: resourceWrites.snapshot,
      },
    );
    if (stale) return stale;

    const linked = context.db
      .select({ id: commitments.id, revision: commitments.revision })
      .from(commitmentResources)
      .innerJoin(commitments, eq(commitmentResources.commitmentId, commitments.id))
      .where(eq(commitmentResources.resourceId, change.resourceId))
      .all();
    for (const commitment of linked) {
      if (context.deletedCommitments.has(commitment.id)) continue;
      const missing = checkRecordFreshness(
        context.coverage,
        'commitment',
        commitment.id,
        commitment.revision,
        index,
        'Read the commitments linked to this resource before deleting it.',
      );
      if (missing) return missing;
    }
    return undefined;
  }

  const data = change.data;
  return checkChangedRecord(
    context,
    'resource',
    change.resourceId,
    index,
    context.deleted.resource,
    {
      deleting: false,
      notFound: 'This resource no longer exists.',
      snapshots: context.snapshots.resource,
      loadSnapshot: resourceWrites.snapshot,
      checkRequestLocal: () => {
        const current = context.createdResources.get(change.resourceId);
        if (!current) return writeError(index, 'NOT_FOUND', 'This resource no longer exists.');
        const next = nextResourceValues(current, data);
        if (!next) {
          return writeError(index, 'VALIDATION_ERROR', 'A resource needs a title or a URL.');
        }
        context.createdResources.set(change.resourceId, next);
        return undefined;
      },
      checkStored: (resource) => {
        const next = nextResourceValues(resource, data);
        if (!next) {
          return writeError(index, 'VALIDATION_ERROR', 'A resource needs a title or a URL.');
        }
        context.snapshots.resource.set(change.resourceId, { ...resource, ...next });
        return undefined;
      },
    },
  );
}

function applyTopicChange(
  db: BetterSQLite3Database,
  change: ParsedTopicChange,
  index: number,
  context: ApplyContext,
): AppliedChange {
  const resolved = resolveTopicApplyIds(change, context.resolve);
  if (resolved.op === 'create_topic') {
    const outcome = topicWrites.applyCreate(db, resolved, index, context.bumped);
    if ('error' in outcome) abort(outcome.error);
    return outcome.result;
  }
  if (resolved.op === 'update_topic') {
    const outcome = topicWrites.applyUpdate(db, resolved, index, context.bumped);
    if ('error' in outcome) abort(outcome.error);
    return outcome.result;
  }
  const outcome = topicWrites.applyDelete(
    db,
    resolved,
    index,
    context.preWriteTopics,
    context.coverage,
    context.bumped,
  );
  if ('error' in outcome) abort(outcome.error);
  return outcome.result;
}

function checkTopicFreshness(
  context: FreshnessContext,
  change: ParsedTopicChange,
  index: number,
): WriteError | undefined {
  const stale = topicWrites.checkFreshness(context.topicRows, context.coverage, change, index);
  if (stale) return stale;
  if (change.op === 'delete_topic') {
    for (const id of topicWrites.branchIds(context.topicRows, change.topicId)) {
      context.deleted.topic.add(id);
    }
    context.deleted.topic.add(change.topicId);
  }
  return undefined;
}

function applyCommitmentChange(
  db: BetterSQLite3Database,
  change: ParsedCommitmentChange,
  index: number,
  context: ApplyContext,
): AppliedChange {
  const resolved = resolveCommitmentApplyIds(change, context.resolve);
  if (resolved.op === 'create_commitment') {
    const outcome = commitmentWrites.applyCreate(
      db,
      resolved,
      index,
      context.resolve,
      context.bumped,
    );
    if ('error' in outcome) abort(outcome.error);
    return outcome.result;
  }
  if (resolved.op === 'update_commitment') {
    const outcome = commitmentWrites.applyUpdate(
      db,
      resolved,
      index,
      context.resolve,
      context.bumped,
    );
    if (outcome) abort(outcome.error);
  } else {
    commitmentWrites.applyDelete(db, resolved, context.bumped);
  }
  return { change_index: index, id: formatRecordId('commitment', resolved.commitmentId) };
}

function checkCommitmentFreshness(
  context: FreshnessContext,
  change: ParsedCommitmentChange,
  index: number,
): WriteError | undefined {
  if (change.op === 'create_commitment') {
    const effective = commitmentWrites.createValues(change.data);
    const invalid = commitmentWrites.checkRules(effective, index, 'VALIDATION_ERROR');
    if (invalid) return invalid;
    const links = checkAddedLinks(context, emptyCommitmentLinks(), change.data, index);
    if ('error' in links) return links.error;
    if (change.requestId !== undefined) {
      context.effectiveCommitments.set(change.requestId, effective);
      context.commitmentLinks.set(change.requestId, links.links);
    }
    return undefined;
  }

  if (change.op === 'delete_commitment') {
    return checkChangedRecord(
      context,
      'commitment',
      change.commitmentId,
      index,
      context.deletedCommitments,
      {
        deleting: true,
        notFound: 'This commitment no longer exists.',
        snapshots: context.snapshots.commitment,
        loadSnapshot: commitmentWrites.snapshot,
      },
    );
  }

  const data = change.data;
  return checkChangedRecord(
    context,
    'commitment',
    change.commitmentId,
    index,
    context.deletedCommitments,
    {
      deleting: false,
      notFound: 'This commitment no longer exists.',
      snapshots: context.snapshots.commitment,
      loadSnapshot: commitmentWrites.snapshot,
      checkRequestLocal: () => {
        const current = context.effectiveCommitments.get(change.commitmentId);
        if (!current) {
          return writeError(index, 'NOT_FOUND', 'This commitment no longer exists.');
        }
        return checkCommitmentUpdate(
          context,
          index,
          current,
          context.commitmentLinks.get(change.commitmentId) ?? emptyCommitmentLinks(),
          change.commitmentId,
          data,
        );
      },
      checkStored: (snapshot) =>
        checkCommitmentUpdate(
          context,
          index,
          context.effectiveCommitments.get(change.commitmentId) ?? snapshot,
          context.commitmentLinks.get(change.commitmentId) ??
            loadCommitmentLinks(context.db, change.commitmentId),
          change.commitmentId,
          data,
        ),
    },
  );
}

const KIND_TABLE: readonly KindDescriptor[] = [
  defineKind({
    kind: 'goal',
    ops: ['create_goal', 'update_goal', 'delete_goal'],
    parse: parseGoalChange,
    resolve: goalWrites.resolve,
    freshness: checkGoalFreshness,
    apply: applyGoalChange,
  }),
  defineKind({
    kind: 'period',
    ops: ['create_period', 'update_period', 'delete_period'],
    parse: parsePeriodChange,
    resolve: periodWrites.resolve,
    freshness: checkPeriodFreshness,
    preflight: (db, changes) => periodWrites.checkRules(db, changes),
    apply: applyPeriodChange,
  }),
  defineKind({
    kind: 'commitment',
    ops: ['create_commitment', 'update_commitment', 'delete_commitment'],
    parse: commitmentWrites.parse,
    resolve: commitmentWrites.resolve,
    freshness: checkCommitmentFreshness,
    apply: applyCommitmentChange,
  }),
  defineKind({
    kind: 'topic',
    ops: ['create_topic', 'update_topic', 'delete_topic'],
    parse: topicWrites.parse,
    resolve: topicWrites.resolve,
    freshness: checkTopicFreshness,
    apply: applyTopicChange,
  }),
  defineKind({
    kind: 'resource',
    ops: ['create_resource', 'update_resource', 'delete_resource'],
    parse: resourceWrites.parse,
    resolve: resourceWrites.resolve,
    freshness: checkResourceFreshness,
    apply: applyResourceChange,
  }),
];

/** The table is the only operation-to-kind map; every stage looks its row up here. */
const ROW_BY_OP = new Map<string, KindDescriptor>();
for (const row of KIND_TABLE) {
  for (const op of row.ops) ROW_BY_OP.set(op, row);
}

function createKindOf(op: unknown): IdKind | undefined {
  if (typeof op !== 'string') return undefined;
  const row = ROW_BY_OP.get(op);
  return row !== undefined && op.startsWith('create_') ? row.kind : undefined;
}

interface CareerDirectionState {
  /** Bumped once however many times one request sets the singleton. */
  bumped: boolean;
}

/** The singleton has a fixed ID and no create or delete, so it is a slot, not a row. */
const careerDirectionSlot = {
  parse(change: unknown, index: number): { change: RawCareerDirection } | { error: WriteError } {
    const result = setCareerDirectionSchema.safeParse(change);
    if (!result.success) {
      return {
        error: writeError(
          index,
          'VALIDATION_ERROR',
          result.error.issues[0]?.message ?? 'Invalid change.',
        ),
      };
    }
    return { change: { op: 'set_career_direction', text: result.data.data.text } };
  },

  check(db: BetterSQLite3Database, coverage: Coverage, index: number): WriteError | undefined {
    const row = db
      .select({ revision: careerDirection.revision })
      .from(careerDirection)
      .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
      .get();
    if (!row) throw new Error('The dataset has no career-direction record.');
    return checkRecordFreshness(
      coverage,
      'career_direction',
      CAREER_DIRECTION_ID,
      row.revision,
      index,
    );
  },

  apply(
    db: BetterSQLite3Database,
    change: RawCareerDirection,
    index: number,
    state: CareerDirectionState,
  ): AppliedChange {
    db.update(careerDirection)
      .set({
        text: change.text,
        ...(state.bumped ? {} : { revision: sql`${careerDirection.revision} + 1` }),
      })
      .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
      .run();
    state.bumped = true;
    return { change_index: index, id: CAREER_DIRECTION_ID };
  },
};

export interface WritePipelineOptions {
  context: ReadTokenContext;
  /** The learner's local calendar day. Tests pin it; serving uses the system clock. */
  today?: Today;
}

/** The one write path; reads stay direct calls on the operations object. */
export interface WritePipeline {
  applyChanges(request: ApplyChangesRequest): ApplyChangesResult;
}

export function createWritePipeline(
  db: BetterSQLite3Database,
  options: WritePipelineOptions,
): WritePipeline {
  const today = options.today ?? systemToday;

  return {
    applyChanges(request: ApplyChangesRequest): ApplyChangesResult {
      if (typeof request !== 'object' || request === null || Array.isArray(request)) {
        return failure(writeError(null, 'VALIDATION_ERROR', 'The request must be an object.'));
      }

      const record = request as Record<string, unknown>;
      const unknownField = Object.keys(record).find(
        (field) => field !== 'read_tokens' && field !== 'changes',
      );
      if (unknownField) {
        return failure(
          writeError(null, 'VALIDATION_ERROR', `Unknown request field "${unknownField}".`),
        );
      }

      const tokens = record.read_tokens;
      if (!Array.isArray(tokens) || !tokens.every((token) => typeof token === 'string')) {
        return failure(
          writeError(
            null,
            'VALIDATION_ERROR',
            'read_tokens must be an array of read-token strings.',
          ),
        );
      }

      const changes = record.changes;
      if (!Array.isArray(changes) || changes.length === 0) {
        return failure(writeError(null, 'VALIDATION_ERROR', 'changes must be a non-empty array.'));
      }

      const raw: RawChange[] = [];
      const errors: WriteError[] = [];
      for (let index = 0; index < changes.length; index += 1) {
        const result = parseChange(changes[index], index);
        if ('error' in result) {
          errors.push(result.error);
          continue;
        }
        raw.push(result.change);
      }
      if (errors.length > 0) return { applied: false, errors };

      const refs = buildRefTable(
        raw.map((change, index) => ({
          index,
          op: change.op,
          ...('ref' in change && change.ref !== undefined ? { ref: change.ref } : {}),
        })),
        createKindOf,
      );
      if ('error' in refs) return failure(refs.error);

      const parsed: ParsedChange[] = [];
      for (let index = 0; index < raw.length; index += 1) {
        const result = resolveChange(raw[index], index, refs.table);
        if ('error' in result) {
          errors.push(result.error);
          continue;
        }
        parsed.push(result.change);
      }
      if (errors.length > 0) return { applied: false, errors };

      const coverage = readCoverage(options.context, tokens);
      if (!coverage) {
        return failure(
          writeError(
            null,
            'READ_REQUIRED',
            'The read evidence is not valid for this dataset. Read the affected records again before retrying.',
          ),
        );
      }

      try {
        return db.transaction((tx) => {
          const topicRows = parsed.some((change) => ROW_BY_OP.get(change.op)?.kind === 'topic')
            ? topicWrites.loadRows(tx)
            : [];
          const stale = checkFreshness(tx, parsed, coverage, topicRows);
          if (stale) return failure(stale);

          const invalid = checkPreflight(tx, parsed);
          if (invalid) return failure(invalid);

          const results: AppliedChange[] = [];
          const bumped = createBumpedRevisions();
          const requestIds = new Map<number, number>();
          const resolve = (id: number): number => (id < 0 ? (requestIds.get(id) ?? id) : id);
          const careerState: CareerDirectionState = { bumped: false };
          const preWriteTopics = new Map(topicRows.map((row) => [row.id, row]));
          const applyContext: ApplyContext = {
            bumped,
            resolve,
            today,
            coverage,
            preWriteTopics,
          };

          for (let index = 0; index < parsed.length; index += 1) {
            const change = parsed[index];
            if (change.op === 'set_career_direction') {
              results.push(careerDirectionSlot.apply(tx, change, index, careerState));
              continue;
            }
            const row = ROW_BY_OP.get(change.op);
            if (!row) throw new Error(`No descriptor for ${change.op}.`);
            const result = row.apply(tx, change, index, applyContext);
            rememberCreation(change, row.kind, result, requestIds);
            results.push(result);
          }
          return { applied: true, results };
        });
      } catch (error) {
        if (error instanceof WriteFailure) return failure(error.writeFailure);
        throw error;
      }
    },
  };
}

/**
 * A failed change found after an earlier one wrote must roll the transaction back,
 * so it travels as a thrown error that applyChanges turns back into its envelope.
 */
class WriteFailure extends Error {
  constructor(readonly writeFailure: WriteError) {
    super(writeFailure.message);
  }
}

function abort(error: WriteError): never {
  throw new WriteFailure(error);
}

function failure(error: WriteError): ApplyChangesResult {
  return { applied: false, errors: [error] };
}

function parseGoalChange(
  change: unknown,
  index: number,
): { change: RawGoalChange } | { error: WriteError } {
  const op = (change as { op?: unknown }).op;
  if (op === 'create_goal') {
    const result = createGoalChange.safeParse(change);
    if (!result.success) return invalidGoal(result.error.issues[0]?.message, index);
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
    if (!result.success) return invalidGoal(result.error.issues[0]?.message, index);
    return { change: { op: 'update_goal', id: result.data.id, data: result.data.data } };
  }
  const result = deleteGoalChange.safeParse(change);
  if (!result.success) return invalidGoal(result.error.issues[0]?.message, index);
  return { change: { op: 'delete_goal', id: result.data.id } };
}

function invalidGoal(message: string | undefined, index: number): { error: WriteError } {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid goal change.') };
}

function parsePeriodChange(
  change: unknown,
  index: number,
): { change: RawPeriodChange } | { error: WriteError } {
  const op = (change as { op?: unknown }).op;
  if (op === 'create_period') {
    const result = createPeriodChange.safeParse(change);
    if (!result.success) return invalidPeriod(result.error.issues[0]?.message, index);
    return {
      change: {
        op: 'create_period',
        ...(result.data.ref === undefined ? {} : { ref: result.data.ref }),
        data: {
          name: result.data.data.name,
          start_date: result.data.data.start_date,
          end_date: result.data.data.end_date,
          university: result.data.data.university ?? false,
        },
      },
    };
  }
  if (op === 'update_period') {
    const result = updatePeriodChange.safeParse(change);
    if (!result.success) return invalidPeriod(result.error.issues[0]?.message, index);
    return { change: { op: 'update_period', id: result.data.id, data: result.data.data } };
  }
  const result = deletePeriodChange.safeParse(change);
  if (!result.success) return invalidPeriod(result.error.issues[0]?.message, index);
  return { change: { op: 'delete_period', id: result.data.id } };
}

function invalidPeriod(message: string | undefined, index: number): { error: WriteError } {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid period change.') };
}

function parseChange(
  change: unknown,
  index: number,
): { change: RawChange } | { error: WriteError } {
  const op =
    typeof change === 'object' && change !== null && !Array.isArray(change)
      ? (change as Record<string, unknown>).op
      : undefined;
  if (op === 'set_career_direction') return careerDirectionSlot.parse(change, index);
  const row = typeof op === 'string' ? ROW_BY_OP.get(op) : undefined;
  if (row) return row.parse(change, index);
  return {
    error: writeError(
      index,
      'VALIDATION_ERROR',
      typeof op === 'string' ? `Unknown operation "${op}".` : 'Every change needs an op.',
    ),
  };
}

function resolveChange(
  change: RawChange,
  index: number,
  refs: RefTable,
): { change: ParsedChange } | { error: WriteError } {
  if (change.op === 'set_career_direction') return { change };
  const row = ROW_BY_OP.get(change.op);
  if (!row) throw new Error(`No descriptor for ${change.op}.`);
  return row.resolve(change, index, refs);
}

/**
 * Checks every change against the pre-write snapshot before anything is written.
 * Returns the first failure so the whole transaction can bounce untouched.
 * Request-local references use negative placeholders; those records are created
 * by this call, so they need no prior read and are never bumped.
 */
function checkFreshness(
  tx: BetterSQLite3Database,
  parsed: ParsedChange[],
  coverage: Coverage,
  topicRows: readonly TopicRow[],
): WriteError | undefined {
  const context: FreshnessContext = {
    db: tx,
    coverage,
    deleted: {
      goal: new Set(),
      period: new Set(),
      topic: new Set(),
      resource: new Set(),
    },
    deletedCommitments: new Set(),
    topicRows,
    snapshots: {
      goal: new Map(),
      period: new Map(),
      resource: new Map(),
      commitment: new Map(),
    },
    createdResources: new Map(),
    effectiveCommitments: new Map(),
    commitmentLinks: new Map(),
  };

  for (let index = 0; index < parsed.length; index += 1) {
    const change = parsed[index];
    if (change.op === 'set_career_direction') {
      const stale = careerDirectionSlot.check(tx, coverage, index);
      if (stale) return stale;
      continue;
    }
    const row = ROW_BY_OP.get(change.op);
    if (!row) throw new Error(`No descriptor for ${change.op}.`);
    const stale = row.freshness(context, change, index);
    if (stale) return stale;
  }
  return undefined;
}

/** Request-wide rules the table rows own; each runs once over its kind's changes. */
function checkPreflight(
  db: BetterSQLite3Database,
  parsed: readonly ParsedChange[],
): WriteError | undefined {
  for (const row of KIND_TABLE) {
    if (!row.preflight) continue;
    const error = row.preflight(
      db,
      parsed.filter((change) => row.ops.includes(change.op)),
    );
    if (error) return error;
  }
  return undefined;
}

interface ResourceValues {
  title: string | null;
  url: string | null;
}

interface ChangedRecordCheck<T extends { revision: number }> {
  /** Prior deletions in this call, which make the record disappear. */
  deleting: boolean;
  notFound: string;
  snapshots: Map<number, T | null>;
  loadSnapshot: (db: BetterSQLite3Database, id: number) => T | null;
  /** Runs when the change targets a record this same call creates. */
  checkRequestLocal?: () => WriteError | undefined;
  /** Runs when the change targets a stored record, after freshness passes. */
  checkStored?: (snapshot: T) => WriteError | undefined;
}

/**
 * The checks every changed record shares: a prior deletion, a request-local
 * creation, the pre-write snapshot, and read freshness. Each kind supplies only
 * the snapshot lookup and any update-specific checks.
 */
function checkChangedRecord<T extends { revision: number }>(
  context: FreshnessContext,
  kind: Exclude<IdKind, 'topic'>,
  id: number,
  index: number,
  deleted: Set<number>,
  rules: ChangedRecordCheck<T>,
): WriteError | undefined {
  if (deleted.has(id)) return writeError(index, 'NOT_FOUND', rules.notFound);
  if (id < 0) {
    if (rules.deleting) {
      deleted.add(id);
      return undefined;
    }
    return rules.checkRequestLocal?.();
  }

  let snapshot = rules.snapshots.get(id);
  if (snapshot === undefined) {
    snapshot = rules.loadSnapshot(context.db, id);
    rules.snapshots.set(id, snapshot);
  }
  if (!snapshot) return writeError(index, 'NOT_FOUND', rules.notFound);

  const stale = checkRecordFreshness(context.coverage, kind, id, snapshot.revision, index);
  if (stale) return stale;
  if (rules.deleting) {
    deleted.add(id);
    return undefined;
  }
  return rules.checkStored?.(snapshot);
}

/** Applies one resource update's supplied fields over the values already in effect. */
function nextResourceValues(
  current: ResourceValues,
  data: { title?: string | null; url?: string | null },
): ResourceValues | undefined {
  const title = data.title === undefined ? current.title : data.title;
  const url = data.url === undefined ? current.url : data.url;
  return title === null && url === null ? undefined : { title, url };
}

/** Checks one commitment update's rules and new links, remembering its state. */
function checkCommitmentUpdate(
  context: FreshnessContext,
  index: number,
  current: CommitmentEffective,
  before: CommitmentLinkSets,
  commitmentId: number,
  data: Extract<ParsedCommitmentChange, { op: 'update_commitment' }>['data'],
): WriteError | undefined {
  const next = commitmentWrites.nextEffective(current, data);
  const invalid = commitmentWrites.checkRules(next, index, 'CONFLICT');
  if (invalid) return invalid;
  const links = checkAddedLinks(context, before, data, index);
  if ('error' in links) return links.error;
  context.effectiveCommitments.set(commitmentId, next);
  context.commitmentLinks.set(commitmentId, links.links);
  return undefined;
}

/** Adds only the links that are new; keeping or removing a link needs no extra read. */
function checkAddedLinks(
  context: FreshnessContext,
  before: CommitmentLinkSets,
  data: CommitmentLinkData,
  index: number,
): { links: CommitmentLinkSets } | { error: WriteError } {
  const plan = planCommitmentLinks(before, data);
  if ('error' in plan) {
    return { error: writeError(index, 'VALIDATION_ERROR', plan.error) };
  }
  const submitted: Array<[Exclude<IdKind, 'commitment'>, number[]]> = [
    ['goal', data.goal_ids ?? []],
    ['period', data.period_ids ?? []],
    ['topic', data.topic_ids ?? []],
    [
      'resource',
      [
        ...(data.main_resource_id === undefined || data.main_resource_id === null
          ? []
          : [data.main_resource_id]),
        ...(data.supporting_resource_ids ?? []),
      ],
    ],
  ];
  for (const [kind, ids] of submitted) {
    for (const id of ids) {
      if (context.deleted[kind].has(id)) {
        return { error: writeError(index, 'NOT_FOUND', `This ${kind} no longer exists.`) };
      }
    }
  }

  const groups: Array<[Exclude<IdKind, 'commitment'>, number[]]> = [
    ['goal', plan.added.goals],
    ['period', plan.added.periods],
    ['topic', plan.added.topics],
    ['resource', plan.added.resources],
  ];
  for (const [kind, ids] of groups) {
    for (const id of ids) {
      if (id < 0) continue;
      const error = checkLinkedRecord(context.db, context.coverage, kind, id, index);
      if (error) return { error };
    }
  }
  return { links: plan.links };
}

/** Replaces this request's topic placeholders with the IDs its creations received. */
function resolveTopicApplyIds(
  change: ParsedTopicChange,
  resolve: (id: number) => number,
): ParsedTopicChange {
  switch (change.op) {
    case 'create_topic':
      return {
        ...change,
        parentId: change.parentId === null ? null : resolve(change.parentId),
      };
    case 'update_topic':
      return {
        ...change,
        topicId: resolve(change.topicId),
        data: {
          ...change.data,
          ...(change.data.parentId === undefined
            ? {}
            : {
                parentId: change.data.parentId === null ? null : resolve(change.data.parentId),
              }),
        },
      };
    case 'delete_topic':
      return { ...change, topicId: resolve(change.topicId) };
  }
}

/** Replaces this request's commitment placeholders with the IDs its creations received. */
function resolveCommitmentApplyIds(
  change: ParsedCommitmentChange,
  resolve: (id: number) => number,
): ParsedCommitmentChange {
  switch (change.op) {
    case 'create_commitment':
      return { ...change, data: resolveLinkData(change.data, resolve) };
    case 'update_commitment':
      return {
        ...change,
        commitmentId: resolve(change.commitmentId),
        data: resolveLinkData(change.data, resolve),
      };
    case 'delete_commitment':
      return { ...change, commitmentId: resolve(change.commitmentId) };
  }
}

function resolveLinkData<T extends CommitmentLinkData>(
  data: T,
  resolve: (id: number) => number,
): T {
  return {
    ...data,
    ...(data.goal_ids === undefined ? {} : { goal_ids: data.goal_ids.map(resolve) }),
    ...(data.period_ids === undefined ? {} : { period_ids: data.period_ids.map(resolve) }),
    ...(data.topic_ids === undefined ? {} : { topic_ids: data.topic_ids.map(resolve) }),
    ...(data.main_resource_id === undefined
      ? {}
      : {
          main_resource_id: data.main_resource_id === null ? null : resolve(data.main_resource_id),
        }),
    ...(data.supporting_resource_ids === undefined
      ? {}
      : { supporting_resource_ids: data.supporting_resource_ids.map(resolve) }),
  };
}

function rememberCreation(
  change: ParsedChange,
  kind: IdKind,
  result: AppliedChange,
  requestIds: Map<number, number>,
): void {
  if (!('requestId' in change) || change.requestId === undefined) return;
  const id = parseRecordId(kind, result.id);
  if (id !== undefined) requestIds.set(change.requestId, id);
}

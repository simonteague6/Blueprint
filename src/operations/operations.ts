import type BetterSqlite3 from 'better-sqlite3';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { appMeta, careerDirection } from '../db/schema.js';
import { systemToday, type Today } from '../shared/today.js';
import {
  applyCreateCommitment,
  applyDeleteCommitment,
  applyUpdateCommitment,
  checkCommitmentRules,
  commitmentCreateValues,
  commitmentSnapshot,
  getCommitment,
  isCommitmentOp,
  listCommitments,
  nextCommitmentEffective,
  parseCommitmentChange,
  resolveCommitmentChange,
  type CommitmentEffective,
  type CommitmentId,
  type CommitmentSnapshot,
  type ListCommitmentsRequest,
  type ParsedCommitmentChange,
  type RawCommitmentChange,
} from './commitments.js';
import {
  emptyCommitmentLinks,
  loadCommitmentLinks,
  planCommitmentLinks,
  checkLinkedRecord,
  type CommitmentLinkData,
  type CommitmentLinkSets,
} from './commitment-links.js';
import {
  applyCreateGoal,
  applyDeleteGoal,
  applyUpdateGoal,
  getGoal,
  goalSnapshot,
  isGoalOp,
  listGoals,
  parseGoalChange,
  resolveGoalChange,
  type GoalsDatabase,
  type GoalId,
  type ListGoalsRequest,
  type ParsedGoalChange,
  type RawGoalChange,
} from './goals.js';
import {
  applyCreatePeriod,
  applyDeletePeriod,
  applyUpdatePeriod,
  checkPeriodRules,
  getPeriod,
  isPeriodOp,
  listPeriods,
  parsePeriodChange,
  periodSnapshot,
  resolvePeriodChange,
  type ListPeriodsRequest,
  type ParsedPeriodChange,
  type PeriodId,
  type RawPeriodChange,
} from './periods.js';
import {
  applyCreateResource,
  applyDeleteResource,
  applyUpdateResource,
  getResource,
  isResourceOp,
  listResources,
  parseResourceChange,
  resolveResourceChange,
  resourceSnapshot,
  type ListResourcesRequest,
  type ParsedResourceChange,
  type RawResourceChange,
  type ResourceId,
  type ResourceSnapshot,
} from './resources.js';
import { readCoverage, signReadToken, type Coverage, type ReadTokenContext } from './read-token.js';
import { getOverview, type OverviewRequest } from './overview.js';
import {
  applyCreateTopic,
  applyDeleteTopic,
  applyUpdateTopic,
  branchTopicIds,
  checkTopicFreshness,
  getTopic,
  isTopicChange,
  isTopicOp,
  listTopics,
  loadTopicRows,
  parseTopicChange,
  resolveTopicChange,
  type ListTopicsRequest,
  type ParsedTopicChange,
  type RawTopicChange,
  type TopicId,
  type TopicRow,
} from './topics.js';
import {
  buildRefTable,
  CAREER_DIRECTION_ID,
  createKindOf,
  formatRecordId,
  parseRecordId,
  type IdKind,
  type RefTable,
} from './ids.js';
import { checkRecordFreshness } from './freshness.js';
import { createBumpedRevisions } from './revisions.js';
import {
  writeError,
  type ApplyChangesResult,
  type AppliedChange,
  type CareerDirectionItem,
  type CommitmentItem,
  type CommitmentSummary,
  type GoalItem,
  type GoalSummary,
  type ListResult,
  type Operations,
  type OverviewItem,
  type PeriodItem,
  type PeriodListResult,
  type ReadResult,
  type ResourceItem,
  type ResourceSummary,
  type TopicItem,
  type TopicSummary,
  type WriteError,
} from './types.js';

export const setCareerDirectionSchema = z
  .object({
    op: z.literal('set_career_direction'),
    data: z
      .object({
        text: z.string().max(1000, 'text must be at most 1000 characters').nullable(),
      })
      .strict(),
  })
  .strict();

export type SetCareerDirectionChange = z.infer<typeof setCareerDirectionSchema>;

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

type RawChange =
  | { op: 'set_career_direction'; text: string | null }
  | RawGoalChange
  | RawCommitmentChange
  | RawTopicChange
  | RawPeriodChange
  | RawResourceChange;

type ParsedChange =
  | { op: 'set_career_direction'; text: string | null }
  | ParsedGoalChange
  | ParsedCommitmentChange
  | ParsedTopicChange
  | ParsedPeriodChange
  | ParsedResourceChange;

export interface OperationsOptions {
  /** The learner's local calendar day. Tests pin it; serving uses the system clock. */
  today?: Today;
}

/** Builds the operations object over an already migrated and bootstrapped dataset. */
export function createOperations(
  sqlite: BetterSqlite3.Database,
  options: OperationsOptions = {},
): Operations {
  const db = drizzle(sqlite);
  const today = options.today ?? systemToday;
  const meta = db.select().from(appMeta).where(eq(appMeta.id, 1)).get();
  if (!meta) throw new Error('The dataset has no identity row.');

  const key = Buffer.from(meta.tokenKey, 'hex');
  if (key.length !== 32) throw new Error('The dataset signing key is invalid.');
  const context: ReadTokenContext = { datasetId: meta.datasetId, key };

  return {
    getOverview(request?: OverviewRequest): ReadResult<OverviewItem> {
      return getOverview(db, context, request, today);
    },

    getCareerDirection(): ReadResult<CareerDirectionItem> {
      const row = db
        .select({
          text: careerDirection.text,
          revision: careerDirection.revision,
        })
        .from(careerDirection)
        .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
        .get();
      if (!row) throw new Error('The dataset has no career-direction record.');

      const item: CareerDirectionItem = { id: CAREER_DIRECTION_ID, text: row.text };
      return {
        item,
        read_token: signReadToken(context, [
          { kind: 'career_direction', id: CAREER_DIRECTION_ID, revision: row.revision },
        ]),
      };
    },

    listGoals(request?: ListGoalsRequest): ListResult<GoalSummary> {
      return listGoals(db, context, request);
    },

    getGoal(id: GoalId): ReadResult<GoalItem> {
      return getGoal(db, context, id);
    },

    listCommitments(request?: ListCommitmentsRequest): ListResult<CommitmentSummary> {
      return listCommitments(db, context, request);
    },

    getCommitment(id: CommitmentId): ReadResult<CommitmentItem> {
      return getCommitment(db, context, id, today);
    },

    listPeriods(request?: ListPeriodsRequest): PeriodListResult {
      return listPeriods(db, context, request, today);
    },

    getPeriod(id: PeriodId): ReadResult<PeriodItem> {
      return getPeriod(db, context, id, today);
    },

    listTopics(request?: ListTopicsRequest): ListResult<TopicSummary> {
      return listTopics(db, context, request);
    },

    getTopic(id: TopicId): ReadResult<TopicItem> {
      return getTopic(db, context, id);
    },

    listResources(request?: ListResourcesRequest): ListResult<ResourceSummary> {
      return listResources(db, context, request);
    },

    getResource(id: ResourceId): ReadResult<ResourceItem> {
      return getResource(db, context, id);
    },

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

      const coverage = readCoverage(context, tokens);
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
          const topicRows = parsed.some(isTopicChange) ? loadTopicRows(tx) : [];
          const freshness = checkFreshness(tx, parsed, coverage, topicRows);
          if (freshness) return failure(freshness);

          const periodError = checkPeriodRules(
            tx,
            parsed.filter((change): change is ParsedPeriodChange => isPeriodOp(change.op)),
          );
          if (periodError) return failure(periodError);

          const results: AppliedChange[] = [];
          const bumped = createBumpedRevisions();
          const preWriteTopics = new Map(topicRows.map((row) => [row.id, row]));
          const requestIds = new Map<number, number>();
          const resolve = (id: number): number => (id < 0 ? (requestIds.get(id) ?? id) : id);
          let careerBumped = false;
          for (let index = 0; index < parsed.length; index += 1) {
            const change = resolveParsedChange(parsed[index], resolve);
            switch (change.op) {
              case 'set_career_direction':
                tx.update(careerDirection)
                  .set({
                    text: change.text,
                    ...(careerBumped ? {} : { revision: sql`${careerDirection.revision} + 1` }),
                  })
                  .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
                  .run();
                careerBumped = true;
                results.push({ change_index: index, id: CAREER_DIRECTION_ID });
                break;
              case 'create_goal': {
                const result = applyCreateGoal(tx, change, index);
                rememberCreation(change, result, requestIds);
                results.push(result);
                break;
              }
              case 'create_period': {
                const result = applyCreatePeriod(tx, change, index);
                rememberCreation(change, result, requestIds);
                results.push(result);
                break;
              }
              case 'create_commitment': {
                const outcome = applyCreateCommitment(tx, change, index, resolve, bumped);
                if ('error' in outcome) abort(outcome.error);
                rememberCreation(change, outcome.result, requestIds);
                results.push(outcome.result);
                break;
              }
              case 'update_goal':
                applyUpdateGoal(tx, change, bumped);
                results.push({ change_index: index, id: formatRecordId('goal', change.goalId) });
                break;
              case 'delete_goal':
                applyDeleteGoal(tx, change, bumped);
                results.push({ change_index: index, id: formatRecordId('goal', change.goalId) });
                break;
              case 'update_period':
                applyUpdatePeriod(tx, change, bumped);
                results.push({
                  change_index: index,
                  id: formatRecordId('period', change.periodId),
                });
                break;
              case 'delete_period':
                applyDeletePeriod(tx, change, bumped);
                results.push({
                  change_index: index,
                  id: formatRecordId('period', change.periodId),
                });
                break;
              case 'update_commitment': {
                const outcome = applyUpdateCommitment(tx, change, index, resolve, bumped);
                if (outcome) abort(outcome.error);
                results.push({
                  change_index: index,
                  id: formatRecordId('commitment', change.commitmentId),
                });
                break;
              }
              case 'delete_commitment':
                applyDeleteCommitment(tx, change, bumped);
                results.push({
                  change_index: index,
                  id: formatRecordId('commitment', change.commitmentId),
                });
                break;
              case 'create_resource': {
                const result = applyCreateResource(tx, change, index, today);
                rememberCreation(change, result, requestIds);
                results.push(result);
                break;
              }
              case 'update_resource':
                applyUpdateResource(tx, change, bumped);
                results.push({
                  change_index: index,
                  id: formatRecordId('resource', change.resourceId),
                });
                break;
              case 'delete_resource':
                applyDeleteResource(tx, change, bumped);
                results.push({
                  change_index: index,
                  id: formatRecordId('resource', change.resourceId),
                });
                break;
              case 'create_topic': {
                const outcome = applyCreateTopic(tx, change, index, bumped);
                if ('error' in outcome) abort(outcome.error);
                rememberCreation(change, outcome.result, requestIds);
                results.push(outcome.result);
                break;
              }
              case 'update_topic': {
                const outcome = applyUpdateTopic(tx, change, index, bumped);
                if ('error' in outcome) abort(outcome.error);
                results.push(outcome.result);
                break;
              }
              case 'delete_topic': {
                const outcome = applyDeleteTopic(
                  tx,
                  change,
                  index,
                  preWriteTopics,
                  coverage,
                  bumped,
                );
                if ('error' in outcome) abort(outcome.error);
                results.push(outcome.result);
                break;
              }
            }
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

/** Records deleted earlier in this call, so later links cannot point at them. */
type Deletions = Record<Exclude<IdKind, 'commitment'>, Set<number>>;

interface ResourceValues {
  title: string | null;
  url: string | null;
}

interface ChangedRecordCheck<T extends { revision: number }> {
  /** Prior deletions in this call, which make the record disappear. */
  deleted: Set<number>;
  deleting: boolean;
  notFound: string;
  snapshots: Map<number, T | null>;
  loadSnapshot: (db: GoalsDatabase, id: number) => T | null;
  checkFreshness: (
    coverage: Coverage,
    id: number,
    revision: number,
    index: number,
  ) => WriteError | undefined;
  /** Runs when the change targets a record this same call creates. */
  checkRequestLocal?: () => WriteError | undefined;
  /** Runs when the change targets a stored record, after freshness passes. */
  checkStored?: (snapshot: T) => WriteError | undefined;
}

/**
 * The checks every changed record shares: a prior deletion, a request-local
 * creation, the pre-write snapshot, and read freshness. Each kind supplies only
 * the snapshot lookup, freshness rule, and any update-specific checks.
 */
function checkChangedRecord<T extends { revision: number }>(
  db: GoalsDatabase,
  coverage: Coverage,
  index: number,
  id: number,
  check: ChangedRecordCheck<T>,
): WriteError | undefined {
  if (check.deleted.has(id)) return writeError(index, 'NOT_FOUND', check.notFound);
  if (id < 0) {
    if (check.deleting) {
      check.deleted.add(id);
      return undefined;
    }
    return check.checkRequestLocal?.();
  }

  let snapshot = check.snapshots.get(id);
  if (snapshot === undefined) {
    snapshot = check.loadSnapshot(db, id);
    check.snapshots.set(id, snapshot);
  }
  if (!snapshot) return writeError(index, 'NOT_FOUND', check.notFound);

  const stale = check.checkFreshness(coverage, id, snapshot.revision, index);
  if (stale) return stale;
  if (check.deleting) {
    check.deleted.add(id);
    return undefined;
  }
  return check.checkStored?.(snapshot);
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
  tx: GoalsDatabase,
  coverage: Coverage,
  index: number,
  current: CommitmentEffective,
  before: CommitmentLinkSets,
  commitmentId: number,
  data: Extract<ParsedCommitmentChange, { op: 'update_commitment' }>['data'],
  deleted: Deletions,
  effectiveCommitments: Map<number, CommitmentEffective>,
  commitmentLinkStates: Map<number, CommitmentLinkSets>,
): WriteError | undefined {
  const next = nextCommitmentEffective(current, data);
  const invalid = checkCommitmentRules(next, index, 'CONFLICT');
  if (invalid) return invalid;
  const links = checkAddedLinks(tx, coverage, before, data, index, deleted);
  if ('error' in links) return links.error;
  effectiveCommitments.set(commitmentId, next);
  commitmentLinkStates.set(commitmentId, links.links);
  return undefined;
}

/**
 * Checks every change against the pre-write snapshot before anything is written.
 * Returns the first failure so the whole transaction can bounce untouched.
 * Request-local references use negative placeholders; those records are created
 * by this call, so they need no prior read and are never bumped.
 */
function checkFreshness(
  tx: GoalsDatabase,
  parsed: ParsedChange[],
  coverage: Coverage,
  topicRows: readonly TopicRow[],
): WriteError | undefined {
  let careerRevision: number | undefined;
  if (parsed.some((change) => change.op === 'set_career_direction')) {
    const row = tx
      .select({ revision: careerDirection.revision })
      .from(careerDirection)
      .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
      .get();
    if (!row) throw new Error('The dataset has no career-direction record.');
    careerRevision = row.revision;
  }

  const goalSnapshots = new Map<number, { revision: number } | null>();
  const commitmentSnapshots = new Map<number, CommitmentSnapshot | null>();
  const effectiveCommitments = new Map<number, CommitmentEffective>();
  const commitmentLinkStates = new Map<number, CommitmentLinkSets>();
  const deletedCommitments = new Set<number>();
  const periodSnapshots = new Map<number, { revision: number } | null>();
  const resourceSnapshots = new Map<number, ResourceSnapshot | null>();
  const createdResourceValues = new Map<number, ResourceValues>();
  const deleted: Deletions = {
    goal: new Set(),
    period: new Set(),
    topic: new Set(),
    resource: new Set(),
  };

  for (let index = 0; index < parsed.length; index += 1) {
    const change = parsed[index];
    if (change.op === 'set_career_direction') {
      const stale = checkRecordFreshness(
        coverage,
        'career_direction',
        CAREER_DIRECTION_ID,
        careerRevision as number,
        index,
      );
      if (stale) return stale;
      continue;
    }
    if (isTopicChange(change)) {
      const stale = checkTopicFreshness(topicRows, coverage, change, index);
      if (stale) return stale;
      if (change.op === 'delete_topic') {
        for (const id of branchTopicIds(topicRows, change.topicId)) deleted.topic.add(id);
        deleted.topic.add(change.topicId);
      }
      continue;
    }
    if (change.op === 'create_goal' || change.op === 'create_period') {
      continue;
    }
    if (change.op === 'create_resource') {
      if (change.requestId !== undefined) {
        createdResourceValues.set(change.requestId, {
          title: change.data.title ?? null,
          url: change.data.url ?? null,
        });
      }
      continue;
    }
    if (change.op === 'create_commitment') {
      const invalid = checkCommitmentRules(
        commitmentCreateValues(change.data),
        index,
        'VALIDATION_ERROR',
      );
      if (invalid) return invalid;
      const links = checkAddedLinks(
        tx,
        coverage,
        emptyCommitmentLinks(),
        change.data,
        index,
        deleted,
      );
      if ('error' in links) return links.error;
      if (change.requestId !== undefined) {
        effectiveCommitments.set(change.requestId, commitmentCreateValues(change.data));
        commitmentLinkStates.set(change.requestId, links.links);
      }
      continue;
    }

    if (change.op === 'update_goal' || change.op === 'delete_goal') {
      const error = checkChangedRecord(tx, coverage, index, change.goalId, {
        deleted: deleted.goal,
        deleting: change.op === 'delete_goal',
        notFound: 'This goal no longer exists.',
        snapshots: goalSnapshots,
        loadSnapshot: goalSnapshot,
        checkFreshness: (coverage, id, revision, index) =>
          checkRecordFreshness(coverage, 'goal', id, revision, index),
      });
      if (error) return error;
      continue;
    }

    if (change.op === 'update_period' || change.op === 'delete_period') {
      const error = checkChangedRecord(tx, coverage, index, change.periodId, {
        deleted: deleted.period,
        deleting: change.op === 'delete_period',
        notFound: 'This period no longer exists.',
        snapshots: periodSnapshots,
        loadSnapshot: periodSnapshot,
        checkFreshness: (coverage, id, revision, index) =>
          checkRecordFreshness(coverage, 'period', id, revision, index),
      });
      if (error) return error;
      continue;
    }

    if (change.op === 'delete_commitment') {
      const error = checkChangedRecord(tx, coverage, index, change.commitmentId, {
        deleted: deletedCommitments,
        deleting: true,
        notFound: 'This commitment no longer exists.',
        snapshots: commitmentSnapshots,
        loadSnapshot: commitmentSnapshot,
        checkFreshness: (coverage, id, revision, index) =>
          checkRecordFreshness(coverage, 'commitment', id, revision, index),
      });
      if (error) return error;
      continue;
    }

    if (change.op === 'update_commitment') {
      const data = change.data;
      const error = checkChangedRecord(tx, coverage, index, change.commitmentId, {
        deleted: deletedCommitments,
        deleting: false,
        notFound: 'This commitment no longer exists.',
        snapshots: commitmentSnapshots,
        loadSnapshot: commitmentSnapshot,
        checkFreshness: (coverage, id, revision, index) =>
          checkRecordFreshness(coverage, 'commitment', id, revision, index),
        checkRequestLocal: () => {
          const current = effectiveCommitments.get(change.commitmentId);
          if (!current) return writeError(index, 'NOT_FOUND', 'This commitment no longer exists.');
          return checkCommitmentUpdate(
            tx,
            coverage,
            index,
            current,
            commitmentLinkStates.get(change.commitmentId) ?? emptyCommitmentLinks(),
            change.commitmentId,
            data,
            deleted,
            effectiveCommitments,
            commitmentLinkStates,
          );
        },
        checkStored: (snapshot) =>
          checkCommitmentUpdate(
            tx,
            coverage,
            index,
            effectiveCommitments.get(change.commitmentId) ?? snapshot,
            commitmentLinkStates.get(change.commitmentId) ??
              loadCommitmentLinks(tx, change.commitmentId),
            change.commitmentId,
            data,
            deleted,
            effectiveCommitments,
            commitmentLinkStates,
          ),
      });
      if (error) return error;
      continue;
    }

    if (change.op === 'update_resource') {
      const data = change.data;
      const error = checkChangedRecord(tx, coverage, index, change.resourceId, {
        deleted: deleted.resource,
        deleting: false,
        notFound: 'This resource no longer exists.',
        snapshots: resourceSnapshots,
        loadSnapshot: resourceSnapshot,
        checkFreshness: (coverage, id, revision, index) =>
          checkRecordFreshness(coverage, 'resource', id, revision, index),
        checkRequestLocal: () => {
          const current = createdResourceValues.get(change.resourceId);
          if (!current) return writeError(index, 'NOT_FOUND', 'This resource no longer exists.');
          const next = nextResourceValues(current, data);
          if (!next) {
            return writeError(index, 'VALIDATION_ERROR', 'A resource needs a title or a URL.');
          }
          createdResourceValues.set(change.resourceId, next);
          return undefined;
        },
        checkStored: (resource) => {
          const next = nextResourceValues(resource, data);
          if (!next) {
            return writeError(index, 'VALIDATION_ERROR', 'A resource needs a title or a URL.');
          }
          resourceSnapshots.set(change.resourceId, { ...resource, ...next });
          return undefined;
        },
      });
      if (error) return error;
      continue;
    }

    const error = checkChangedRecord(tx, coverage, index, change.resourceId, {
      deleted: deleted.resource,
      deleting: true,
      notFound: 'This resource no longer exists.',
      snapshots: resourceSnapshots,
      loadSnapshot: resourceSnapshot,
      checkFreshness: (coverage, id, revision, index) =>
        checkRecordFreshness(coverage, 'resource', id, revision, index),
    });
    if (error) return error;
  }
  return undefined;
}

/** Adds only the links that are new; keeping or removing a link needs no extra read. */
function checkAddedLinks(
  tx: GoalsDatabase,
  coverage: Coverage,
  before: CommitmentLinkSets,
  data: CommitmentLinkData,
  index: number,
  deleted: Deletions,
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
      if (deleted[kind].has(id)) {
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
      const error = checkLinkedRecord(tx, coverage, kind, id, index);
      if (error) return { error };
    }
  }
  return { links: plan.links };
}

function resolveChange(
  change: RawChange,
  index: number,
  refs: RefTable,
): { change: ParsedChange } | { error: WriteError } {
  switch (change.op) {
    case 'set_career_direction':
      return { change };
    case 'create_goal':
    case 'update_goal':
    case 'delete_goal':
      return resolveGoalChange(change, index, refs);
    case 'create_commitment':
    case 'update_commitment':
    case 'delete_commitment':
      return resolveCommitmentChange(change, index, refs);
    case 'create_topic':
    case 'update_topic':
    case 'delete_topic':
      return resolveTopicChange(change, index, refs);
    case 'create_period':
    case 'update_period':
    case 'delete_period':
      return resolvePeriodChange(change, index, refs);
    case 'create_resource':
    case 'update_resource':
    case 'delete_resource':
      return resolveResourceChange(change, index, refs);
  }
}

/** Replaces this request's placeholders with the IDs its creations received. */
function resolveParsedChange(change: ParsedChange, resolve: (id: number) => number): ParsedChange {
  switch (change.op) {
    case 'update_goal':
      return { ...change, goalId: resolve(change.goalId) };
    case 'delete_goal':
      return { ...change, goalId: resolve(change.goalId) };
    case 'update_period':
      return { ...change, periodId: resolve(change.periodId) };
    case 'delete_period':
      return { ...change, periodId: resolve(change.periodId) };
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
    case 'update_resource':
      return { ...change, resourceId: resolve(change.resourceId) };
    case 'delete_resource':
      return { ...change, resourceId: resolve(change.resourceId) };
    default:
      return change;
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
  result: AppliedChange,
  requestIds: Map<number, number>,
): void {
  if (!('requestId' in change) || change.requestId === undefined) return;
  const kind = createKindOf(change.op);
  if (kind === undefined) return;
  const id = parseRecordId(kind, result.id);
  if (id !== undefined) requestIds.set(change.requestId, id);
}

function parseChange(
  change: unknown,
  index: number,
): { change: RawChange } | { error: WriteError } {
  const op =
    typeof change === 'object' && change !== null && !Array.isArray(change)
      ? (change as Record<string, unknown>).op
      : undefined;
  if (isGoalOp(op)) return parseGoalChange(change, index);
  if (isCommitmentOp(op)) return parseCommitmentChange(change, index);
  if (isTopicOp(op)) return parseTopicChange(change, index);
  if (isPeriodOp(op)) return parsePeriodChange(change, index);
  if (isResourceOp(op)) return parseResourceChange(change, index);
  if (op !== 'set_career_direction') {
    return {
      error: writeError(
        index,
        'VALIDATION_ERROR',
        typeof op === 'string' ? `Unknown operation "${op}".` : 'Every change needs an op.',
      ),
    };
  }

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
}

function failure(error: WriteError): ApplyChangesResult {
  return { applied: false, errors: [error] };
}

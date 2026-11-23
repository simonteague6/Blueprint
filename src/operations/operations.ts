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
  checkCommitmentFreshness,
  checkCommitmentRules,
  commitmentCreateValues,
  commitmentSnapshot,
  getCommitment,
  isCommitmentOp,
  listCommitments,
  nextCommitmentEffective,
  parseCommitmentChange,
  type CommitmentEffective,
  type CommitmentSnapshot,
  type ParsedCommitmentChange,
} from './commitments.js';
import {
  applyCreateGoal,
  applyDeleteGoal,
  applyUpdateGoal,
  checkGoalFreshness,
  getGoal,
  goalSnapshot,
  isGoalOp,
  listGoals,
  parseGoalChange,
  type GoalsDatabase,
  type ParsedGoalChange,
} from './goals.js';
import {
  applyCreatePeriod,
  applyDeletePeriod,
  applyUpdatePeriod,
  checkPeriodFreshness,
  checkPeriodRules,
  getPeriod,
  isPeriodOp,
  listPeriods,
  parsePeriodChange,
  periodSnapshot,
  type ParsedPeriodChange,
} from './periods.js';
import {
  applyCreateResource,
  applyDeleteResource,
  applyUpdateResource,
  checkResourceFreshness,
  getResource,
  isResourceOp,
  listResources,
  parseResourceChange,
  resourceSnapshot,
  type ParsedResourceChange,
  type ResourceSnapshot,
} from './resources.js';
import {
  coveredRevisions,
  readCoverage,
  signReadToken,
  type Coverage,
  type ReadTokenContext,
} from './read-token.js';
import {
  applyCreateTopic,
  applyDeleteTopic,
  applyUpdateTopic,
  checkTopicFreshness,
  getTopic,
  isTopicChange,
  isTopicOp,
  listTopics,
  loadTopicRows,
  parseTopicChange,
  type ParsedTopicChange,
  type TopicRow,
} from './topics.js';
import {
  writeError,
  type ApplyChangesResult,
  type CareerDirectionItem,
  type CommitmentItem,
  type CommitmentSummary,
  type GoalItem,
  type GoalSummary,
  type ListResult,
  type Operations,
  type PeriodItem,
  type PeriodSummary,
  type ReadResult,
  type ResourceItem,
  type ResourceSummary,
  type TopicItem,
  type TopicSummary,
  type WriteError,
} from './types.js';

const CAREER_DIRECTION_ID = 'career_direction';

const setCareerDirectionSchema = z
  .object({
    op: z.literal('set_career_direction'),
    data: z
      .object({
        text: z.string().max(1000, 'text must be at most 1000 characters').nullable(),
      })
      .strict(),
  })
  .strict();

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

    listGoals(request?: unknown): ListResult<GoalSummary> {
      return listGoals(db, context, request);
    },

    getGoal(id: unknown): ReadResult<GoalItem> {
      return getGoal(db, context, id);
    },

    listCommitments(request?: unknown): ListResult<CommitmentSummary> {
      return listCommitments(db, context, request);
    },

    getCommitment(id: unknown): ReadResult<CommitmentItem> {
      return getCommitment(db, context, id);
    },

    listPeriods(request?: unknown): ListResult<PeriodSummary> {
      return listPeriods(db, context, request, today);
    },

    getPeriod(id: unknown): ReadResult<PeriodItem> {
      return getPeriod(db, context, id);
    },

    listTopics(request?: unknown): ListResult<TopicSummary> {
      return listTopics(db, context, request);
    },

    getTopic(id: unknown): ReadResult<TopicItem> {
      return getTopic(db, context, id);
    },

    listResources(request?: unknown): ListResult<ResourceSummary> {
      return listResources(db, context, request);
    },

    getResource(id: unknown): ReadResult<ResourceItem> {
      return getResource(db, context, id);
    },

    applyChanges(request: unknown): ApplyChangesResult {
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

      const parsed: ParsedChange[] = [];
      const errors: WriteError[] = [];
      const refs = new Set<string>();
      for (let index = 0; index < changes.length; index += 1) {
        const result = parseChange(changes[index], index);
        if ('error' in result) {
          errors.push(result.error);
          continue;
        }
        const change = result.change;
        const ref = 'ref' in change ? change.ref : undefined;
        if (ref !== undefined) {
          if (refs.has(ref)) {
            errors.push(
              writeError(
                index,
                'VALIDATION_ERROR',
                `ref "${ref}" is used more than once in this request.`,
              ),
            );
          } else {
            refs.add(ref);
          }
        }
        parsed.push(change);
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

          const results = [];
          const bumpedGoals = new Set<number>();
          const bumpedPeriods = new Set<number>();
          const bumpedResources = new Set<number>();
          const bumpedTopics = new Set<number>();
          const bumpedCommitments = new Set<number>();
          const preWriteTopics = new Map(topicRows.map((row) => [row.id, row]));
          let careerBumped = false;
          for (let index = 0; index < parsed.length; index += 1) {
            const change = parsed[index];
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
              case 'create_goal':
                results.push(applyCreateGoal(tx, change, index));
                break;
              case 'create_period':
                results.push(applyCreatePeriod(tx, change, index));
                break;
              case 'create_commitment':
                results.push(applyCreateCommitment(tx, change, index));
                break;
              case 'update_goal': {
                const bump = !bumpedGoals.has(change.goalId);
                bumpedGoals.add(change.goalId);
                applyUpdateGoal(tx, change, bump);
                results.push({ change_index: index, id: change.id });
                break;
              }
              case 'delete_goal':
                applyDeleteGoal(tx, change);
                results.push({ change_index: index, id: change.id });
                break;
              case 'update_period': {
                const bump = !bumpedPeriods.has(change.periodId);
                bumpedPeriods.add(change.periodId);
                applyUpdatePeriod(tx, change, bump);
                results.push({ change_index: index, id: change.id });
                break;
              }
              case 'update_commitment': {
                const bump = !bumpedCommitments.has(change.commitmentId);
                bumpedCommitments.add(change.commitmentId);
                applyUpdateCommitment(tx, change, bump);
                results.push({ change_index: index, id: change.id });
                break;
              }
              case 'delete_period':
                applyDeletePeriod(tx, change);
                results.push({ change_index: index, id: change.id });
                break;
              case 'delete_commitment':
                applyDeleteCommitment(tx, change);
                results.push({ change_index: index, id: change.id });
                break;
              case 'create_resource':
                results.push(applyCreateResource(tx, change, index, today));
                break;
              case 'update_resource': {
                const bump = !bumpedResources.has(change.resourceId);
                bumpedResources.add(change.resourceId);
                applyUpdateResource(tx, change, bump);
                results.push({ change_index: index, id: change.id });
                break;
              }
              case 'delete_resource':
                applyDeleteResource(tx, change);
                results.push({ change_index: index, id: change.id });
                break;
              case 'create_topic': {
                const outcome = applyCreateTopic(tx, change, index, bumpedTopics);
                if ('error' in outcome) abort(outcome.error);
                results.push(outcome.result);
                break;
              }
              case 'update_topic': {
                const outcome = applyUpdateTopic(tx, change, index, bumpedTopics);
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
                  bumpedTopics,
                  bumpedCommitments,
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

/**
 * Checks every change against the pre-write snapshot before anything is written.
 * Returns the first failure so the whole transaction can bounce untouched.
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
  const deletedGoals = new Set<number>();
  const commitmentSnapshots = new Map<number, CommitmentSnapshot | null>();
  const effectiveCommitments = new Map<number, CommitmentEffective>();
  const deletedCommitments = new Set<number>();
  const periodSnapshots = new Map<number, { revision: number } | null>();
  const deletedPeriods = new Set<number>();
  const resourceSnapshots = new Map<number, ResourceSnapshot | null>();
  const deletedResources = new Set<number>();
  for (let index = 0; index < parsed.length; index += 1) {
    const change = parsed[index];
    if (change.op === 'set_career_direction') {
      const covered = coveredRevisions(coverage, 'career_direction', CAREER_DIRECTION_ID);
      if (!covered) {
        return writeError(index, 'READ_REQUIRED', 'Read the career direction before changing it.');
      }
      if (!covered.has(careerRevision as number)) {
        return writeError(
          index,
          'STALE_READ',
          'The career direction changed since it was read. Read it again before retrying.',
        );
      }
      continue;
    }
    if (isTopicChange(change)) {
      const stale = checkTopicFreshness(topicRows, coverage, change, index);
      if (stale) return stale;
      continue;
    }
    if (
      change.op === 'create_goal' ||
      change.op === 'create_period' ||
      change.op === 'create_resource'
    ) {
      continue;
    }
    if (change.op === 'create_commitment') {
      const invalid = checkCommitmentRules(
        commitmentCreateValues(change.data),
        index,
        'VALIDATION_ERROR',
      );
      if (invalid) return invalid;
      continue;
    }

    if (change.op === 'update_goal' || change.op === 'delete_goal') {
      if (deletedGoals.has(change.goalId)) {
        return writeError(index, 'NOT_FOUND', 'This goal no longer exists.');
      }
      let snapshot = goalSnapshots.get(change.goalId);
      if (snapshot === undefined) {
        snapshot = goalSnapshot(tx, change.goalId);
        goalSnapshots.set(change.goalId, snapshot);
      }
      if (!snapshot) return writeError(index, 'NOT_FOUND', 'This goal no longer exists.');

      const stale = checkGoalFreshness(coverage, change.goalId, snapshot.revision, index);
      if (stale) return stale;
      if (change.op === 'delete_goal') deletedGoals.add(change.goalId);
      continue;
    }

    if (change.op === 'update_period' || change.op === 'delete_period') {
      if (deletedPeriods.has(change.periodId)) {
        return writeError(index, 'NOT_FOUND', 'This period no longer exists.');
      }
      let periodRow = periodSnapshots.get(change.periodId);
      if (periodRow === undefined) {
        periodRow = periodSnapshot(tx, change.periodId);
        periodSnapshots.set(change.periodId, periodRow);
      }
      if (!periodRow) return writeError(index, 'NOT_FOUND', 'This period no longer exists.');

      const stalePeriod = checkPeriodFreshness(
        coverage,
        change.periodId,
        periodRow.revision,
        index,
      );
      if (stalePeriod) return stalePeriod;
      if (change.op === 'delete_period') deletedPeriods.add(change.periodId);
      continue;
    }

    if (change.op === 'update_commitment' || change.op === 'delete_commitment') {
      if (deletedCommitments.has(change.commitmentId)) {
        return writeError(index, 'NOT_FOUND', 'This commitment no longer exists.');
      }
      let snapshot = commitmentSnapshots.get(change.commitmentId);
      if (snapshot === undefined) {
        snapshot = commitmentSnapshot(tx, change.commitmentId);
        commitmentSnapshots.set(change.commitmentId, snapshot);
      }
      if (!snapshot) return writeError(index, 'NOT_FOUND', 'This commitment no longer exists.');

      const stale = checkCommitmentFreshness(
        coverage,
        change.commitmentId,
        snapshot.revision,
        index,
      );
      if (stale) return stale;

      if (change.op === 'delete_commitment') {
        deletedCommitments.add(change.commitmentId);
        continue;
      }

      const current = effectiveCommitments.get(change.commitmentId) ?? {
        state: snapshot.state,
        type: snapshot.type,
        startedDate: snapshot.startedDate,
        finishedDate: snapshot.finishedDate,
        courseCode: snapshot.courseCode,
        credits: snapshot.credits,
      };
      const next = nextCommitmentEffective(current, change.data);
      const invalid = checkCommitmentRules(next, index, 'CONFLICT');
      if (invalid) return invalid;
      effectiveCommitments.set(change.commitmentId, next);
      continue;
    }

    if (deletedResources.has(change.resourceId)) {
      return writeError(index, 'NOT_FOUND', 'This resource no longer exists.');
    }
    let resource = resourceSnapshots.get(change.resourceId);
    if (resource === undefined) {
      resource = resourceSnapshot(tx, change.resourceId);
      resourceSnapshots.set(change.resourceId, resource);
    }
    if (!resource) return writeError(index, 'NOT_FOUND', 'This resource no longer exists.');

    const staleResource = checkResourceFreshness(
      coverage,
      change.resourceId,
      resource.revision,
      index,
    );
    if (staleResource) return staleResource;
    if (change.op === 'delete_resource') {
      deletedResources.add(change.resourceId);
      continue;
    }
    const title = change.data.title === undefined ? resource.title : change.data.title;
    const url = change.data.url === undefined ? resource.url : change.data.url;
    if (title === null && url === null) {
      return writeError(index, 'VALIDATION_ERROR', 'A resource needs a title or a URL.');
    }
    resourceSnapshots.set(change.resourceId, { ...resource, title, url });
  }
  return undefined;
}

function parseChange(
  change: unknown,
  index: number,
): { change: ParsedChange } | { error: WriteError } {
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

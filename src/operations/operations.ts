import type BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { appMeta, careerDirection } from '../db/schema.js';
import { systemToday, type Today } from '../shared/today.js';
import {
  getCommitment,
  listCommitments,
  type CommitmentId,
  type ListCommitmentsRequest,
} from './commitments.js';
import { getGoal, listGoals, type GoalId, type ListGoalsRequest } from './goals.js';
import { CAREER_DIRECTION_ID } from './ids.js';
import { getPeriod, listPeriods, type ListPeriodsRequest, type PeriodId } from './periods.js';
import {
  getResource,
  listResources,
  type ListResourcesRequest,
  type ResourceId,
} from './resources.js';
import { signReadToken } from './read-token.js';
import { getOverview, type OverviewRequest } from './overview.js';
import {
  getTopic,
  getTopicOutline,
  listTopics,
  type ListTopicsRequest,
  type TopicId,
} from './topics.js';
import {
  type ApplyChangesResult,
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
  type TopicOutlineItem,
  type TopicSummary,
} from './types.js';
import { createWritePipeline, type ApplyChangesRequest } from './write-pipeline.js';

export { applyChangesRequest } from './write-pipeline.js';
export type { ApplyChangesRequest } from './write-pipeline.js';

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
  const context = { datasetId: meta.datasetId, key };
  const writePipeline = createWritePipeline(db, { context, today });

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

    getTopicOutline(): ReadResult<TopicOutlineItem> {
      return getTopicOutline(db, context);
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
      return writePipeline.applyChanges(request);
    },
  };
}

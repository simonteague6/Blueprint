import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import {
  careerDirection,
  commitmentPeriods,
  commitments,
  evaluations,
  goals,
  periods,
  resources,
  topics,
} from '../db/schema.js';
import type { Today } from '../shared/today.js';
import { CAREER_DIRECTION_ID, formatRecordId } from './ids.js';
import { noticeOf } from './notices.js';
import { signReadToken, type CoveredRecord, type ReadTokenContext } from './read-token.js';
import {
  type CommitmentCounts,
  type CommitmentState,
  type CommitmentType,
  type OverviewItem,
  type ReadResult,
  type TopicProficiency,
} from './types.js';

export type OverviewDatabase = BetterSQLite3Database;

const SUMMARY_CAP = 10;

export const overviewRequest = z.object({}).strict();

export type OverviewRequest = z.infer<typeof overviewRequest>;

/** Bounded orientation across the whole dataset; one token covers every record it shows. */
export function getOverview(
  db: OverviewDatabase,
  context: ReadTokenContext,
  request: OverviewRequest | undefined,
  today: Today,
): ReadResult<OverviewItem> {
  const parsed = overviewRequest.safeParse(request === undefined ? {} : request);
  if (!parsed.success) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid overview request.',
      },
    };
  }

  const localToday = today();

  const career = db
    .select({ text: careerDirection.text, revision: careerDirection.revision })
    .from(careerDirection)
    .where(eq(careerDirection.id, CAREER_DIRECTION_ID))
    .get();
  if (!career) throw new Error('The dataset has no career-direction record.');

  const goalRows = db
    .select({ id: goals.id, title: goals.title, revision: goals.revision })
    .from(goals)
    .orderBy(goals.id)
    .all();
  const commitmentRows = db
    .select({
      id: commitments.id,
      title: commitments.title,
      type: commitments.type,
      state: commitments.state,
      revision: commitments.revision,
    })
    .from(commitments)
    .orderBy(commitments.id)
    .all();
  const periodRows = db
    .select({
      id: periods.id,
      name: periods.name,
      startDate: periods.startDate,
      endDate: periods.endDate,
      revision: periods.revision,
    })
    .from(periods)
    .orderBy(periods.id)
    .all();
  const topicRows = db
    .select({
      id: topics.id,
      parentId: topics.parentId,
      name: topics.name,
      proficiency: topics.proficiency,
      revision: topics.revision,
    })
    .from(topics)
    .orderBy(topics.id)
    .all();
  const resourceRows = db.select({ id: resources.id }).from(resources).all();
  const evaluationRows = db.select({ resourceId: evaluations.resourceId }).from(evaluations).all();

  const activeRows = commitmentRows.filter((row) => row.state === 'active');
  const shownGoals = goalRows.slice(0, SUMMARY_CAP);
  const shownActive = activeRows.slice(0, SUMMARY_CAP);

  const currentRows = periodRows.filter(
    (row) => row.startDate <= localToday && row.endDate >= localToday,
  );
  const shownCurrent = currentRows.slice(0, SUMMARY_CAP);

  // One notice per placement across the whole plan: not_started in current periods
  // and ended_leftover in ended periods, so one commitment can contribute twice.
  const commitmentById = new Map(commitmentRows.map((row) => [row.id, row]));
  const periodById = new Map(periodRows.map((row) => [row.id, row]));
  let noticeCount = 0;
  for (const placement of db
    .select({ commitmentId: commitmentPeriods.commitmentId, periodId: commitmentPeriods.periodId })
    .from(commitmentPeriods)
    .all()) {
    const period = periodById.get(placement.periodId);
    const commitment = commitmentById.get(placement.commitmentId);
    if (!period || !commitment) continue;
    if (noticeOf(commitment.state as CommitmentState, period, localToday) !== null) {
      noticeCount += 1;
    }
  }

  const rootRows = topicRows.filter((row) => row.parentId === null);
  const shownRoots = rootRows.slice(0, SUMMARY_CAP);

  const item: OverviewItem = {
    career_direction: career.text,
    goals: {
      total: goalRows.length,
      items: shownGoals.map((row) => ({ id: formatRecordId('goal', row.id), title: row.title })),
    },
    active_commitments: {
      total: activeRows.length,
      items: shownActive.map((row) => ({
        id: formatRecordId('commitment', row.id),
        title: row.title,
        type: row.type as CommitmentType,
        state: row.state as CommitmentState,
      })),
    },
    commitment_counts: countsOf(commitmentRows),
    periods: {
      total: periodRows.length,
      current: {
        total: currentRows.length,
        items: shownCurrent.map((row) => ({
          id: formatRecordId('period', row.id),
          name: row.name,
        })),
      },
      notice_count: noticeCount,
    },
    knowledge: {
      total_topics: topicRows.length,
      total_roots: rootRows.length,
      roots: shownRoots.map((row) => ({
        id: formatRecordId('topic', row.id),
        name: row.name,
        proficiency: row.proficiency as TopicProficiency | null,
      })),
    },
    resources: {
      total: resourceRows.length,
      evaluated: evaluationRows.length,
    },
  };

  const covered: CoveredRecord[] = [
    { kind: 'career_direction', id: CAREER_DIRECTION_ID, revision: career.revision },
    ...shownGoals.map((row) => ({
      kind: 'goal',
      id: formatRecordId('goal', row.id),
      revision: row.revision,
    })),
    ...shownActive.map((row) => ({
      kind: 'commitment',
      id: formatRecordId('commitment', row.id),
      revision: row.revision,
    })),
    ...shownCurrent.map((row) => ({
      kind: 'period',
      id: formatRecordId('period', row.id),
      revision: row.revision,
    })),
    ...shownRoots.map((row) => ({
      kind: 'topic',
      id: formatRecordId('topic', row.id),
      revision: row.revision,
    })),
  ];
  return { item, read_token: signReadToken(context, covered) };
}

function countsOf(rows: ReadonlyArray<{ state: string }>): CommitmentCounts {
  const counts: CommitmentCounts = { planned: 0, active: 0, paused: 0, completed: 0, dropped: 0 };
  for (const row of rows) counts[row.state as CommitmentState] += 1;
  return counts;
}

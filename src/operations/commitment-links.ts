import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  commitmentGoals,
  commitmentPeriods,
  commitmentResources,
  commitmentTopics,
  goals,
  periods,
  resources,
  topics,
} from '../db/schema.js';
import { formatRecordId, type IdKind } from './ids.js';
import { coveredRevisions, type Coverage } from './read-token.js';
import {
  bumpGoalRevision,
  bumpPeriodRevision,
  bumpResourceRevision,
  bumpTopicRevision,
  type BumpedRevisions,
  type RevisionDatabase,
} from './revisions.js';
import { writeError, type WriteError } from './types.js';

export type LinkRole = 'main' | 'supporting';

/** Link fields as the writer accepts them, after request-local refs are resolved. */
export interface CommitmentLinkData {
  goal_ids?: number[];
  period_ids?: number[];
  topic_ids?: number[];
  main_resource_id?: number | null;
  supporting_resource_ids?: number[];
}

export interface CommitmentLinkSets {
  goals: Set<number>;
  periods: Set<number>;
  topics: Set<number>;
  resources: Map<number, LinkRole>;
}

export interface ChangedLinks {
  goals: number[];
  periods: number[];
  topics: number[];
  resources: number[];
}

export interface LinkAdditions {
  goals: number[];
  periods: number[];
  topics: number[];
  resources: number[];
}

export function emptyCommitmentLinks(): CommitmentLinkSets {
  return { goals: new Set(), periods: new Set(), topics: new Set(), resources: new Map() };
}

/** The commitment's current links, read before it is changed or deleted. */
export function loadCommitmentLinks(
  db: BetterSQLite3Database,
  commitmentId: number,
): CommitmentLinkSets {
  const links = emptyCommitmentLinks();
  for (const row of db
    .select({ goalId: commitmentGoals.goalId })
    .from(commitmentGoals)
    .where(eq(commitmentGoals.commitmentId, commitmentId))
    .all()) {
    links.goals.add(row.goalId);
  }
  for (const row of db
    .select({ periodId: commitmentPeriods.periodId })
    .from(commitmentPeriods)
    .where(eq(commitmentPeriods.commitmentId, commitmentId))
    .all()) {
    links.periods.add(row.periodId);
  }
  for (const row of db
    .select({ topicId: commitmentTopics.topicId })
    .from(commitmentTopics)
    .where(eq(commitmentTopics.commitmentId, commitmentId))
    .all()) {
    links.topics.add(row.topicId);
  }
  for (const row of db
    .select({ resourceId: commitmentResources.resourceId, role: commitmentResources.role })
    .from(commitmentResources)
    .where(eq(commitmentResources.commitmentId, commitmentId))
    .all()) {
    links.resources.set(row.resourceId, row.role as LinkRole);
  }
  return links;
}

/**
 * The complete link sets a write would leave, the links it adds, and the links
 * it changes. Additions are the only links that need their own read evidence.
 */
export function planCommitmentLinks(
  before: CommitmentLinkSets,
  data: CommitmentLinkData,
): { links: CommitmentLinkSets; added: LinkAdditions; changed: ChangedLinks } | { error: string } {
  const next = nextCommitmentLinks(before, data);
  if ('error' in next) return next;
  return {
    links: next.links,
    changed: next.changed,
    added: {
      goals: [...next.links.goals].filter((id) => !before.goals.has(id)),
      periods: [...next.links.periods].filter((id) => !before.periods.has(id)),
      topics: [...next.links.topics].filter((id) => !before.topics.has(id)),
      resources: [...next.links.resources.keys()].filter((id) => !before.resources.has(id)),
    },
  };
}

/** The complete link sets a write would leave, and which links changed. */
export function nextCommitmentLinks(
  before: CommitmentLinkSets,
  data: CommitmentLinkData,
): { links: CommitmentLinkSets; changed: ChangedLinks } | { error: string } {
  const links: CommitmentLinkSets = {
    goals: new Set(data.goal_ids ?? before.goals),
    periods: new Set(data.period_ids ?? before.periods),
    topics: new Set(data.topic_ids ?? before.topics),
    resources: new Map(),
  };

  const currentMain = [...before.resources].find(([, role]) => role === 'main')?.[0] ?? null;
  const currentSupporting = [...before.resources]
    .filter(([, role]) => role === 'supporting')
    .map(([id]) => id);
  const main = data.main_resource_id === undefined ? currentMain : data.main_resource_id;
  const supporting = new Set(data.supporting_resource_ids ?? currentSupporting);

  if (main !== null && supporting.has(main)) {
    return {
      error: 'main_resource_id must not also appear in supporting_resource_ids.',
    };
  }
  if (main !== null) links.resources.set(main, 'main');
  for (const id of supporting) links.resources.set(id, 'supporting');

  return {
    links,
    changed: {
      goals: changedMembers(before.goals, links.goals),
      periods: changedMembers(before.periods, links.periods),
      topics: changedMembers(before.topics, links.topics),
      resources: changedRoles(before.resources, links.resources),
    },
  };
}

/**
 * Replaces the supplied link fields and bumps every existing record whose link
 * changed. Request-local creations (negative placeholder IDs) are new records,
 * so they are not bumped.
 */
export function writeCommitmentLinks(
  db: RevisionDatabase,
  commitmentId: number,
  data: CommitmentLinkData,
  resolve: (id: number) => number,
  index: number,
  bumped: BumpedRevisions,
): { error: WriteError } | { changed: boolean } {
  const before = loadCommitmentLinks(db, commitmentId);
  const next = nextCommitmentLinks(before, data);
  if ('error' in next) return { error: writeError(index, 'VALIDATION_ERROR', next.error) };

  const goalsToLink = [...next.links.goals].map((goalId) => ({
    commitmentId,
    goalId: resolve(goalId),
  }));
  const periodsToLink = [...next.links.periods].map((periodId) => ({
    commitmentId,
    periodId: resolve(periodId),
  }));
  const topicsToLink = [...next.links.topics].map((topicId) => ({
    commitmentId,
    topicId: resolve(topicId),
  }));
  const resourcesToLink = [...next.links.resources].map(([resourceId, role]) => ({
    commitmentId,
    resourceId: resolve(resourceId),
    role,
  }));

  try {
    if (data.goal_ids !== undefined) {
      db.delete(commitmentGoals).where(eq(commitmentGoals.commitmentId, commitmentId)).run();
      if (goalsToLink.length > 0) db.insert(commitmentGoals).values(goalsToLink).run();
    }
    if (data.period_ids !== undefined) {
      db.delete(commitmentPeriods).where(eq(commitmentPeriods.commitmentId, commitmentId)).run();
      if (periodsToLink.length > 0) db.insert(commitmentPeriods).values(periodsToLink).run();
    }
    if (data.topic_ids !== undefined) {
      db.delete(commitmentTopics).where(eq(commitmentTopics.commitmentId, commitmentId)).run();
      if (topicsToLink.length > 0) db.insert(commitmentTopics).values(topicsToLink).run();
    }
    if (data.main_resource_id !== undefined || data.supporting_resource_ids !== undefined) {
      db.delete(commitmentResources)
        .where(eq(commitmentResources.commitmentId, commitmentId))
        .run();
      if (resourcesToLink.length > 0) {
        db.insert(commitmentResources).values(resourcesToLink).run();
      }
    }
  } catch (error) {
    if (isConstraintFailure(error)) {
      return {
        error: writeError(
          index,
          'CONFLICT',
          'A commitment can have at most one main resource, and no duplicate links.',
        ),
      };
    }
    throw error;
  }

  for (const id of next.changed.goals) {
    if (id > 0) bumpGoalRevision(db, resolve(id), bumped);
  }
  for (const id of next.changed.periods) {
    if (id > 0) bumpPeriodRevision(db, resolve(id), bumped);
  }
  for (const id of next.changed.topics) {
    if (id > 0) bumpTopicRevision(db, resolve(id), bumped);
  }
  for (const id of next.changed.resources) {
    if (id > 0) bumpResourceRevision(db, resolve(id), bumped);
  }
  const changed = Object.values(next.changed).some((ids) => ids.length > 0);
  return { changed };
}

/** A linked record must exist and its shown version must be current. */
export function checkLinkedRecord(
  db: BetterSQLite3Database,
  coverage: Coverage,
  kind: Exclude<IdKind, 'commitment'>,
  id: number,
  index: number,
): WriteError | undefined {
  const revision = linkedRecordRevision(db, kind, id);
  if (revision === undefined) {
    return writeError(index, 'NOT_FOUND', `This ${kind} no longer exists.`);
  }
  const covered = coveredRevisions(coverage, kind, formatRecordId(kind, id));
  if (!covered) {
    return writeError(index, 'READ_REQUIRED', `Read the ${kind} before linking it.`);
  }
  if (!covered.has(revision)) {
    return writeError(
      index,
      'STALE_READ',
      `The ${kind} changed since it was read. Read it again before retrying.`,
    );
  }
  return undefined;
}

function linkedRecordRevision(
  db: BetterSQLite3Database,
  kind: Exclude<IdKind, 'commitment'>,
  id: number,
): number | undefined {
  switch (kind) {
    case 'goal':
      return db.select({ revision: goals.revision }).from(goals).where(eq(goals.id, id)).get()
        ?.revision;
    case 'period':
      return db.select({ revision: periods.revision }).from(periods).where(eq(periods.id, id)).get()
        ?.revision;
    case 'resource':
      return db
        .select({ revision: resources.revision })
        .from(resources)
        .where(eq(resources.id, id))
        .get()?.revision;
    case 'topic':
      return db.select({ revision: topics.revision }).from(topics).where(eq(topics.id, id)).get()
        ?.revision;
  }
}

function changedMembers(before: Set<number>, after: Set<number>): number[] {
  const changed = new Set<number>();
  for (const id of before) if (!after.has(id)) changed.add(id);
  for (const id of after) if (!before.has(id)) changed.add(id);
  return [...changed];
}

function changedRoles(before: Map<number, LinkRole>, after: Map<number, LinkRole>): number[] {
  const changed: number[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(id) !== after.get(id)) changed.push(id);
  }
  return changed;
}

function isConstraintFailure(error: unknown): boolean {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.startsWith('SQLITE_CONSTRAINT');
}

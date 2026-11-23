import { eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { commitments, goals, periods, resources, topics } from '../db/schema.js';

export type RevisionDatabase = BetterSQLite3Database;

/** One per-kind set of records already bumped in this atomic call. */
export interface BumpedRevisions {
  goals: Set<number>;
  periods: Set<number>;
  resources: Set<number>;
  topics: Set<number>;
  commitments: Set<number>;
}

export function createBumpedRevisions(): BumpedRevisions {
  return {
    goals: new Set(),
    periods: new Set(),
    resources: new Set(),
    topics: new Set(),
    commitments: new Set(),
  };
}

export function bumpGoalRevision(db: RevisionDatabase, id: number, bumped: BumpedRevisions): void {
  if (bumped.goals.has(id)) return;
  bumped.goals.add(id);
  db.update(goals)
    .set({ revision: sql`${goals.revision} + 1` })
    .where(eq(goals.id, id))
    .run();
}

export function bumpPeriodRevision(
  db: RevisionDatabase,
  id: number,
  bumped: BumpedRevisions,
): void {
  if (bumped.periods.has(id)) return;
  bumped.periods.add(id);
  db.update(periods)
    .set({ revision: sql`${periods.revision} + 1` })
    .where(eq(periods.id, id))
    .run();
}

export function bumpResourceRevision(
  db: RevisionDatabase,
  id: number,
  bumped: BumpedRevisions,
): void {
  if (bumped.resources.has(id)) return;
  bumped.resources.add(id);
  db.update(resources)
    .set({ revision: sql`${resources.revision} + 1` })
    .where(eq(resources.id, id))
    .run();
}

export function bumpTopicRevision(db: RevisionDatabase, id: number, bumped: BumpedRevisions): void {
  if (bumped.topics.has(id)) return;
  bumped.topics.add(id);
  db.update(topics)
    .set({ revision: sql`${topics.revision} + 1` })
    .where(eq(topics.id, id))
    .run();
}

export function bumpCommitmentRevision(
  db: RevisionDatabase,
  id: number,
  bumped: BumpedRevisions,
): void {
  if (bumped.commitments.has(id)) return;
  bumped.commitments.add(id);
  db.update(commitments)
    .set({ revision: sql`${commitments.revision} + 1` })
    .where(eq(commitments.id, id))
    .run();
}

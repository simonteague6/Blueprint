import { eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { commitments, goals, periods, resources, topics } from '../db/schema.js';
import type { IdKind } from './ids.js';

export type RevisionDatabase = BetterSQLite3Database;

/** One set per kind, holding the records already bumped in this atomic call. */
export type BumpedRevisions = Record<IdKind, Set<number>>;

export function createBumpedRevisions(): BumpedRevisions {
  return {
    goal: new Set(),
    commitment: new Set(),
    period: new Set(),
    resource: new Set(),
    topic: new Set(),
  };
}

/** Ticks a record's revision once per atomic call, whatever path reaches it first. */
export function bumpRevision(
  db: RevisionDatabase,
  kind: IdKind,
  id: number,
  bumped: BumpedRevisions,
): void {
  const seen = bumped[kind];
  if (seen.has(id)) return;
  seen.add(id);
  incrementRevision(db, revisionTable(kind), id);
}

interface RevisionTable extends SQLiteTable {
  id: SQLiteColumn;
  revision: SQLiteColumn;
}

function revisionTable(kind: IdKind): RevisionTable {
  switch (kind) {
    case 'goal':
      return goals;
    case 'commitment':
      return commitments;
    case 'period':
      return periods;
    case 'resource':
      return resources;
    case 'topic':
      return topics;
  }
}

function incrementRevision(db: RevisionDatabase, table: RevisionTable, id: number): void {
  db.update(table)
    .set({ revision: sql`${table.revision} + 1` })
    .where(eq(table.id, id))
    .run();
}

import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { commitmentTopics, commitments, topics } from '../db/schema.js';
import { checkRecordFreshness } from './freshness.js';
import {
  formatRecordId,
  idInputSchema,
  markRefCreated,
  parseRecordId,
  recordIdSchema,
  requestIdOf,
  requiredRecordId,
  resolveIdInput,
  type IdInput,
  type RefTable,
} from './ids.js';
import { bumpRevision, type BumpedRevisions } from './revisions.js';
import { paginateRequest } from './cursor.js';
import {
  coverPage,
  signReadToken,
  type Coverage,
  type CoveredRecord,
  type ReadTokenContext,
} from './read-token.js';
import {
  writeError,
  type AppliedChange,
  type ListResult,
  type ReadResult,
  type TopicItem,
  type TopicOutlineItem,
  type TopicProficiency,
  type TopicSummary,
  type WriteError,
} from './types.js';

type TopicsDatabase = BetterSQLite3Database;

export interface TopicRow {
  id: number;
  parentId: number | null;
  name: string;
  proficiency: string | null;
  revision: number;
}

type TopicApplyOutcome = { result: AppliedChange } | { error: WriteError };

const TOPIC_ID_MESSAGE = 'id must be a topic ID such as topic_1';
const CYCLE_MESSAGE = 'A topic cannot be moved under itself or one of its descendants.';
const BRANCH_READ_MESSAGE = 'Read every topic in this branch before deleting it.';

const isSingleLine = (value: string) => !value.includes('\n') && !value.includes('\r');

const name = z
  .string()
  .trim()
  .min(1, 'name is required')
  .max(100, 'name must be at most 100 characters')
  .refine(isSingleLine, 'name must be a single line');

const proficiency = z.enum(['none', 'beginner', 'intermediate', 'advanced', 'expert']).nullable();

const writeParentId = idInputSchema('topic', 'parent_id must be a topic ID such as topic_1');
const readParentId = recordIdSchema('topic', 'parent_id must be a topic ID such as topic_1');

const createTopicChange = z
  .object({
    op: z.literal('create_topic'),
    ref: z.string().min(1, 'ref must be a non-empty string').optional(),
    data: z
      .object({
        name,
        proficiency: proficiency.optional(),
        parent_id: writeParentId.nullable().optional(),
      })
      .strict(),
  })
  .strict();

const updateTopicChange = z
  .object({
    op: z.literal('update_topic'),
    id: idInputSchema('topic', TOPIC_ID_MESSAGE),
    data: z
      .object({
        name: name.optional(),
        proficiency: proficiency.optional(),
        parent_id: writeParentId.nullable().optional(),
      })
      .strict(),
  })
  .strict();

const deleteTopicChange = z
  .object({
    op: z.literal('delete_topic'),
    id: idInputSchema('topic', TOPIC_ID_MESSAGE),
  })
  .strict();

export const topicIdSchema = recordIdSchema('topic', TOPIC_ID_MESSAGE);
export type TopicId = z.infer<typeof topicIdSchema>;

export const listTopicsRequest = z
  .object({
    parent_id: readParentId.optional(),
    subtree_id: readParentId.optional(),
    query: z.string().optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .strict()
  .refine((value) => !(value.parent_id !== undefined && value.subtree_id !== undefined), {
    message: 'parent_id and subtree_id cannot be used together',
  });

export type ListTopicsRequest = z.infer<typeof listTopicsRequest>;

export type RawTopicChange =
  | {
      op: 'create_topic';
      ref?: string;
      name: string;
      proficiency: TopicProficiency | null;
      parentId: IdInput | null;
    }
  | {
      op: 'update_topic';
      id: IdInput;
      data: {
        name?: string;
        proficiency?: TopicProficiency | null;
        parentId?: IdInput | null;
      };
    }
  | { op: 'delete_topic'; id: IdInput };

export type ParsedTopicChange =
  | {
      op: 'create_topic';
      ref?: string;
      requestId?: number;
      name: string;
      proficiency: TopicProficiency | null;
      parentId: number | null;
    }
  | {
      op: 'update_topic';
      topicId: number;
      data: {
        name?: string;
        proficiency?: TopicProficiency | null;
        parentId?: number | null;
      };
    }
  | { op: 'delete_topic'; topicId: number };

function parseTopicChange(
  change: unknown,
  index: number,
): { change: RawTopicChange } | { error: WriteError } {
  const op = (change as { op?: unknown }).op;
  if (op === 'create_topic') {
    const result = createTopicChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return {
      change: {
        op: 'create_topic',
        ...(result.data.ref === undefined ? {} : { ref: result.data.ref }),
        name: result.data.data.name,
        proficiency: result.data.data.proficiency ?? null,
        parentId:
          result.data.data.parent_id === undefined || result.data.data.parent_id === null
            ? null
            : result.data.data.parent_id,
      },
    };
  }
  if (op === 'update_topic') {
    const result = updateTopicChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    const data: Extract<RawTopicChange, { op: 'update_topic' }>['data'] = {};
    if (result.data.data.name !== undefined) data.name = result.data.data.name;
    if (result.data.data.proficiency !== undefined) {
      data.proficiency = result.data.data.proficiency;
    }
    if (result.data.data.parent_id !== undefined) {
      data.parentId = result.data.data.parent_id;
    }
    return { change: { op: 'update_topic', id: result.data.id, data } };
  }
  const result = deleteTopicChange.safeParse(change);
  if (!result.success) return invalid(result.error.issues[0]?.message, index);
  return { change: { op: 'delete_topic', id: result.data.id } };
}

/** Resolves request-local references and writes every ID as its numeric placeholder. */
function resolveTopicChange(
  change: RawTopicChange,
  index: number,
  refs: RefTable,
): { change: ParsedTopicChange } | { error: WriteError } {
  if (change.op === 'create_topic') {
    const requestId = requestIdOf(refs, change.ref);
    if (change.parentId === null) {
      markRefCreated(refs, change.ref);
      return {
        change: {
          ...change,
          ...(requestId === undefined ? {} : { requestId }),
          parentId: null,
        },
      };
    }
    const parent = resolveIdInput(refs, change.parentId, 'topic', index);
    if ('error' in parent) return parent;
    markRefCreated(refs, change.ref);
    return {
      change: {
        ...change,
        ...(requestId === undefined ? {} : { requestId }),
        parentId: parent.id,
      },
    };
  }
  const target = resolveIdInput(refs, change.id, 'topic', index);
  if ('error' in target) return target;
  if (change.op === 'update_topic') {
    const data: Extract<ParsedTopicChange, { op: 'update_topic' }>['data'] = {};
    if (change.data.name !== undefined) data.name = change.data.name;
    if (change.data.proficiency !== undefined) data.proficiency = change.data.proficiency;
    if (change.data.parentId !== undefined) {
      if (change.data.parentId === null) {
        data.parentId = null;
      } else {
        const parent = resolveIdInput(refs, change.data.parentId, 'topic', index);
        if ('error' in parent) return parent;
        data.parentId = parent.id;
      }
    }
    return { change: { op: 'update_topic', topicId: target.id, data } };
  }
  return { change: { op: 'delete_topic', topicId: target.id } };
}

/** Summaries for one page, with a token covering exactly the shown topics. */
export function listTopics(
  db: TopicsDatabase,
  context: ReadTokenContext,
  request?: ListTopicsRequest,
): ListResult<TopicSummary> {
  const parsed = listTopicsRequest.safeParse(request === undefined ? {} : request);
  if (!parsed.success) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid list request.',
      },
    };
  }

  const rows = loadTopicRows(db);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const parentIds = new Set(rows.flatMap((row) => (row.parentId === null ? [] : [row.parentId])));
  let scoped: TopicRow[];
  if (parsed.data.subtree_id !== undefined) {
    const rootId = topicIdOf(parsed.data.subtree_id);
    if (!byId.has(rootId)) return topicNotFound();
    const branch = new Set(branchIds(rows, rootId));
    scoped = rows.filter((row) => branch.has(row.id));
  } else if (parsed.data.parent_id !== undefined) {
    const scopeId = topicIdOf(parsed.data.parent_id);
    if (!byId.has(scopeId)) return topicNotFound();
    scoped = rows.filter((row) => row.parentId === scopeId);
  } else {
    scoped = parsed.data.query === undefined ? rows.filter((row) => row.parentId === null) : rows;
  }

  if (parsed.data.query !== undefined) {
    const search = parsed.data.query.toLowerCase();
    scoped = scoped.filter((row) => row.name.toLowerCase().includes(search));
  }

  const page = paginateRequest(scoped, 'topic', parsed.data);
  if ('error' in page) return page;

  return {
    items: page.items.map((row) => ({
      id: formatRecordId('topic', row.id),
      name: row.name,
      path: pathOf(byId, row.id),
      proficiency: row.proficiency as TopicProficiency | null,
      has_children: parentIds.has(row.id),
    })),
    read_token: coverPage(context, 'topic', page.items),
    next_cursor: page.next_cursor,
  };
}

/** One topic's own fields, its short references, and a token covering everything shown. */
export function getTopic(
  db: TopicsDatabase,
  context: ReadTokenContext,
  id: TopicId,
): ReadResult<TopicItem> {
  if (typeof id !== 'string') return topicNotFound();
  const topicId = parseRecordId('topic', id);
  if (topicId === undefined) return topicNotFound();

  const rows = loadTopicRows(db);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const row = byId.get(topicId);
  if (!row) return topicNotFound();

  const parent = row.parentId === null ? undefined : byId.get(row.parentId);
  const children = rows
    .filter((child) => child.parentId === topicId)
    .sort((left, right) => left.id - right.id);
  const linked = db
    .select({ id: commitments.id, title: commitments.title, revision: commitments.revision })
    .from(commitmentTopics)
    .innerJoin(commitments, eq(commitmentTopics.commitmentId, commitments.id))
    .where(eq(commitmentTopics.topicId, topicId))
    .orderBy(commitments.id)
    .all();
  const item: TopicItem = {
    id: formatRecordId('topic', row.id),
    name: row.name,
    proficiency: row.proficiency as TopicProficiency | null,
    parent: parent ? { id: formatRecordId('topic', parent.id), name: parent.name } : null,
    children: children.map((child) => ({
      id: formatRecordId('topic', child.id),
      name: child.name,
    })),
    commitments: linked.map((commitment) => ({
      id: formatRecordId('commitment', commitment.id),
      title: commitment.title,
    })),
  };
  return {
    item,
    read_token: signReadToken(context, [
      ...[row, ...(parent ? [parent] : []), ...children].map((covered) => ({
        kind: 'topic',
        id: formatRecordId('topic', covered.id),
        revision: covered.revision,
      })),
      ...linked.map((commitment) => ({
        kind: 'commitment',
        id: formatRecordId('commitment', commitment.id),
        revision: commitment.revision,
      })),
    ]),
  };
}

/** The whole tree flat in topic-id order, with one token covering every shown record. */
export function getTopicOutline(
  db: TopicsDatabase,
  context: ReadTokenContext,
): ReadResult<TopicOutlineItem> {
  const rows = loadOutlineRows(db);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const linked = db
    .select({
      topicId: commitmentTopics.topicId,
      id: commitments.id,
      title: commitments.title,
      revision: commitments.revision,
    })
    .from(commitmentTopics)
    .innerJoin(commitments, eq(commitmentTopics.commitmentId, commitments.id))
    .orderBy(commitmentTopics.topicId, commitments.id)
    .all();

  const covers: CoveredRecord[] = rows.map((row) => ({
    kind: 'topic',
    id: formatRecordId('topic', row.id),
    revision: row.revision,
  }));
  const coveredCommitments = new Set<number>();
  const commitmentsByTopic = new Map<number, Array<{ id: string; title: string }>>();
  for (const commitment of linked) {
    const group = commitmentsByTopic.get(commitment.topicId) ?? [];
    group.push({ id: formatRecordId('commitment', commitment.id), title: commitment.title });
    commitmentsByTopic.set(commitment.topicId, group);
    if (coveredCommitments.has(commitment.id)) continue;
    coveredCommitments.add(commitment.id);
    covers.push({
      kind: 'commitment',
      id: formatRecordId('commitment', commitment.id),
      revision: commitment.revision,
    });
  }

  return {
    item: {
      topics: rows.map((row) => {
        const parent = row.parentId === null ? undefined : byId.get(row.parentId);
        return {
          id: formatRecordId('topic', row.id),
          name: row.name,
          parent: parent ? { id: formatRecordId('topic', parent.id), name: parent.name } : null,
          proficiency: row.proficiency as TopicProficiency | null,
          revision: row.revision,
          commitments: commitmentsByTopic.get(row.id) ?? [],
        };
      }),
    },
    read_token: signReadToken(context, covers),
  };
}

function loadTopicRows(db: TopicsDatabase): TopicRow[] {
  return db
    .select({
      id: topics.id,
      parentId: topics.parentId,
      name: topics.name,
      proficiency: topics.proficiency,
      revision: topics.revision,
    })
    .from(topics)
    .all();
}

function loadOutlineRows(db: TopicsDatabase): TopicRow[] {
  return db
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
}

/**
 * Checks a topic change against the pre-write snapshot. Returns the failure that
 * should bounce the whole transaction.
 */
function checkTopicFreshness(
  rows: readonly TopicRow[],
  coverage: Coverage,
  change: ParsedTopicChange,
  index: number,
): WriteError | undefined {
  const byId = new Map(rows.map((row) => [row.id, row]));

  if (change.op === 'create_topic') {
    if (change.parentId === null || change.parentId < 0) return undefined;
    const parent = byId.get(change.parentId);
    if (!parent) return parentNotFound(index);
    return checkRecordFreshness(
      coverage,
      'topic',
      parent.id,
      parent.revision,
      index,
      'Read the parent topic before adding a subtopic.',
    );
  }

  const isNew = change.topicId < 0;
  const row = byId.get(change.topicId);
  if (!row && !isNew) return topicNotFoundError(index);

  if (row) {
    const own = checkRecordFreshness(coverage, 'topic', row.id, row.revision, index);
    if (own) return own;
  }

  if (change.op === 'delete_topic') {
    if (isNew) return undefined;
    for (const branchId of branchIds(rows, change.topicId)) {
      const branchRow = byId.get(branchId);
      if (!branchRow) continue;
      const branchError = checkRecordFreshness(
        coverage,
        'topic',
        branchRow.id,
        branchRow.revision,
        index,
        BRANCH_READ_MESSAGE,
      );
      if (branchError) return branchError;
    }
    return undefined;
  }

  const newParentId = change.data.parentId;
  if (newParentId === undefined || newParentId === row?.parentId) return undefined;
  if (newParentId === null || newParentId < 0) return undefined;

  const parent = byId.get(newParentId);
  if (!parent) return parentNotFound(index);
  const parentError = checkRecordFreshness(
    coverage,
    'topic',
    parent.id,
    parent.revision,
    index,
    'Read the new parent topic before moving a topic under it.',
  );
  if (parentError) return parentError;
  if (row && createsCycle(byId, row.id, newParentId)) {
    return writeError(index, 'CONFLICT', CYCLE_MESSAGE);
  }
  return undefined;
}

function applyCreateTopic(
  db: TopicsDatabase,
  change: Extract<ParsedTopicChange, { op: 'create_topic' }>,
  index: number,
  bumped: BumpedRevisions,
): TopicApplyOutcome {
  if (change.parentId !== null && !findTopicRow(db, change.parentId)) {
    return { error: parentNotFound(index) };
  }
  if (hasSiblingName(db, change.parentId, change.name)) {
    return { error: duplicateName(index, change.name) };
  }

  const row = db
    .insert(topics)
    .values({
      name: change.name,
      proficiency: change.proficiency,
      parentId: change.parentId,
    })
    .returning({ id: topics.id })
    .get();
  if (change.parentId !== null) bumpRevision(db, 'topic', change.parentId, bumped);

  return {
    result: {
      change_index: index,
      ...(change.ref === undefined ? {} : { ref: change.ref }),
      id: formatRecordId('topic', row.id),
    },
  };
}

function applyUpdateTopic(
  db: TopicsDatabase,
  change: Extract<ParsedTopicChange, { op: 'update_topic' }>,
  index: number,
  bumped: BumpedRevisions,
): TopicApplyOutcome {
  const current = findTopicRow(db, change.topicId);
  if (!current) return { error: topicNotFoundError(index) };

  const rows = loadTopicRows(db);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const newParentId = change.data.parentId === undefined ? current.parentId : change.data.parentId;
  const newName = change.data.name ?? current.name;
  const parentChanged = newParentId !== current.parentId;
  const nameChanged = change.data.name !== undefined && change.data.name !== current.name;

  if (newParentId !== null) {
    if (!byId.has(newParentId)) return { error: parentNotFound(index) };
    if (createsCycle(byId, current.id, newParentId)) {
      return { error: writeError(index, 'CONFLICT', CYCLE_MESSAGE) };
    }
  }
  if ((parentChanged || nameChanged) && hasSiblingName(db, newParentId, newName, current.id)) {
    return { error: duplicateName(index, newName) };
  }

  const values: {
    name?: string;
    proficiency?: TopicProficiency | null;
    parentId?: number | null;
  } = {};
  if (change.data.name !== undefined) values.name = change.data.name;
  if (change.data.proficiency !== undefined) values.proficiency = change.data.proficiency;
  if (change.data.parentId !== undefined) values.parentId = change.data.parentId;
  if (Object.keys(values).length > 0) {
    db.update(topics).set(values).where(eq(topics.id, current.id)).run();
  }
  bumpRevision(db, 'topic', current.id, bumped);

  if (parentChanged) {
    if (current.parentId !== null) bumpRevision(db, 'topic', current.parentId, bumped);
    if (newParentId !== null) bumpRevision(db, 'topic', newParentId, bumped);
  } else if (nameChanged && current.parentId !== null) {
    // A parent read shows its children's names, so a rename invalidates that read too.
    bumpRevision(db, 'topic', current.parentId, bumped);
  }

  return { result: { change_index: index, id: formatRecordId('topic', current.id) } };
}

function applyDeleteTopic(
  db: TopicsDatabase,
  change: Extract<ParsedTopicChange, { op: 'delete_topic' }>,
  index: number,
  preWriteTopics: ReadonlyMap<number, TopicRow>,
  coverage: Coverage,
  bumped: BumpedRevisions,
): TopicApplyOutcome {
  const current = findTopicRow(db, change.topicId);
  if (!current) return { error: topicNotFoundError(index) };

  const branch = branchIds(loadTopicRows(db), change.topicId);
  for (const branchId of branch) {
    const before = preWriteTopics.get(branchId);
    if (!before) continue;
    const branchError = checkRecordFreshness(
      coverage,
      'topic',
      before.id,
      before.revision,
      index,
      BRANCH_READ_MESSAGE,
    );
    if (branchError) return { error: branchError };
  }

  const linkedCommitments = db
    .selectDistinct({ id: commitmentTopics.commitmentId })
    .from(commitmentTopics)
    .where(inArray(commitmentTopics.topicId, branch))
    .all();

  db.delete(topics).where(eq(topics.id, change.topicId)).run();
  if (current.parentId !== null) bumpRevision(db, 'topic', current.parentId, bumped);
  for (const linked of linkedCommitments) {
    bumpRevision(db, 'commitment', linked.id, bumped);
  }

  return { result: { change_index: index, id: formatRecordId('topic', current.id) } };
}

function topicNotFound(): { error: { code: 'NOT_FOUND'; message: string } } {
  return { error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' } };
}

function topicNotFoundError(index: number): WriteError {
  return writeError(index, 'NOT_FOUND', 'This topic no longer exists.');
}

function parentNotFound(index: number): WriteError {
  return writeError(index, 'NOT_FOUND', 'This parent topic no longer exists.');
}

function duplicateName(index: number, duplicate: string): WriteError {
  return writeError(
    index,
    'CONFLICT',
    `A topic named "${duplicate}" already exists at this level.`,
  );
}

function findTopicRow(db: TopicsDatabase, id: number): TopicRow | undefined {
  return db
    .select({
      id: topics.id,
      parentId: topics.parentId,
      name: topics.name,
      proficiency: topics.proficiency,
      revision: topics.revision,
    })
    .from(topics)
    .where(eq(topics.id, id))
    .get();
}

function hasSiblingName(
  db: TopicsDatabase,
  parent: number | null,
  siblingName: string,
  excludeId?: number,
): boolean {
  const conditions = [
    parent === null ? isNull(topics.parentId) : eq(topics.parentId, parent),
    sql`${topics.name} = ${siblingName} COLLATE NOCASE`,
  ];
  if (excludeId !== undefined) conditions.push(ne(topics.id, excludeId));
  return (
    db
      .select({ id: topics.id })
      .from(topics)
      .where(and(...conditions))
      .get() !== undefined
  );
}

function branchTopicIds(rows: readonly TopicRow[], rootId: number): number[] {
  return branchIds(rows, rootId);
}

function branchIds(rows: readonly TopicRow[], rootId: number): number[] {
  const children = new Map<number, number[]>();
  for (const row of rows) {
    if (row.parentId === null) continue;
    const group = children.get(row.parentId);
    if (group) group.push(row.id);
    else children.set(row.parentId, [row.id]);
  }

  const ids: number[] = [];
  const seen = new Set<number>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop() as number;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    for (const child of children.get(id) ?? []) stack.push(child);
  }
  return ids;
}

function pathOf(byId: ReadonlyMap<number, TopicRow>, id: number): string {
  const names: string[] = [];
  const seen = new Set<number>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    names.push(current.name);
    current = current.parentId === null ? undefined : byId.get(current.parentId);
  }
  return names.reverse().join('/');
}

function createsCycle(
  byId: ReadonlyMap<number, TopicRow>,
  id: number,
  newParentId: number,
): boolean {
  const seen = new Set<number>();
  let cursor: number | null = newParentId;
  while (cursor !== null && !seen.has(cursor)) {
    if (cursor === id) return true;
    seen.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return false;
}

function topicIdOf(id: string): number {
  return requiredRecordId('topic', id);
}

function invalid(message: string | undefined, index: number) {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid topic change.') };
}

/** Write stages the pipeline table wires for topics. */
export const topicWrites = {
  parse: parseTopicChange,
  resolve: resolveTopicChange,
  loadRows: loadTopicRows,
  checkFreshness: checkTopicFreshness,
  branchIds: branchTopicIds,
  applyCreate: applyCreateTopic,
  applyUpdate: applyUpdateTopic,
  applyDelete: applyDeleteTopic,
};

import { eq, sql, type SQL } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { evaluations, resources } from '../db/schema.js';
import type { Today } from '../shared/today.js';
import { paginate } from './cursor.js';
import {
  coveredRevisions,
  signReadToken,
  type Coverage,
  type ReadTokenContext,
} from './read-token.js';
import {
  writeError,
  type AppliedChange,
  type ListResult,
  type ReadResult,
  type ResourceEvaluation,
  type ResourceItem,
  type ResourceSummary,
  type WriteError,
} from './types.js';

export type ResourcesDatabase = BetterSQLite3Database;

const RESOURCE_ID = /^resource_([1-9]\d*)$/;

const isSingleLine = (value: string) => !value.includes('\n') && !value.includes('\r');

const localDate = (field: string) =>
  z.string().refine(isLocalDate, `${field} must be a local date such as 2026-11-21`);

function isLocalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const resourceTitle = z
  .string()
  .min(1, 'title must be a non-empty string')
  .max(200, 'title must be at most 200 characters')
  .refine(isSingleLine, 'title must be a single line');

const resourceUrl = z
  .string()
  .min(1, 'url must be a non-empty string')
  .max(2048, 'url must be at most 2048 characters');

const resourceNote = z
  .string()
  .max(280, 'note must be at most 280 characters')
  .refine(isSingleLine, 'note must be a single line');

const prose = (field: string) =>
  z
    .string()
    .max(280, `${field} must be at most 280 characters`)
    .refine(isSingleLine, `${field} must be a single line`);

const inspectedPair = z
  .object({
    label: z
      .string()
      .min(1, 'inspected label must be a non-empty string')
      .max(200, 'inspected label must be at most 200 characters')
      .refine(isSingleLine, 'inspected label must be a single line'),
    url: z
      .string()
      .min(1, 'inspected url must be a non-empty string')
      .max(2048, 'inspected url must be at most 2048 characters'),
  })
  .strict();

const evaluation = z
  .object({
    review_date: localDate('review_date'),
    verdict: prose('verdict'),
    prerequisites: prose('prerequisites'),
    overlap: prose('overlap'),
    cost_time: prose('cost_time'),
    inspected: z.array(inspectedPair).max(5, 'inspected must have at most 5 entries'),
    not_inspected: prose('not_inspected'),
    revisit: prose('revisit').nullable().optional(),
  })
  .strict();

const createResourceData = z
  .object({
    title: resourceTitle.nullable().optional(),
    url: resourceUrl.nullable().optional(),
    note: resourceNote.nullable().optional(),
    saved_date: localDate('saved_date').optional(),
    latest_evaluation: evaluation.nullable().optional(),
  })
  .strict()
  .refine((data) => (data.title ?? null) !== null || (data.url ?? null) !== null, {
    message: 'A resource needs a title or a URL.',
  });

const updateResourceData = z
  .object({
    title: resourceTitle.nullable().optional(),
    url: resourceUrl.nullable().optional(),
    note: resourceNote.nullable().optional(),
    saved_date: localDate('saved_date').optional(),
    latest_evaluation: evaluation.nullable().optional(),
  })
  .strict();

const createResourceChange = z
  .object({
    op: z.literal('create_resource'),
    ref: z.string().min(1, 'ref must be a non-empty string').optional(),
    data: createResourceData,
  })
  .strict();

const updateResourceChange = z
  .object({
    op: z.literal('update_resource'),
    id: z.string().regex(RESOURCE_ID, 'id must be a resource ID such as resource_1'),
    data: updateResourceData,
  })
  .strict();

const deleteResourceChange = z
  .object({
    op: z.literal('delete_resource'),
    id: z.string().regex(RESOURCE_ID, 'id must be a resource ID such as resource_1'),
  })
  .strict();

const listResourcesRequest = z
  .object({
    query: z.string().optional(),
    url: z.string().optional(),
    evaluated: z.boolean().optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .strict();

type EvaluationInput = z.infer<typeof evaluation>;

export type ParsedResourceChange =
  | { op: 'create_resource'; ref?: string; data: z.infer<typeof createResourceData> }
  | {
      op: 'update_resource';
      id: string;
      resourceId: number;
      data: z.infer<typeof updateResourceData>;
    }
  | { op: 'delete_resource'; id: string; resourceId: number };

export function isResourceOp(op: unknown): boolean {
  return op === 'create_resource' || op === 'update_resource' || op === 'delete_resource';
}

export function parseResourceChange(
  change: unknown,
  index: number,
): { change: ParsedResourceChange } | { error: WriteError } {
  const op = (change as { op?: unknown }).op;
  if (op === 'create_resource') {
    const result = createResourceChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return {
      change: {
        op: 'create_resource',
        ...(result.data.ref === undefined ? {} : { ref: result.data.ref }),
        data: result.data.data,
      },
    };
  }
  if (op === 'update_resource') {
    const result = updateResourceChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return {
      change: {
        op: 'update_resource',
        id: result.data.id,
        resourceId: resourceIdOf(result.data.id),
        data: result.data.data,
      },
    };
  }
  const result = deleteResourceChange.safeParse(change);
  if (!result.success) return invalid(result.error.issues[0]?.message, index);
  return {
    change: {
      op: 'delete_resource',
      id: result.data.id,
      resourceId: resourceIdOf(result.data.id),
    },
  };
}

/** Summaries for one page, with a token covering exactly the shown resources. */
export function listResources(
  db: ResourcesDatabase,
  context: ReadTokenContext,
  request: unknown,
): ListResult<ResourceSummary> {
  const parsed = listResourcesRequest.safeParse(request === undefined ? {} : request);
  if (!parsed.success) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid list request.',
      },
    };
  }

  const { query, url, evaluated } = parsed.data;
  const rows = db
    .select({
      id: resources.id,
      title: resources.title,
      url: resources.url,
      savedDate: resources.savedDate,
      revision: resources.revision,
      evaluated: evaluations.resourceId,
    })
    .from(resources)
    .leftJoin(evaluations, eq(evaluations.resourceId, resources.id))
    .all();

  let matches = rows;
  if (query !== undefined) {
    const search = query.toLowerCase();
    matches = matches.filter(
      (row) => row.title !== null && row.title.toLowerCase().includes(search),
    );
  }
  if (url !== undefined) matches = matches.filter((row) => row.url === url);
  if (evaluated !== undefined) {
    matches = matches.filter((row) => (row.evaluated !== null) === evaluated);
  }

  const page = paginate(matches, {
    collection: 'resource',
    query: { query, url, evaluated },
    limit: parsed.data.limit,
    cursor: parsed.data.cursor,
  });
  if ('error' in page) return page;

  return {
    items: page.items.map((row) => ({
      id: formatResourceId(row.id),
      title: row.title,
      url: row.url,
      saved_date: row.savedDate,
      evaluated: row.evaluated !== null,
    })),
    read_token: signReadToken(
      context,
      page.items.map((row) => ({
        kind: 'resource',
        id: formatResourceId(row.id),
        revision: row.revision,
      })),
    ),
    next_cursor: page.next_cursor,
  };
}

/** One resource's fields, its latest evaluation, and a token covering it. */
export function getResource(
  db: ResourcesDatabase,
  context: ReadTokenContext,
  id: unknown,
): ReadResult<ResourceItem> {
  const resourceId = typeof id === 'string' ? parseResourceId(id) : undefined;
  if (resourceId === undefined) return resourceNotFound();

  const row = db.select().from(resources).where(eq(resources.id, resourceId)).get();
  if (!row) return resourceNotFound();

  const evaluationRow = db
    .select()
    .from(evaluations)
    .where(eq(evaluations.resourceId, resourceId))
    .get();

  const item: ResourceItem = {
    id: formatResourceId(row.id),
    title: row.title,
    url: row.url,
    note: row.note,
    saved_date: row.savedDate,
    latest_evaluation: evaluationRow ? evaluationOf(evaluationRow) : null,
    commitments: [],
  };
  return {
    item,
    read_token: signReadToken(context, [{ kind: 'resource', id: item.id, revision: row.revision }]),
  };
}

export interface ResourceSnapshot {
  revision: number;
  title: string | null;
  url: string | null;
}

/** The resource's pre-write state, or null when it does not exist. */
export function resourceSnapshot(
  db: ResourcesDatabase,
  resourceId: number,
): ResourceSnapshot | null {
  return (
    db
      .select({
        revision: resources.revision,
        title: resources.title,
        url: resources.url,
      })
      .from(resources)
      .where(eq(resources.id, resourceId))
      .get() ?? null
  );
}

export function checkResourceFreshness(
  coverage: Coverage,
  resourceId: number,
  revision: number,
  index: number,
): WriteError | undefined {
  const covered = coveredRevisions(coverage, 'resource', formatResourceId(resourceId));
  if (!covered) return writeError(index, 'READ_REQUIRED', 'Read the resource before changing it.');
  if (!covered.has(revision)) {
    return writeError(
      index,
      'STALE_READ',
      'The resource changed since it was read. Read it again before retrying.',
    );
  }
  return undefined;
}

export function applyCreateResource(
  db: ResourcesDatabase,
  change: Extract<ParsedResourceChange, { op: 'create_resource' }>,
  index: number,
  today: Today,
): AppliedChange {
  const row = db
    .insert(resources)
    .values({
      title: change.data.title ?? null,
      url: change.data.url ?? null,
      note: change.data.note ?? null,
      savedDate: change.data.saved_date ?? today(),
    })
    .returning({ id: resources.id })
    .get();
  if (change.data.latest_evaluation) {
    writeEvaluation(db, row.id, change.data.latest_evaluation);
  }
  return {
    change_index: index,
    ...(change.ref === undefined ? {} : { ref: change.ref }),
    id: formatResourceId(row.id),
  };
}

export function applyUpdateResource(
  db: ResourcesDatabase,
  change: Extract<ParsedResourceChange, { op: 'update_resource' }>,
  bumpRevision: boolean,
): void {
  const values: {
    title?: string | null;
    url?: string | null;
    note?: string | null;
    savedDate?: string;
    revision?: number | SQL;
  } = {};
  if (change.data.title !== undefined) values.title = change.data.title;
  if (change.data.url !== undefined) values.url = change.data.url;
  if (change.data.note !== undefined) values.note = change.data.note;
  if (change.data.saved_date !== undefined) values.savedDate = change.data.saved_date;
  if (bumpRevision) values.revision = sql`${resources.revision} + 1`;

  db.update(resources).set(values).where(eq(resources.id, change.resourceId)).run();
  if (change.data.latest_evaluation !== undefined) {
    writeEvaluation(db, change.resourceId, change.data.latest_evaluation);
  }
}

export function applyDeleteResource(
  db: ResourcesDatabase,
  change: Extract<ParsedResourceChange, { op: 'delete_resource' }>,
): void {
  db.delete(resources).where(eq(resources.id, change.resourceId)).run();
}

export function resourceNotFound(): {
  error: { code: 'NOT_FOUND'; message: string };
} {
  return { error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' } };
}

function writeEvaluation(
  db: ResourcesDatabase,
  resourceId: number,
  evaluationInput: EvaluationInput | null,
): void {
  if (evaluationInput === null) {
    db.delete(evaluations).where(eq(evaluations.resourceId, resourceId)).run();
    return;
  }
  const fields = {
    reviewDate: evaluationInput.review_date,
    verdict: evaluationInput.verdict,
    prerequisites: evaluationInput.prerequisites,
    overlap: evaluationInput.overlap,
    costTime: evaluationInput.cost_time,
    inspected: JSON.stringify(evaluationInput.inspected),
    notInspected: evaluationInput.not_inspected,
    revisit: evaluationInput.revisit ?? null,
  };
  db.insert(evaluations)
    .values({ resourceId, ...fields })
    .onConflictDoUpdate({ target: evaluations.resourceId, set: fields })
    .run();
}

function evaluationOf(row: typeof evaluations.$inferSelect): ResourceEvaluation {
  return {
    review_date: row.reviewDate,
    verdict: row.verdict,
    prerequisites: row.prerequisites,
    overlap: row.overlap,
    cost_time: row.costTime,
    inspected: JSON.parse(row.inspected) as Array<{ label: string; url: string }>,
    not_inspected: row.notInspected,
    revisit: row.revisit,
  };
}

function resourceIdOf(id: string): number {
  const match = RESOURCE_ID.exec(id);
  if (!match) throw new Error(`Invalid resource ID: ${id}`);
  return Number(match[1]);
}

function formatResourceId(id: number): string {
  return `resource_${id}`;
}

function parseResourceId(id: string): number | undefined {
  const match = RESOURCE_ID.exec(id);
  return match ? Number(match[1]) : undefined;
}

function invalid(message: string | undefined, index: number) {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid resource change.') };
}

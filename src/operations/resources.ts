import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { commitmentResources, commitments, evaluations, resources } from '../db/schema.js';
import type { Today } from '../shared/today.js';
import {
  idInputSchema,
  markRefCreated,
  requestIdOf,
  resolveIdInput,
  type IdInput,
  type RefTable,
} from './ids.js';
import { bumpCommitmentRevision, bumpResourceRevision, type BumpedRevisions } from './revisions.js';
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
    id: idInputSchema('resource'),
    data: updateResourceData,
  })
  .strict();

const deleteResourceChange = z
  .object({
    op: z.literal('delete_resource'),
    id: idInputSchema('resource'),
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

export type RawResourceChange =
  | { op: 'create_resource'; ref?: string; data: z.infer<typeof createResourceData> }
  | { op: 'update_resource'; id: IdInput; data: z.infer<typeof updateResourceData> }
  | { op: 'delete_resource'; id: IdInput };

export type ParsedResourceChange =
  | {
      op: 'create_resource';
      ref?: string;
      requestId?: number;
      data: z.infer<typeof createResourceData>;
    }
  | { op: 'update_resource'; resourceId: number; data: z.infer<typeof updateResourceData> }
  | { op: 'delete_resource'; resourceId: number };

export function isResourceOp(op: unknown): boolean {
  return op === 'create_resource' || op === 'update_resource' || op === 'delete_resource';
}

export function parseResourceChange(
  change: unknown,
  index: number,
): { change: RawResourceChange } | { error: WriteError } {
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
    return { change: { op: 'update_resource', id: result.data.id, data: result.data.data } };
  }
  const result = deleteResourceChange.safeParse(change);
  if (!result.success) return invalid(result.error.issues[0]?.message, index);
  return { change: { op: 'delete_resource', id: result.data.id } };
}

/** Resolves request-local references and writes every ID as its numeric placeholder. */
export function resolveResourceChange(
  change: RawResourceChange,
  index: number,
  refs: RefTable,
): { change: ParsedResourceChange } | { error: WriteError } {
  if (change.op === 'create_resource') {
    const requestId = requestIdOf(refs, change.ref);
    markRefCreated(refs, change.ref);
    return {
      change: {
        op: 'create_resource',
        ...(change.ref === undefined ? {} : { ref: change.ref }),
        ...(requestId === undefined ? {} : { requestId }),
        data: change.data,
      },
    };
  }
  const target = resolveIdInput(refs, change.id, 'resource', index);
  if ('error' in target) return target;
  if (change.op === 'update_resource') {
    return { change: { op: 'update_resource', resourceId: target.id, data: change.data } };
  }
  return { change: { op: 'delete_resource', resourceId: target.id } };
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

  const linked = db
    .select({
      id: commitments.id,
      title: commitments.title,
      role: commitmentResources.role,
      revision: commitments.revision,
    })
    .from(commitmentResources)
    .innerJoin(commitments, eq(commitmentResources.commitmentId, commitments.id))
    .where(eq(commitmentResources.resourceId, resourceId))
    .orderBy(commitments.id)
    .all();

  const item: ResourceItem = {
    id: formatResourceId(row.id),
    title: row.title,
    url: row.url,
    note: row.note,
    saved_date: row.savedDate,
    latest_evaluation: evaluationRow ? evaluationOf(evaluationRow) : null,
    commitments: linked.map((commitment) => ({
      id: `commitment_${commitment.id}`,
      title: commitment.title,
      role: commitment.role as 'main' | 'supporting',
    })),
  };
  return {
    item,
    read_token: signReadToken(context, [
      { kind: 'resource', id: item.id, revision: row.revision },
      ...linked.map((commitment) => ({
        kind: 'commitment',
        id: `commitment_${commitment.id}`,
        revision: commitment.revision,
      })),
    ]),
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
  bumped: BumpedRevisions,
): void {
  const values: {
    title?: string | null;
    url?: string | null;
    note?: string | null;
    savedDate?: string;
  } = {};
  const data = change.data;
  if (data.title !== undefined) values.title = data.title;
  if (data.url !== undefined) values.url = data.url;
  if (data.note !== undefined) values.note = data.note;
  if (data.saved_date !== undefined) values.savedDate = data.saved_date;

  if (Object.keys(values).length > 0) {
    db.update(resources).set(values).where(eq(resources.id, change.resourceId)).run();
  }
  if (data.latest_evaluation !== undefined) {
    writeEvaluation(db, change.resourceId, data.latest_evaluation);
  }
  if (Object.keys(values).length > 0 || data.latest_evaluation !== undefined) {
    bumpResourceRevision(db, change.resourceId, bumped);
  }
}

export function applyDeleteResource(
  db: ResourcesDatabase,
  change: Extract<ParsedResourceChange, { op: 'delete_resource' }>,
  bumped: BumpedRevisions,
): void {
  const linked = db
    .selectDistinct({ id: commitmentResources.commitmentId })
    .from(commitmentResources)
    .where(eq(commitmentResources.resourceId, change.resourceId))
    .all();
  db.delete(resources).where(eq(resources.id, change.resourceId)).run();
  for (const commitment of linked) bumpCommitmentRevision(db, commitment.id, bumped);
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

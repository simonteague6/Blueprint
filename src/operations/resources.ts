import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { commitmentResources, commitments, evaluations, resources } from '../db/schema.js';
import type { Today } from '../shared/today.js';
import {
  formatRecordId,
  idInputSchema,
  markRefCreated,
  parseRecordId,
  recordIdSchema,
  requestIdOf,
  resolveIdInput,
  type IdInput,
  type RefTable,
} from './ids.js';
import { bumpRevision, type BumpedRevisions } from './revisions.js';
import { calendarDate } from './dates.js';
import {
  EVALUATION_SECTION_MAX,
  RESOURCE_NOTE_MAX,
  RESOURCE_TITLE_MAX,
  RESOURCE_URL_MAX,
} from './limits.js';
import { paginateRequest } from './cursor.js';
import { coverPage, signReadToken, type ReadTokenContext } from './read-token.js';
import {
  writeError,
  type AppliedChange,
  type CommitmentState,
  type ListResult,
  type ReadResult,
  type ResourceEvaluation,
  type ResourceItem,
  type ResourceSummary,
  type WriteError,
} from './types.js';

type ResourcesDatabase = BetterSQLite3Database;

const isSingleLine = (value: string) => !value.includes('\n') && !value.includes('\r');

/** Compact evaluation text: plain check marks such as U+2713 stay allowed. */
const compactText = /[\p{Extended_Pictographic}—;]/u;

const localDate = (field: string) =>
  calendarDate(field, `${field} must be a local date such as 2026-11-21`);

const resourceTitle = z
  .string()
  .min(1, 'title must be a non-empty string')
  .max(RESOURCE_TITLE_MAX, `title must be at most ${RESOURCE_TITLE_MAX} characters`)
  .refine(isSingleLine, 'title must be a single line');

const resourceUrl = z
  .string()
  .min(1, 'url must be a non-empty string')
  .max(RESOURCE_URL_MAX, `url must be at most ${RESOURCE_URL_MAX} characters`);

const resourceNote = z
  .string()
  .max(RESOURCE_NOTE_MAX, `note must be at most ${RESOURCE_NOTE_MAX} characters`)
  .refine(isSingleLine, 'note must be a single line');

const prose = (field: string) =>
  z
    .string()
    .max(EVALUATION_SECTION_MAX, `${field} must be at most ${EVALUATION_SECTION_MAX} characters`)
    .refine(isSingleLine, `${field} must be a single line`)
    .refine(
      (value) => !compactText.test(value),
      `${field} must not contain emoji, em dashes, or semicolons`,
    );

const inspectedPair = z
  .object({
    label: z
      .string()
      .min(1, 'inspected label must be a non-empty string')
      .max(RESOURCE_TITLE_MAX, `inspected label must be at most ${RESOURCE_TITLE_MAX} characters`)
      .refine(isSingleLine, 'inspected label must be a single line')
      .refine(
        (value) => !compactText.test(value),
        'inspected label must not contain emoji, em dashes, or semicolons',
      ),
    url: z
      .string()
      .min(1, 'inspected url must be a non-empty string')
      .max(RESOURCE_URL_MAX, `inspected url must be at most ${RESOURCE_URL_MAX} characters`),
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

export const resourceIdSchema = recordIdSchema('resource');
export type ResourceId = z.infer<typeof resourceIdSchema>;

export const listResourcesRequest = z
  .object({
    query: z.string().optional(),
    url: z.string().optional(),
    evaluated: z.boolean().optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .strict();

export type ListResourcesRequest = z.infer<typeof listResourcesRequest>;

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

function parseResourceChange(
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
function resolveResourceChange(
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
  request?: ListResourcesRequest,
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

  const page = paginateRequest(matches, 'resource', parsed.data);
  if ('error' in page) return page;

  return {
    items: page.items.map((row) => ({
      id: formatRecordId('resource', row.id),
      title: row.title,
      url: row.url,
      saved_date: row.savedDate,
      evaluated: row.evaluated !== null,
    })),
    read_token: coverPage(context, 'resource', page.items),
    next_cursor: page.next_cursor,
  };
}

/** One resource's fields, its latest evaluation, and a token covering it. */
export function getResource(
  db: ResourcesDatabase,
  context: ReadTokenContext,
  id: ResourceId,
): ReadResult<ResourceItem> {
  const resourceId = typeof id === 'string' ? parseRecordId('resource', id) : undefined;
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
      state: commitments.state,
      role: commitmentResources.role,
      revision: commitments.revision,
    })
    .from(commitmentResources)
    .innerJoin(commitments, eq(commitmentResources.commitmentId, commitments.id))
    .where(eq(commitmentResources.resourceId, resourceId))
    .orderBy(commitments.id)
    .all();

  const item: ResourceItem = {
    id: formatRecordId('resource', row.id),
    title: row.title,
    url: row.url,
    note: row.note,
    saved_date: row.savedDate,
    latest_evaluation: evaluationRow ? evaluationOf(evaluationRow) : null,
    commitments: linked.map((commitment) => ({
      id: formatRecordId('commitment', commitment.id),
      title: commitment.title,
      state: commitment.state as CommitmentState,
      role: commitment.role as 'main' | 'supporting',
    })),
  };
  return {
    item,
    read_token: signReadToken(context, [
      { kind: 'resource', id: item.id, revision: row.revision },
      ...linked.map((commitment) => ({
        kind: 'commitment',
        id: formatRecordId('commitment', commitment.id),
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
function resourceSnapshot(db: ResourcesDatabase, resourceId: number): ResourceSnapshot | null {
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

function applyCreateResource(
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
    id: formatRecordId('resource', row.id),
  };
}

function applyUpdateResource(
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
    bumpRevision(db, 'resource', change.resourceId, bumped);
  }
}

function applyDeleteResource(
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
  for (const commitment of linked) bumpRevision(db, 'commitment', commitment.id, bumped);
}

function resourceNotFound(): {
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

function invalid(message: string | undefined, index: number) {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid resource change.') };
}

/** Write stages the pipeline table wires for resources. */
export const resourceWrites = {
  parse: parseResourceChange,
  resolve: resolveResourceChange,
  snapshot: resourceSnapshot,
  applyCreate: applyCreateResource,
  applyUpdate: applyUpdateResource,
  applyDelete: applyDeleteResource,
};

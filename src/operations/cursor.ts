import { createHash } from 'node:crypto';
import type { OperationError } from './types.js';

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 100;

const CURSOR_VERSION = 1;
const MAX_CURSOR_LENGTH = 4096;

type QueryValue = string | number | boolean | null | undefined;

export interface CursorPage<T> {
  items: T[];
  next_cursor: string | null;
}

export interface PageRequest {
  /** Keeps one collection's cursor from being replayed against another. */
  collection: string;
  /** Exactly the search text and filters that define the question. Limit is not part of it. */
  query?: Record<string, QueryValue>;
  limit?: unknown;
  cursor?: unknown;
}

/**
 * Pages rows for a parsed list request. Every field except the paging controls is
 * the question the cursor fingerprints, so no list repeats its filter list.
 */
export function paginateRequest<
  T extends { id: number },
  R extends { limit?: unknown; cursor?: unknown },
>(rows: readonly T[], collection: string, request: R): CursorPage<T> | { error: OperationError } {
  const { limit, cursor, ...filters } = request;
  return paginate(rows, {
    collection,
    query: filters as Record<string, QueryValue>,
    limit,
    cursor,
  });
}

/**
 * Pages ID-ordered rows with opaque keyset cursors. The cursor fingerprints the
 * normalized list question plus the last shown ID, so another question's cursor
 * is refused and inserts mid-scroll can neither duplicate nor drop records.
 */
export function paginate<T extends { id: number }>(
  rows: readonly T[],
  request: PageRequest,
): CursorPage<T> | { error: OperationError } {
  const limit = request.limit ?? DEFAULT_PAGE_LIMIT;
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_PAGE_LIMIT
  ) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: `limit must be an integer from 1 to ${MAX_PAGE_LIMIT}.`,
      },
    };
  }

  const fingerprint = fingerprintOf(request.collection, request.query ?? {});
  let afterId = 0;
  if (request.cursor !== undefined) {
    const cursor = decodeCursor(request.cursor);
    if (!cursor || cursor.fingerprint !== fingerprint) return invalidCursor();
    afterId = cursor.afterId;
  }

  const remaining = rows
    .filter((row) => row.id > afterId)
    .sort((left, right) => left.id - right.id);
  const items = remaining.slice(0, limit);
  const hasMore = remaining.length > items.length;
  return {
    items,
    next_cursor:
      hasMore && items.length > 0 ? encodeCursor(fingerprint, items[items.length - 1].id) : null,
  };
}

function fingerprintOf(collection: string, query: Record<string, QueryValue>): string {
  const normalized: Record<string, string | number | boolean> = {};
  for (const key of Object.keys(query).sort()) {
    const value = query[key];
    if (value !== undefined && value !== null) normalized[key] = value;
  }
  return createHash('sha256')
    .update(JSON.stringify({ collection, query: normalized }))
    .digest('base64url');
}

function encodeCursor(fingerprint: string, afterId: number): string {
  return Buffer.from(JSON.stringify({ v: CURSOR_VERSION, f: fingerprint, a: afterId })).toString(
    'base64url',
  );
}

function decodeCursor(value: unknown): { fingerprint: string; afterId: number } | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_CURSOR_LENGTH) {
    return undefined;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }

  if (typeof payload !== 'object' || payload === null) return undefined;
  const record = payload as { v?: unknown; f?: unknown; a?: unknown };
  if (record.v !== CURSOR_VERSION || typeof record.f !== 'string') return undefined;
  if (typeof record.a !== 'number' || !Number.isInteger(record.a) || record.a < 0) return undefined;
  return { fingerprint: record.f, afterId: record.a };
}

function invalidCursor(): { error: OperationError } {
  return {
    error: {
      code: 'INVALID_CURSOR',
      message: 'The cursor does not match this query. Start the list again.',
    },
  };
}

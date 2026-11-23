import { eq, sql, type SQL } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { periods } from '../db/schema.js';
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
  type PeriodFields,
  type PeriodItem,
  type PeriodSummary,
  type ReadResult,
  type WriteError,
} from './types.js';

export type PeriodsDatabase = BetterSQLite3Database;

const PERIOD_ID = /^period_([1-9]\d*)$/;
const DATE_SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isSingleLine = (value: string) => !value.includes('\n') && !value.includes('\r');

const daysInMonth = (year: number, month: number) => {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
};

/** A real local calendar day, not just the YYYY-MM-DD shape. */
function isCalendarDate(value: string): boolean {
  const match = DATE_SHAPE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

const name = z
  .string()
  .refine(isSingleLine, 'name must be a single line')
  .transform((value) => value.trim())
  .refine((value) => value.length >= 1, 'name is required')
  .refine((value) => value.length <= 100, 'name must be at most 100 characters');

const calendarDate = (field: string) =>
  z
    .string()
    .regex(DATE_SHAPE, `${field} must be a calendar date in YYYY-MM-DD form`)
    .refine(isCalendarDate, `${field} must be a real calendar date`);

const periodDateOrder = {
  message: 'end_date must not be before start_date',
  path: ['end_date'],
};

const createPeriodData = z
  .object({
    name,
    start_date: calendarDate('start_date'),
    end_date: calendarDate('end_date'),
    university: z.boolean().optional(),
  })
  .strict()
  .refine((data) => data.end_date >= data.start_date, periodDateOrder);

const createPeriodChange = z
  .object({
    op: z.literal('create_period'),
    ref: z.string().min(1, 'ref must be a non-empty string').optional(),
    data: createPeriodData,
  })
  .strict();

const updatePeriodChange = z
  .object({
    op: z.literal('update_period'),
    id: z.string().regex(PERIOD_ID, 'id must be a period ID such as period_1'),
    data: z
      .object({
        name: name.optional(),
        start_date: calendarDate('start_date').optional(),
        end_date: calendarDate('end_date').optional(),
        university: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();

const deletePeriodChange = z
  .object({
    op: z.literal('delete_period'),
    id: z.string().regex(PERIOD_ID, 'id must be a period ID such as period_1'),
  })
  .strict();

export type ParsedPeriodChange =
  | { op: 'create_period'; ref?: string; data: PeriodFields }
  | { op: 'update_period'; id: string; periodId: number; data: Partial<PeriodFields> }
  | { op: 'delete_period'; id: string; periodId: number };

export function isPeriodOp(op: unknown): boolean {
  return op === 'create_period' || op === 'update_period' || op === 'delete_period';
}

export function parsePeriodChange(
  change: unknown,
  index: number,
): { change: ParsedPeriodChange } | { error: WriteError } {
  const op = (change as { op?: unknown }).op;
  if (op === 'create_period') {
    const result = createPeriodChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return {
      change: {
        op: 'create_period',
        ...(result.data.ref === undefined ? {} : { ref: result.data.ref }),
        data: {
          name: result.data.data.name,
          start_date: result.data.data.start_date,
          end_date: result.data.data.end_date,
          university: result.data.data.university ?? false,
        },
      },
    };
  }
  if (op === 'update_period') {
    const result = updatePeriodChange.safeParse(change);
    if (!result.success) return invalid(result.error.issues[0]?.message, index);
    return {
      change: {
        op: 'update_period',
        id: result.data.id,
        periodId: periodIdOf(result.data.id),
        data: result.data.data,
      },
    };
  }
  const result = deletePeriodChange.safeParse(change);
  if (!result.success) return invalid(result.error.issues[0]?.message, index);
  return {
    change: {
      op: 'delete_period',
      id: result.data.id,
      periodId: periodIdOf(result.data.id),
    },
  };
}

const listPeriodsRequest = z
  .object({
    query: z.string().optional(),
    current: z.boolean().optional(),
    university: z.boolean().optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .strict();

/** Summaries for one page, with a token covering exactly the shown periods. */
export function listPeriods(
  db: PeriodsDatabase,
  context: ReadTokenContext,
  request: unknown,
  today: Today,
): ListResult<PeriodSummary> {
  const parsed = listPeriodsRequest.safeParse(request === undefined ? {} : request);
  if (!parsed.success) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid list request.',
      },
    };
  }

  const search = parsed.data.query;
  const current = parsed.data.current;
  const university = parsed.data.university;
  const localToday = today();
  const rows = db
    .select({
      id: periods.id,
      name: periods.name,
      startDate: periods.startDate,
      endDate: periods.endDate,
      university: periods.university,
      revision: periods.revision,
    })
    .from(periods)
    .all();

  const matches = rows.filter((row) => {
    if (search !== undefined && !row.name.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    if (university !== undefined && (row.university === 1) !== university) return false;
    if (current !== undefined) {
      const containsToday = row.startDate <= localToday && row.endDate >= localToday;
      if (containsToday !== current) return false;
    }
    return true;
  });

  const page = paginate(matches, {
    collection: 'period',
    query: { query: search, current, university },
    limit: parsed.data.limit,
    cursor: parsed.data.cursor,
  });
  if ('error' in page) return page;

  return {
    items: page.items.map((row) => ({
      id: formatPeriodId(row.id),
      name: row.name,
      start_date: row.startDate,
      end_date: row.endDate,
      university: row.university === 1,
    })),
    read_token: signReadToken(
      context,
      page.items.map((row) => ({
        kind: 'period',
        id: formatPeriodId(row.id),
        revision: row.revision,
      })),
    ),
    next_cursor: page.next_cursor,
  };
}

/** One period's own fields, its short linked references, and a token covering it. */
export function getPeriod(
  db: PeriodsDatabase,
  context: ReadTokenContext,
  id: unknown,
): ReadResult<PeriodItem> {
  const periodId = typeof id === 'string' ? parsePeriodId(id) : undefined;
  if (periodId === undefined) return periodNotFound();

  const row = db.select().from(periods).where(eq(periods.id, periodId)).get();
  if (!row) return periodNotFound();

  const item: PeriodItem = {
    id: formatPeriodId(row.id),
    name: row.name,
    start_date: row.startDate,
    end_date: row.endDate,
    university: row.university === 1,
    commitments: [],
  };
  return {
    item,
    read_token: signReadToken(context, [{ kind: 'period', id: item.id, revision: row.revision }]),
  };
}

export function applyCreatePeriod(
  db: PeriodsDatabase,
  change: Extract<ParsedPeriodChange, { op: 'create_period' }>,
  index: number,
): AppliedChange {
  const row = db
    .insert(periods)
    .values({
      name: change.data.name,
      startDate: change.data.start_date,
      endDate: change.data.end_date,
      university: change.data.university ? 1 : 0,
    })
    .returning({ id: periods.id })
    .get();
  return {
    change_index: index,
    ...(change.ref === undefined ? {} : { ref: change.ref }),
    id: formatPeriodId(row.id),
  };
}

export function periodSnapshot(db: PeriodsDatabase, periodId: number): { revision: number } | null {
  return (
    db.select({ revision: periods.revision }).from(periods).where(eq(periods.id, periodId)).get() ??
    null
  );
}

export function checkPeriodFreshness(
  coverage: Coverage,
  periodId: number,
  revision: number,
  index: number,
): WriteError | undefined {
  const covered = coveredRevisions(coverage, 'period', formatPeriodId(periodId));
  if (!covered) return writeError(index, 'READ_REQUIRED', 'Read the period before changing it.');
  if (!covered.has(revision)) {
    return writeError(
      index,
      'STALE_READ',
      'The period changed since it was read. Read it again before retrying.',
    );
  }
  return undefined;
}

interface PeriodState {
  name: string;
  startDate: string;
  endDate: string;
}

/**
 * Name uniqueness is a domain constraint, so a duplicate answers CONFLICT rather
 * than VALIDATION_ERROR. Changes are checked in request order, so one call can
 * delete a period and reuse its name.
 */
export function checkPeriodRules(
  db: PeriodsDatabase,
  changes: readonly ParsedPeriodChange[],
): WriteError | undefined {
  const state = new Map<number, PeriodState>();
  const owners = new Map<string, number | string>();
  for (const row of db
    .select({
      id: periods.id,
      name: periods.name,
      startDate: periods.startDate,
      endDate: periods.endDate,
    })
    .from(periods)
    .all()) {
    state.set(row.id, { name: row.name, startDate: row.startDate, endDate: row.endDate });
    owners.set(row.name.toLowerCase(), row.id);
  }

  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index];
    if (change.op === 'create_period') {
      const key = change.data.name.toLowerCase();
      if (owners.has(key)) return duplicateName(index, change.data.name);
      owners.set(key, `create:${index}`);
      continue;
    }

    const current = state.get(change.periodId);
    if (!current) return writeError(index, 'NOT_FOUND', 'This period no longer exists.');

    if (change.op === 'delete_period') {
      owners.delete(current.name.toLowerCase());
      state.delete(change.periodId);
      continue;
    }

    const next: PeriodState = {
      name: change.data.name ?? current.name,
      startDate: change.data.start_date ?? current.startDate,
      endDate: change.data.end_date ?? current.endDate,
    };
    if (next.endDate < next.startDate) {
      return writeError(index, 'VALIDATION_ERROR', 'end_date must not be before start_date');
    }
    const key = next.name.toLowerCase();
    const owner = owners.get(key);
    if (owner !== undefined && owner !== change.periodId) {
      return duplicateName(index, next.name);
    }
    if (next.name !== current.name) {
      owners.delete(current.name.toLowerCase());
      owners.set(key, change.periodId);
    }
    state.set(change.periodId, next);
  }
  return undefined;
}

export function applyUpdatePeriod(
  db: PeriodsDatabase,
  change: Extract<ParsedPeriodChange, { op: 'update_period' }>,
  bumpRevision: boolean,
): void {
  const values: {
    name?: string;
    startDate?: string;
    endDate?: string;
    university?: number;
    revision?: number | SQL;
  } = {};
  if (change.data.name !== undefined) values.name = change.data.name;
  if (change.data.start_date !== undefined) values.startDate = change.data.start_date;
  if (change.data.end_date !== undefined) values.endDate = change.data.end_date;
  if (change.data.university !== undefined) {
    values.university = change.data.university ? 1 : 0;
  }
  if (bumpRevision) values.revision = sql`${periods.revision} + 1`;
  if (Object.keys(values).length === 0) return;

  db.update(periods).set(values).where(eq(periods.id, change.periodId)).run();
}

export function applyDeletePeriod(
  db: PeriodsDatabase,
  change: Extract<ParsedPeriodChange, { op: 'delete_period' }>,
): void {
  db.delete(periods).where(eq(periods.id, change.periodId)).run();
}

export function periodNotFound(): { error: { code: 'NOT_FOUND'; message: string } } {
  return { error: { code: 'NOT_FOUND', message: 'This period no longer exists.' } };
}

function duplicateName(index: number, name: string): WriteError {
  return writeError(index, 'CONFLICT', `A period named "${name}" already exists.`);
}

function formatPeriodId(id: number): string {
  return `period_${id}`;
}

function periodIdOf(id: string): number {
  const match = PERIOD_ID.exec(id);
  if (!match) throw new Error(`Invalid period ID: ${id}`);
  return Number(match[1]);
}

function parsePeriodId(id: string): number | undefined {
  const match = PERIOD_ID.exec(id);
  return match ? Number(match[1]) : undefined;
}

function invalid(message: string | undefined, index: number) {
  return { error: writeError(index, 'VALIDATION_ERROR', message ?? 'Invalid period change.') };
}

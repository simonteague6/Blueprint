import { z } from 'zod';
import { writeError, type WriteError } from './types.js';

export const ID_KINDS = ['goal', 'commitment', 'period', 'resource', 'topic'] as const;

export type IdKind = (typeof ID_KINDS)[number];

/** The dataset's fixed singleton career-direction record. */
export const CAREER_DIRECTION_ID = 'career_direction';

const ID_PATTERNS: Record<IdKind, RegExp> = {
  goal: /^goal_([1-9]\d*)$/,
  commitment: /^commitment_([1-9]\d*)$/,
  period: /^period_([1-9]\d*)$/,
  resource: /^resource_([1-9]\d*)$/,
  topic: /^topic_([1-9]\d*)$/,
};

const ID_EXAMPLES: Record<IdKind, string> = {
  goal: 'goal_1',
  commitment: 'commitment_1',
  period: 'period_1',
  resource: 'resource_1',
  topic: 'topic_1',
};

export interface IdRef {
  ref: string;
}

/** An existing permanent ID, or a request-local reference to an earlier creation. */
export type IdInput = string | IdRef;

export const refInputSchema = z
  .object({
    ref: z
      .string()
      .min(1, 'ref must be a non-empty string')
      .max(128, 'ref must be at most 128 characters'),
  })
  .strict();

export function recordIdSchema(kind: IdKind, message?: string) {
  return z
    .string()
    .regex(ID_PATTERNS[kind], message ?? `id must be a ${kind} ID such as ${ID_EXAMPLES[kind]}`);
}

export function idInputSchema(kind: IdKind, message?: string) {
  return z.union([recordIdSchema(kind, message), refInputSchema]);
}

export function recordIdPattern(kind: IdKind): RegExp {
  return ID_PATTERNS[kind];
}

export function parseRecordId(kind: IdKind, text: string): number | undefined {
  const match = ID_PATTERNS[kind].exec(text);
  return match ? Number(match[1]) : undefined;
}

/** Parses an ID its caller already validated; a mismatch is a programming error. */
export function requiredRecordId(kind: IdKind, text: string): number {
  const id = parseRecordId(kind, text);
  if (id === undefined) throw new Error(`Invalid ${kind} ID: ${text}`);
  return id;
}

export function formatRecordId(kind: IdKind, id: number): string {
  return `${kind}_${id}`;
}

const CREATE_KINDS: Record<string, IdKind> = {
  create_goal: 'goal',
  create_commitment: 'commitment',
  create_period: 'period',
  create_resource: 'resource',
  create_topic: 'topic',
};

export function createKindOf(op: unknown): IdKind | undefined {
  return typeof op === 'string' ? CREATE_KINDS[op] : undefined;
}

/** Request-local names map to negative placeholder IDs until their creation runs. */
export interface RefTable {
  declared: Map<string, { kind: IdKind; id: number }>;
  created: Set<string>;
}

export function buildRefTable(
  changes: ReadonlyArray<{ index: number; op: unknown; ref?: string }>,
): { table: RefTable } | { error: WriteError } {
  const declared = new Map<string, { kind: IdKind; id: number }>();
  for (const change of changes) {
    if (change.ref === undefined) continue;
    if (declared.has(change.ref)) {
      return {
        error: writeError(
          change.index,
          'VALIDATION_ERROR',
          `ref "${change.ref}" is used more than once in this request.`,
        ),
      };
    }
    const kind = createKindOf(change.op);
    if (kind === undefined) continue;
    declared.set(change.ref, { kind, id: -(declared.size + 1) });
  }
  return { table: { declared, created: new Set() } };
}

export function resolveIdInput(
  table: RefTable,
  input: IdInput,
  kind: IdKind,
  index: number,
): { id: number } | { error: WriteError } {
  if (typeof input === 'string') {
    const id = parseRecordId(kind, input);
    if (id === undefined) {
      return {
        error: writeError(
          index,
          'VALIDATION_ERROR',
          `id must be a ${kind} ID such as ${ID_EXAMPLES[kind]}.`,
        ),
      };
    }
    return { id };
  }

  const declared = table.declared.get(input.ref);
  if (!declared) {
    return {
      error: writeError(
        index,
        'VALIDATION_ERROR',
        `ref "${input.ref}" does not match any creation in this request.`,
      ),
    };
  }
  if (declared.kind !== kind) {
    return {
      error: writeError(
        index,
        'VALIDATION_ERROR',
        `ref "${input.ref}" creates a ${declared.kind}, not a ${kind}.`,
      ),
    };
  }
  if (!table.created.has(input.ref)) {
    return {
      error: writeError(
        index,
        'VALIDATION_ERROR',
        `ref "${input.ref}" is used before its creation.`,
      ),
    };
  }
  return { id: declared.id };
}

export function requestIdOf(table: RefTable, ref: string | undefined): number | undefined {
  return ref === undefined ? undefined : table.declared.get(ref)?.id;
}

export function markRefCreated(table: RefTable, ref: string | undefined): void {
  if (ref !== undefined) table.created.add(ref);
}

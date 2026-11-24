import { createHmac, timingSafeEqual } from 'node:crypto';
import { formatRecordId, type IdKind } from './ids.js';

const FORMAT_VERSION = 1;
const MAX_TOKEN_LENGTH = 64 * 1024;

export interface ReadTokenContext {
  datasetId: string;
  key: Buffer;
}

export interface CoveredRecord {
  kind: string;
  id: string;
  revision: number;
}

export type Coverage = Map<string, Map<string, Set<number>>>;

/** Signs the exact records a response showed, at the revisions it showed them. */
export function signReadToken(context: ReadTokenContext, covers: CoveredRecord[]): string {
  const payload = {
    v: FORMAT_VERSION,
    d: context.datasetId,
    c: covers
      .map((cover) => [cover.kind, cover.id, cover.revision] as const)
      .sort((left, right) =>
        left[0] === right[0]
          ? left[1] === right[1]
            ? left[2] - right[2]
            : left[1].localeCompare(right[1])
          : left[0].localeCompare(right[0]),
      ),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${signature(context, encoded)}`;
}

/** Signs the records one list page showed; every list shares this one cover block. */
export function coverPage(
  context: ReadTokenContext,
  kind: IdKind,
  page: ReadonlyArray<{ id: number; revision: number }>,
): string {
  return signReadToken(
    context,
    page.map((row) => ({ kind, id: formatRecordId(kind, row.id), revision: row.revision })),
  );
}

/** Unions the coverage of every token, or rejects the set when any token is not genuine. */
export function readCoverage(
  context: ReadTokenContext,
  tokens: readonly string[],
): Coverage | undefined {
  const coverage: Coverage = new Map();

  for (const token of tokens) {
    const covers = verifyReadToken(context, token);
    if (!covers) return undefined;

    for (const cover of covers) {
      let byId = coverage.get(cover.kind);
      if (!byId) {
        byId = new Map();
        coverage.set(cover.kind, byId);
      }
      let revisions = byId.get(cover.id);
      if (!revisions) {
        revisions = new Set();
        byId.set(cover.id, revisions);
      }
      revisions.add(cover.revision);
    }
  }

  return coverage;
}

/** The revisions of a record covered by the union, or undefined when no token showed it. */
export function coveredRevisions(
  coverage: Coverage,
  kind: string,
  id: string,
): Set<number> | undefined {
  return coverage.get(kind)?.get(id);
}

function verifyReadToken(context: ReadTokenContext, token: string): CoveredRecord[] | undefined {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return undefined;

  const separator = token.indexOf('.');
  if (separator <= 0 || separator === token.length - 1) return undefined;
  if (token.indexOf('.', separator + 1) !== -1) return undefined;

  const encoded = token.slice(0, separator);
  const provided = Buffer.from(token.slice(separator + 1), 'base64url');
  const expected = Buffer.from(signature(context, encoded), 'base64url');
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return undefined;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }

  return parsePayload(context, payload);
}

function signature(context: ReadTokenContext, encoded: string): string {
  return createHmac('sha256', context.key).update(encoded).digest('base64url');
}

function parsePayload(context: ReadTokenContext, payload: unknown): CoveredRecord[] | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const record = payload as { v?: unknown; d?: unknown; c?: unknown };
  if (record.v !== FORMAT_VERSION || record.d !== context.datasetId) return undefined;
  if (!Array.isArray(record.c)) return undefined;

  const covers: CoveredRecord[] = [];
  for (const item of record.c) {
    if (!Array.isArray(item) || item.length !== 3) return undefined;
    const [kind, id, revision] = item as unknown[];
    if (typeof kind !== 'string' || kind.length === 0 || kind.length > 64) return undefined;
    if (typeof id !== 'string' || id.length === 0 || id.length > 128) return undefined;
    if (!Number.isInteger(revision) || (revision as number) < 0) return undefined;
    covers.push({ kind, id, revision: revision as number });
  }
  return covers;
}

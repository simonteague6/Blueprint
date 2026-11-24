import { CAREER_DIRECTION_ID, formatRecordId, type IdKind } from './ids.js';
import { coveredRevisions, type Coverage } from './read-token.js';
import { writeError, type WriteError } from './types.js';

export type FreshnessKind = IdKind | 'career_direction';

/** Refuses a change unless a read token showed the record at its current revision. */
export function checkRecordFreshness(
  coverage: Coverage,
  kind: FreshnessKind,
  id: number | string,
  revision: number,
  index: number,
  missingMessage?: string,
): WriteError | undefined {
  const covered = coveredRevisions(coverage, kind, recordIdOf(kind, id));
  const noun = nounOf(kind);
  if (!covered) {
    return writeError(
      index,
      'READ_REQUIRED',
      missingMessage ?? `Read the ${noun} before changing it.`,
    );
  }
  if (!covered.has(revision)) {
    return writeError(
      index,
      'STALE_READ',
      `The ${noun} changed since it was read. Read it again before retrying.`,
    );
  }
  return undefined;
}

function recordIdOf(kind: FreshnessKind, id: number | string): string {
  if (typeof id === 'string') return id;
  return kind === 'career_direction' ? CAREER_DIRECTION_ID : formatRecordId(kind, id);
}

function nounOf(kind: FreshnessKind): string {
  return kind === 'career_direction' ? 'career direction' : kind;
}

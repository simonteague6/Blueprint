import { describe, expect, it } from 'vite-plus/test';
import { checkRecordFreshness } from '../src/operations/freshness.js';
import type { Coverage } from '../src/operations/read-token.js';

function coverageOf(kind: string, id: string, revisions: number[]): Coverage {
  return new Map([[kind, new Map([[id, new Set(revisions)]])]]);
}

describe('record freshness', () => {
  it('requires a read when no token covered the record', () => {
    expect(checkRecordFreshness(new Map(), 'goal', 1, 4, 2)).toEqual({
      change_index: 2,
      code: 'READ_REQUIRED',
      message: 'Read the goal before changing it.',
    });
  });

  it('refuses a read token older than the record revision', () => {
    expect(checkRecordFreshness(coverageOf('goal', 'goal_1', [4]), 'goal', 1, 5, 2)).toEqual({
      change_index: 2,
      code: 'STALE_READ',
      message: 'The goal changed since it was read. Read it again before retrying.',
    });
  });

  it('uses the action-specific message when one is supplied', () => {
    expect(
      checkRecordFreshness(
        new Map(),
        'topic',
        7,
        3,
        0,
        'Read the parent topic before adding a subtopic.',
      ),
    ).toEqual({
      change_index: 0,
      code: 'READ_REQUIRED',
      message: 'Read the parent topic before adding a subtopic.',
    });
  });

  it('passes when a token covers the current revision', () => {
    expect(
      checkRecordFreshness(coverageOf('goal', 'goal_1', [4, 5]), 'goal', 1, 5, 0),
    ).toBeUndefined();
  });

  it('names career direction as two words', () => {
    expect(checkRecordFreshness(new Map(), 'career_direction', 'career_direction', 1, 0)).toEqual({
      change_index: 0,
      code: 'READ_REQUIRED',
      message: 'Read the career direction before changing it.',
    });
  });
});

import type { CommitmentState, NoticeType } from './types.js';

/**
 * The passive plan notices, computed from state, placement dates, and today.
 * They never change either record: starting clears only not_started, and an ended
 * period keeps its leftover until the commitment leaves or its placement moves.
 */
export function noticeOf(
  state: CommitmentState,
  period: { startDate: string; endDate: string },
  today: string,
): NoticeType | null {
  if (state === 'completed' || state === 'dropped') return null;
  if (state === 'planned' && period.startDate <= today && period.endDate >= today) {
    return 'not_started';
  }
  return period.endDate < today ? 'ended_leftover' : null;
}

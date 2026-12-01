import type {
  CommitmentItem,
  CommitmentSummary,
  ListResult,
  PeriodItem,
  PeriodListResult,
  ReadResult,
} from '../../operations/types.js';
import { createHttpCommitmentsClient } from '../commitments/client.js';
import { createHttpPeriodsClient } from '../periods/client.js';

/** Roadmap composes the same reads agents use; it needs no write client of its own. */
export interface RoadmapClient {
  listPeriods(cursor?: string): Promise<PeriodListResult>;
  getPeriod(id: string): Promise<ReadResult<PeriodItem>>;
  listCommitments(cursor?: string): Promise<ListResult<CommitmentSummary>>;
  getCommitment(id: string): Promise<ReadResult<CommitmentItem>>;
}

export function createHttpRoadmapClient(fetchImpl: typeof fetch = fetch): RoadmapClient {
  const commitments = createHttpCommitmentsClient(fetchImpl);
  const periods = createHttpPeriodsClient(fetchImpl);
  return {
    listPeriods: (cursor) =>
      periods.listPeriods({ limit: 100, ...(cursor === undefined ? {} : { cursor }) }),
    getPeriod: (id) => periods.getPeriod(id),
    listCommitments: (cursor) =>
      commitments.listCommitments({ limit: 100, ...(cursor === undefined ? {} : { cursor }) }),
    getCommitment: (id) => commitments.getCommitment(id),
  };
}

import type {
  ApplyChangesResult,
  CommitmentItem,
  CommitmentSummary,
  ListResult,
  PeriodItem,
  PeriodListResult,
  ReadResult,
} from '../../operations/types.js';
import type { ApplyChangesRequest } from '../../operations/operations.js';
import type { ListPeriodsRequest } from '../../operations/periods.js';
import { createHttpCommitmentsClient } from '../commitments/client.js';
import { createHttpPeriodsClient } from '../periods/client.js';

/** Roadmap composes the same reads and writes agents use; it needs no store of its own. */
export interface RoadmapClient {
  listPeriods(request?: ListPeriodsRequest): Promise<PeriodListResult>;
  getPeriod(id: string): Promise<ReadResult<PeriodItem>>;
  listCommitments(cursor?: string): Promise<ListResult<CommitmentSummary>>;
  getCommitment(id: string): Promise<ReadResult<CommitmentItem>>;
  applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult>;
}

export function createHttpRoadmapClient(fetchImpl: typeof fetch = fetch): RoadmapClient {
  const commitments = createHttpCommitmentsClient(fetchImpl);
  const periods = createHttpPeriodsClient(fetchImpl);
  return {
    listPeriods: (request = {}) => periods.listPeriods({ limit: 100, ...request }),
    getPeriod: (id) => periods.getPeriod(id),
    listCommitments: (cursor) =>
      commitments.listCommitments({ limit: 100, ...(cursor === undefined ? {} : { cursor }) }),
    getCommitment: (id) => commitments.getCommitment(id),
    applyChanges: (request) => commitments.applyChanges(request),
  };
}

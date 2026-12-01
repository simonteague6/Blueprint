import type {
  CommitmentItem,
  CommitmentSummary,
  ListResult,
  OverviewItem,
  PeriodListResult,
  ReadResult,
} from '../../operations/types.js';
import { createHttpCommitmentsClient } from '../commitments/client.js';
import { readJson } from '../http.js';

export interface HomeClient {
  listActiveCommitments(): Promise<ListResult<CommitmentSummary>>;
  getCommitment(id: string): Promise<ReadResult<CommitmentItem>>;
  listPeriods(): Promise<PeriodListResult>;
  getOverview(): Promise<ReadResult<OverviewItem>>;
}

/** Home composes the reads agents already use; the overview call is the only new route. */
export function createHttpHomeClient(fetchImpl: typeof fetch = fetch): HomeClient {
  const commitments = createHttpCommitmentsClient(fetchImpl);
  return {
    listActiveCommitments: () => commitments.listCommitments({ state: 'active' }),
    getCommitment: (id) => commitments.getCommitment(id),
    listPeriods: () => commitments.listPeriods(),
    async getOverview() {
      return readJson<ReadResult<OverviewItem>>(await fetchImpl('/api/overview'));
    },
  };
}

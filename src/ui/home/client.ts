import type {
  CommitmentItem,
  CommitmentSummary,
  ListResult,
  OverviewItem,
  PeriodItem,
  PeriodListResult,
  ReadResult,
} from '../../operations/types.js';
import { createHttpCommitmentsClient } from '../commitments/client.js';
import { createHttpPeriodsClient } from '../periods/client.js';
import { readJson } from '../http.js';

export interface HomeClient {
  listActiveCommitments(): Promise<ListResult<CommitmentSummary>>;
  getCommitment(id: string): Promise<ReadResult<CommitmentItem>>;
  listPeriods(cursor?: string): Promise<PeriodListResult>;
  getPeriod(id: string): Promise<ReadResult<PeriodItem>>;
  getOverview(): Promise<ReadResult<OverviewItem>>;
}

/** Home composes the reads agents already use; the overview call is the only new route. */
export function createHttpHomeClient(fetchImpl: typeof fetch = fetch): HomeClient {
  const commitments = createHttpCommitmentsClient(fetchImpl);
  const periods = createHttpPeriodsClient(fetchImpl);
  return {
    listActiveCommitments: () => commitments.listCommitments({ state: 'active' }),
    getCommitment: (id) => commitments.getCommitment(id),
    listPeriods: (cursor) =>
      periods.listPeriods({ limit: 100, ...(cursor === undefined ? {} : { cursor }) }),
    getPeriod: (id) => periods.getPeriod(id),
    async getOverview() {
      return readJson<ReadResult<OverviewItem>>(await fetchImpl('/api/overview'));
    },
  };
}

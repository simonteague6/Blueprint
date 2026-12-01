import type { ApplyChangesRequest } from '../../operations/operations.js';
import type { ListPeriodsRequest } from '../../operations/periods.js';
import type {
  ApplyChangesResult,
  PeriodItem,
  PeriodListResult,
  ReadResult,
} from '../../operations/types.js';
import { createApplyChanges, readJson } from '../http.js';

export interface PeriodsClient {
  listPeriods(request?: ListPeriodsRequest): Promise<PeriodListResult>;
  getPeriod(id: string): Promise<ReadResult<PeriodItem>>;
  applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult>;
}

/** The one /api/periods list request, shared with clients that also read periods. */
export async function fetchPeriods(
  fetchImpl: typeof fetch,
  request: ListPeriodsRequest = {},
): Promise<PeriodListResult> {
  const query = new URLSearchParams();
  if (request.query !== undefined) query.set('query', request.query);
  if (request.current !== undefined) query.set('current', String(request.current));
  if (request.university !== undefined) query.set('university', String(request.university));
  if (request.limit !== undefined) query.set('limit', String(request.limit));
  if (request.cursor !== undefined) query.set('cursor', request.cursor);
  const search = query.toString();
  return readJson<PeriodListResult>(
    await fetchImpl(`/api/periods${search === '' ? '' : `?${search}`}`),
  );
}

export function createHttpPeriodsClient(fetchImpl: typeof fetch = fetch): PeriodsClient {
  return {
    listPeriods(request: ListPeriodsRequest = {}) {
      return fetchPeriods(fetchImpl, request);
    },

    async getPeriod(id) {
      return readJson<ReadResult<PeriodItem>>(
        await fetchImpl(`/api/periods/${encodeURIComponent(id)}`),
      );
    },

    applyChanges: createApplyChanges(fetchImpl),
  };
}

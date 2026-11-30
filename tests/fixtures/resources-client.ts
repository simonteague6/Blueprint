import type { ListCommitmentsRequest } from '../../src/operations/commitments.js';
import type { ListResourcesRequest } from '../../src/operations/resources.js';
import type { ApplyChangesRequest } from '../../src/operations/operations.js';
import type {
  AppliedChange,
  ApplyChangesResult,
  CommitmentItem,
  CommitmentState,
  CommitmentSummary,
  CommitmentType,
  ErrorCode,
  ListResult,
  ReadResult,
  ResourceItem,
  ResourceSummary,
  WriteError,
} from '../../src/operations/types.js';
import type { ResourcesClient } from '../../src/ui/resources/client.js';

export interface FakeResourcesCall {
  method: 'listResources' | 'getResource' | 'listCommitments' | 'getCommitment' | 'applyChanges';
  request?: unknown;
}

/** One commitment as the fake keeps it, with the resource links around it. */
export interface FakeCommitment {
  id: string;
  title: string;
  type: CommitmentType;
  state: CommitmentState;
  main_resource_id: string | null;
  supporting_resource_ids: string[];
}

interface ResourceChangeData {
  title?: string | null;
  url?: string | null;
  note?: string | null;
  saved_date?: string;
  latest_evaluation?: ResourceItem['latest_evaluation'];
}

interface CommitmentChangeData {
  title?: string;
  type?: CommitmentType;
  state?: CommitmentState;
  main_resource_id?: string | null;
  supporting_resource_ids?: string[];
}

type FakeChange =
  | { op: 'create_resource'; ref?: string; data: ResourceChangeData }
  | { op: 'update_resource'; id: string; data: ResourceChangeData }
  | { op: 'delete_resource'; id: string }
  | { op: 'create_commitment'; ref?: string; data: CommitmentChangeData }
  | { op: 'update_commitment'; id: string; data: CommitmentChangeData };

/**
 * A stand-in for the resources client built for rendering tests. It ignores Read
 * tokens, so it models outcomes rather than freshness. It stores full resources
 * and derives list summaries, link references, and commitment state from them.
 * It neither pages with the server's opaque cursors nor validates every field
 * bound; it does enforce the compact evaluation format.
 */
export interface FakeResourcesClient extends ResourcesClient {
  /** The live seed. Assertions may read it; tests should not mutate it. */
  readonly resources: ResourceItem[];
  /** Commitments derived from the seed and kept across resource deletion. */
  readonly commitments: FakeCommitment[];
  readonly calls: FakeResourcesCall[];
  /** When set, applyChanges refuses with this message and writes nothing. */
  refuseWrite?: string;
  /** Makes the next apply call fail with this code and message, then clears. */
  refuseNextWrite(error: { code: ErrorCode; message: string }): void;
  /** Restores the original seed and clears calls and refusals. */
  reset(): void;
}

function copyResource(resource: ResourceItem): ResourceItem {
  return {
    ...resource,
    latest_evaluation:
      resource.latest_evaluation === null
        ? null
        : {
            ...resource.latest_evaluation,
            inspected: resource.latest_evaluation.inspected.map((pair) => ({ ...pair })),
          },
    commitments: resource.commitments.map((reference) => ({ ...reference })),
  };
}

/** Mirrors the backend's rule that a resource carries a title or a URL. */
function resourceValuesError(
  data: ResourceChangeData,
  current: { title: string | null; url: string | null } = { title: null, url: null },
): string | undefined {
  if (data.title !== undefined && data.title !== null && data.title.trim() === '') {
    return 'title must be a non-empty string';
  }
  if (data.url !== undefined && data.url !== null && data.url.trim() === '') {
    return 'url must be a non-empty string';
  }
  const title = data.title === undefined ? current.title : data.title;
  const url = data.url === undefined ? current.url : data.url;
  if ((title ?? '').trim() === '' && (url ?? '').trim() === '') {
    return 'A resource needs a title or a URL.';
  }
  return undefined;
}

/** Mirrors the backend's rule that the main resource is never also supporting. */
function commitmentLinksError(
  data: CommitmentChangeData,
  current?: FakeCommitment,
): string | undefined {
  const main =
    data.main_resource_id === undefined
      ? (current?.main_resource_id ?? null)
      : data.main_resource_id;
  const supporting = data.supporting_resource_ids ?? current?.supporting_resource_ids ?? [];
  if (main !== null && supporting.includes(main)) {
    return 'main_resource_id must not also appear in supporting_resource_ids.';
  }
  return undefined;
}

const compactText = /[\p{Extended_Pictographic}—;]/u;

function compactLineError(value: string, field: string, max: number): string | undefined {
  if (value.length > max) return `${field} must be at most ${max} characters`;
  if (value.includes('\n') || value.includes('\r')) return `${field} must be a single line`;
  if (compactText.test(value)) {
    return `${field} must not contain emoji, em dashes, or semicolons`;
  }
  return undefined;
}

/** The compact evaluation rules a screen test needs to see refused. */
function evaluationValuesError(
  evaluation: ResourceItem['latest_evaluation'] | undefined,
): string | undefined {
  if (evaluation === null || evaluation === undefined) return undefined;

  for (const [field, value] of [
    ['verdict', evaluation.verdict],
    ['prerequisites', evaluation.prerequisites],
    ['overlap', evaluation.overlap],
    ['cost_time', evaluation.cost_time],
    ['not_inspected', evaluation.not_inspected],
  ] as const) {
    const error = compactLineError(value, field, 280);
    if (error !== undefined) return error;
  }
  if (evaluation.revisit !== null) {
    const error = compactLineError(evaluation.revisit, 'revisit', 280);
    if (error !== undefined) return error;
  }
  if (evaluation.inspected.length > 5) return 'inspected must have at most 5 entries';
  for (const pair of evaluation.inspected) {
    if (pair.label.trim() === '') return 'inspected label must be a non-empty string';
    if (pair.url.trim() === '') return 'inspected url must be a non-empty string';
    const labelError = compactLineError(pair.label, 'inspected label', 200);
    if (labelError !== undefined) return labelError;
    const urlError = compactLineError(pair.url, 'inspected url', 2048);
    if (urlError !== undefined) return urlError;
  }
  return undefined;
}

function summaryOf(resource: ResourceItem): ResourceSummary {
  return {
    id: resource.id,
    title: resource.title,
    url: resource.url,
    saved_date: resource.saved_date,
    evaluated: resource.latest_evaluation !== null,
  };
}

/** One commitment per ID, with every resource the seed links it to. */
function seedCommitments(resources: readonly ResourceItem[]): FakeCommitment[] {
  const byId = new Map<string, FakeCommitment>();
  for (const resource of resources) {
    for (const reference of resource.commitments) {
      const commitment = byId.get(reference.id) ?? {
        id: reference.id,
        title: reference.title,
        type: 'course',
        state: reference.state,
        main_resource_id: null,
        supporting_resource_ids: [],
      };
      if (reference.role === 'main') commitment.main_resource_id = resource.id;
      else commitment.supporting_resource_ids.push(resource.id);
      byId.set(reference.id, commitment);
    }
  }
  return [...byId.values()];
}

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function numberOf(id: string): number {
  return Number(id.slice(id.lastIndexOf('_') + 1));
}

export function createFakeResourcesClient(seed: readonly ResourceItem[] = []): FakeResourcesClient {
  let resources = seed.map(copyResource);
  let commitments = seedCommitments(seed);
  let calls: FakeResourcesCall[] = [];
  let refusal: { code: ErrorCode; message: string } | undefined;

  // Any token is accepted, so one constant stands in for every read.
  const READ_TOKEN = 'read-token';

  function nextId(kind: 'resource' | 'commitment', taken: readonly { id: string }[]): string {
    let number = 1;
    while (taken.some((item) => item.id === `${kind}_${number}`)) number += 1;
    return `${kind}_${number}`;
  }

  /** Rebuilds every resource's reference to one commitment from its links. */
  function syncCommitment(commitment: FakeCommitment) {
    for (const resource of resources) {
      resource.commitments = resource.commitments.filter(
        (reference) => reference.id !== commitment.id,
      );
    }
    const links: Array<{ resourceId: string; role: 'main' | 'supporting' }> = [
      ...(commitment.main_resource_id === null
        ? []
        : [{ resourceId: commitment.main_resource_id, role: 'main' as const }]),
      ...commitment.supporting_resource_ids.map((resourceId) => ({
        resourceId,
        role: 'supporting' as const,
      })),
    ];
    for (const link of links) {
      const resource = resources.find((item) => item.id === link.resourceId);
      if (resource === undefined) continue;
      resource.commitments.push({
        id: commitment.id,
        title: commitment.title,
        state: commitment.state,
        role: link.role,
      });
      resource.commitments.sort((left, right) => left.id.localeCompare(right.id));
    }
  }

  /** Every resource link on one commitment, ordered by resource ID. */
  function linksOf(commitment: FakeCommitment) {
    const links: Array<{ resourceId: string; role: 'main' | 'supporting' }> = [
      ...(commitment.main_resource_id === null
        ? []
        : [{ resourceId: commitment.main_resource_id, role: 'main' as const }]),
      ...commitment.supporting_resource_ids.map((resourceId) => ({
        resourceId,
        role: 'supporting' as const,
      })),
    ];
    return links.sort((left, right) => numberOf(left.resourceId) - numberOf(right.resourceId));
  }

  function commitmentItemOf(commitment: FakeCommitment): CommitmentItem {
    return {
      id: commitment.id,
      title: commitment.title,
      type: commitment.type,
      state: commitment.state,
      scope: null,
      resume_note: null,
      workload: null,
      started_date: null,
      finished_date: null,
      course_code: null,
      credits: null,
      goals: [],
      periods: [],
      topics: [],
      resources: linksOf(commitment).map((link) => ({
        id: link.resourceId,
        title: resources.find((resource) => resource.id === link.resourceId)?.title ?? null,
        role: link.role,
      })),
      notices: [],
    };
  }

  const client: FakeResourcesClient = {
    refuseWrite: undefined,

    get resources() {
      return resources;
    },

    get commitments() {
      return commitments;
    },

    get calls() {
      return calls;
    },

    refuseNextWrite(error) {
      refusal = error;
    },

    reset() {
      resources = seed.map(copyResource);
      commitments = seedCommitments(seed);
      calls = [];
      refusal = undefined;
      client.refuseWrite = undefined;
    },

    async listResources(request: ListResourcesRequest = {}): Promise<ListResult<ResourceSummary>> {
      calls.push({ method: 'listResources', request });
      let matched = resources;
      if (request.query !== undefined) {
        const search = request.query.toLowerCase();
        matched = matched.filter(
          (resource) => resource.title !== null && resource.title.toLowerCase().includes(search),
        );
      }
      if (request.url !== undefined) {
        matched = matched.filter((resource) => resource.url === request.url);
      }
      if (request.evaluated !== undefined) {
        matched = matched.filter(
          (resource) => (resource.latest_evaluation !== null) === request.evaluated,
        );
      }
      matched = [...matched].sort((left, right) => numberOf(left.id) - numberOf(right.id));
      if (request.cursor !== undefined) {
        const after = Number(request.cursor);
        matched = matched.filter((resource) => numberOf(resource.id) > after);
      }
      const limit = request.limit ?? 50;
      const page = matched.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page.map(summaryOf),
        read_token: READ_TOKEN,
        next_cursor:
          matched.length > page.length && last !== undefined ? String(numberOf(last.id)) : null,
      };
    },

    async getResource(id: string): Promise<ReadResult<ResourceItem>> {
      calls.push({ method: 'getResource', request: id });
      const resource = resources.find((item) => item.id === id);
      if (resource === undefined) {
        return { error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' } };
      }
      return { item: copyResource(resource), read_token: READ_TOKEN };
    },

    async listCommitments(
      request: ListCommitmentsRequest = {},
    ): Promise<ListResult<CommitmentSummary>> {
      calls.push({ method: 'listCommitments', request });
      let matched = commitments;
      if (request.query !== undefined) {
        const search = request.query.toLowerCase();
        matched = matched.filter((commitment) => commitment.title.toLowerCase().includes(search));
      }
      if (request.state !== undefined) {
        matched = matched.filter((commitment) => commitment.state === request.state);
      }
      if (request.type !== undefined) {
        matched = matched.filter((commitment) => commitment.type === request.type);
      }
      if (request.resource_id !== undefined) {
        matched = matched.filter(
          (commitment) =>
            commitment.main_resource_id === request.resource_id ||
            commitment.supporting_resource_ids.includes(request.resource_id!),
        );
      }
      matched = [...matched].sort((left, right) => numberOf(left.id) - numberOf(right.id));
      return {
        items: matched.map((commitment) => ({
          id: commitment.id,
          title: commitment.title,
          type: commitment.type,
          state: commitment.state,
        })),
        read_token: READ_TOKEN,
        next_cursor: null,
      };
    },

    async getCommitment(id: string): Promise<ReadResult<CommitmentItem>> {
      calls.push({ method: 'getCommitment', request: id });
      const commitment = commitments.find((item) => item.id === id);
      if (commitment === undefined) {
        return { error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' } };
      }
      return { item: commitmentItemOf(commitment), read_token: READ_TOKEN };
    },

    async applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult> {
      calls.push({ method: 'applyChanges', request });
      if (client.refuseWrite !== undefined) {
        return {
          applied: false,
          errors: [{ change_index: 0, code: 'READ_REQUIRED', message: client.refuseWrite }],
        };
      }
      if (refusal !== undefined) {
        const forced = refusal;
        refusal = undefined;
        return {
          applied: false,
          errors: [{ change_index: 0, code: forced.code, message: forced.message }],
        };
      }

      const changes = request.changes as FakeChange[];
      const errors: WriteError[] = [];
      for (let index = 0; index < changes.length; index += 1) {
        const change = changes[index];
        if (change.op === 'create_resource') {
          const invalid =
            resourceValuesError(change.data) ??
            evaluationValuesError(change.data.latest_evaluation);
          if (invalid !== undefined) {
            errors.push({ change_index: index, code: 'VALIDATION_ERROR', message: invalid });
          }
        }
        if (change.op === 'update_resource') {
          const resource = resources.find((item) => item.id === change.id);
          if (resource === undefined) {
            errors.push({
              change_index: index,
              code: 'NOT_FOUND',
              message: 'This resource no longer exists.',
            });
          } else {
            const invalid =
              resourceValuesError(change.data, resource) ??
              evaluationValuesError(change.data.latest_evaluation);
            if (invalid !== undefined) {
              errors.push({ change_index: index, code: 'VALIDATION_ERROR', message: invalid });
            }
          }
        }
        if (change.op === 'delete_resource') {
          if (!resources.some((resource) => resource.id === change.id)) {
            errors.push({
              change_index: index,
              code: 'NOT_FOUND',
              message: 'This resource no longer exists.',
            });
          }
        }
        if (change.op === 'create_commitment') {
          if ((change.data.title ?? '').trim() === '') {
            errors.push({
              change_index: index,
              code: 'VALIDATION_ERROR',
              message: 'title is required',
            });
          }
          const invalid = commitmentLinksError(change.data);
          if (invalid !== undefined) {
            errors.push({ change_index: index, code: 'VALIDATION_ERROR', message: invalid });
          }
        }
        if (change.op === 'update_commitment') {
          const commitment = commitments.find((item) => item.id === change.id);
          if (commitment === undefined) {
            errors.push({
              change_index: index,
              code: 'NOT_FOUND',
              message: 'This commitment no longer exists.',
            });
          } else {
            const invalid = commitmentLinksError(change.data, commitment);
            if (invalid !== undefined) {
              errors.push({ change_index: index, code: 'VALIDATION_ERROR', message: invalid });
            }
          }
        }
      }
      if (errors.length > 0) return { applied: false, errors };

      const results: AppliedChange[] = [];
      for (let index = 0; index < changes.length; index += 1) {
        const change = changes[index];
        if (change.op === 'create_resource') {
          const id = nextId('resource', resources);
          resources.push({
            id,
            title: change.data.title ?? null,
            url: change.data.url ?? null,
            note: change.data.note ?? null,
            saved_date: change.data.saved_date ?? localToday(),
            latest_evaluation: change.data.latest_evaluation ?? null,
            commitments: [],
          });
          results.push({ change_index: index, ...(change.ref ? { ref: change.ref } : {}), id });
          continue;
        }
        if (change.op === 'delete_resource') {
          resources = resources.filter((resource) => resource.id !== change.id);
          for (const commitment of commitments) {
            let touched = false;
            if (commitment.main_resource_id === change.id) {
              commitment.main_resource_id = null;
              touched = true;
            }
            const supporting = commitment.supporting_resource_ids.filter((id) => id !== change.id);
            if (supporting.length !== commitment.supporting_resource_ids.length) {
              commitment.supporting_resource_ids = supporting;
              touched = true;
            }
            if (touched) syncCommitment(commitment);
          }
          results.push({ change_index: index, id: change.id });
          continue;
        }
        if (change.op === 'update_resource') {
          const resource = resources.find((item) => item.id === change.id) as ResourceItem;
          if (change.data.title !== undefined) resource.title = change.data.title;
          if (change.data.url !== undefined) resource.url = change.data.url;
          if (change.data.note !== undefined) resource.note = change.data.note;
          if (change.data.saved_date !== undefined) resource.saved_date = change.data.saved_date;
          if (change.data.latest_evaluation !== undefined) {
            resource.latest_evaluation = copyResource({
              ...resource,
              latest_evaluation: change.data.latest_evaluation,
            }).latest_evaluation;
          }
          results.push({ change_index: index, id: change.id });
          continue;
        }
        if (change.op === 'create_commitment') {
          const id = nextId('commitment', commitments);
          const commitment: FakeCommitment = {
            id,
            title: change.data.title ?? 'Untitled commitment',
            type: change.data.type ?? 'course',
            state: change.data.state ?? 'planned',
            main_resource_id: change.data.main_resource_id ?? null,
            supporting_resource_ids: change.data.supporting_resource_ids ?? [],
          };
          commitments.push(commitment);
          syncCommitment(commitment);
          results.push({ change_index: index, ...(change.ref ? { ref: change.ref } : {}), id });
          continue;
        }
        const commitment = commitments.find((item) => item.id === change.id) as FakeCommitment;
        if (change.data.title !== undefined) commitment.title = change.data.title;
        if (change.data.type !== undefined) commitment.type = change.data.type;
        if (change.data.state !== undefined) commitment.state = change.data.state;
        if (change.data.main_resource_id !== undefined) {
          commitment.main_resource_id = change.data.main_resource_id;
        }
        if (change.data.supporting_resource_ids !== undefined) {
          commitment.supporting_resource_ids = change.data.supporting_resource_ids;
        }
        syncCommitment(commitment);
        results.push({ change_index: index, id: change.id });
      }
      return { applied: true, results };
    },
  };

  return client;
}

import type { ApplyChangesRequest } from '../../src/operations/operations.js';
import type { ListTopicsRequest } from '../../src/operations/topics.js';
import type {
  ApplyChangesResult,
  ListResult,
  ReadResult,
  TopicItem,
  TopicOutlineItem,
  TopicProficiency,
  TopicSummary,
  WriteError,
} from '../../src/operations/types.js';
import type { KnowledgeClient } from '../../src/ui/knowledge/client.js';

export interface FakeTopic {
  id: string;
  name: string;
  parentId: string | null;
  proficiency: TopicProficiency | null;
  /** Current revision; writes bump it exactly as the server does. Defaults to 1. */
  revision?: number;
  /** Commitments linked to this topic; a branch may collect them across its topics. */
  commitments?: Array<{ id: string; title: string }>;
}

export interface FakeKnowledgeCall {
  method: 'listTopics' | 'getTopicOutline' | 'getTopic' | 'applyChanges';
  request?: unknown;
}

/**
 * A stand-in for the knowledge client that honours the read-token protocol:
 * every read mints a token covering the records it showed at their current
 * revisions, and every write is refused with the operations error codes unless
 * its tokens still cover the records it changes. Revisions bump the way the
 * server bumps them, so a store that forgets to reread fails here, not in
 * production. Not modelled: linked-commitment revisions, duplicate-name and
 * cycle refusals — those live in the real-app contract and pipeline suites.
 */
export interface FakeKnowledgeClient extends KnowledgeClient {
  /** The live seed. Assertions may read it; tests should not mutate it. */
  readonly topics: FakeTopic[];
  readonly calls: FakeKnowledgeCall[];
  /** Forces the next write to come back as an operations-style refusal. */
  refuseNext(error?: WriteError): void;
  /** Restores the original seed and clears calls and refusals. */
  reset(): void;
}

const defaultRefusal: WriteError = {
  change_index: 0,
  code: 'CONFLICT',
  message: 'This change was refused.',
};

function copySeed(seed: readonly FakeTopic[]): FakeTopic[] {
  return seed.map((topic) => ({ ...topic }));
}

function summaryOf(topics: readonly FakeTopic[], topic: FakeTopic): TopicSummary {
  const names: string[] = [];
  let cursor: FakeTopic | undefined = topic;
  while (cursor) {
    names.push(cursor.name);
    cursor =
      cursor.parentId === null ? undefined : topics.find((item) => item.id === cursor?.parentId);
  }
  return {
    id: topic.id,
    name: topic.name,
    path: names.reverse().join('/'),
    proficiency: topic.proficiency,
    has_children: topics.some((item) => item.parentId === topic.id),
  };
}

function branchIds(topics: readonly FakeTopic[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const topic of topics) {
      if (topic.parentId !== null && ids.has(topic.parentId) && !ids.has(topic.id)) {
        ids.add(topic.id);
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * The fake honours the same read-token protocol as the server: reads mint
 * covering tokens, writes refuse with READ_REQUIRED/STALE_READ when their
 * tokens no longer cover what they change, and revisions bump the way the
 * server bumps them. Duplicate-name, cycle, and linked-commitment rules stay
 * in the pipeline and contract suites.
 */
export function createFakeKnowledgeClient(seed: readonly FakeTopic[] = []): FakeKnowledgeClient {
  let topics = copySeed(seed);
  let calls: FakeKnowledgeCall[] = [];
  let refusal: WriteError | undefined;
  let nextId =
    topics.reduce((max, topic) => Math.max(max, Number(topic.id.replace(/\D/g, '')) || 0), 0) + 1;

  const revisionOf = (topic: FakeTopic): number => topic.revision ?? 1;

  /** Mints a token covering exactly the records a read showed. Opaque to callers. */
  const mintToken = (covers: ReadonlyArray<{ id: string; revision: number }>): string =>
    `fake:${btoa(JSON.stringify(covers))}`;

  const bump = (id: string): void => {
    const topic = topics.find((item) => item.id === id);
    if (topic) topic.revision = revisionOf(topic) + 1;
  };

  /** Unions every presented token into the id → revisions it covered. */
  const coverageOf = (tokens: readonly unknown[]): Map<string, Set<number>> => {
    const coverage = new Map<string, Set<number>>();
    for (const value of tokens) {
      if (typeof value !== 'string' || !value.startsWith('fake:')) continue;
      let covers: Array<{ id: string; revision: number }> | undefined;
      try {
        covers = JSON.parse(atob(value.slice('fake:'.length))) as Array<{
          id: string;
          revision: number;
        }>;
      } catch {
        continue;
      }
      for (const cover of covers ?? []) {
        const revisions = coverage.get(cover.id) ?? new Set<number>();
        revisions.add(cover.revision);
        coverage.set(cover.id, revisions);
      }
    }
    return coverage;
  };

  /** The server's refusal for a change whose covering read is missing or stale. */
  const freshnessError = (
    coverage: ReadonlyMap<string, Set<number>>,
    id: string,
    revision: number,
    index: number,
    missingMessage: string,
  ): WriteError | undefined => {
    const covered = coverage.get(id);
    if (!covered) {
      return { change_index: index, code: 'READ_REQUIRED', message: missingMessage };
    }
    if (!covered.has(revision)) {
      return {
        change_index: index,
        code: 'STALE_READ',
        message: 'The topic changed since it was read. Read it again before retrying.',
      };
    }
    return undefined;
  };

  const refused = (error: WriteError): ApplyChangesResult => ({ applied: false, errors: [error] });

  return {
    get topics() {
      return topics;
    },

    get calls() {
      return calls;
    },

    refuseNext(error = defaultRefusal) {
      refusal = error;
    },

    reset() {
      topics = copySeed(seed);
      calls = [];
      refusal = undefined;
      nextId =
        topics.reduce((max, topic) => Math.max(max, Number(topic.id.replace(/\D/g, '')) || 0), 0) +
        1;
    },

    async listTopics(request: ListTopicsRequest = {}): Promise<ListResult<TopicSummary>> {
      calls.push({ method: 'listTopics', request });
      const scopeId = request.subtree_id ?? request.parent_id;
      if (scopeId !== undefined && !topics.some((topic) => topic.id === scopeId)) {
        return { error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' } };
      }
      let scoped: FakeTopic[];
      if (request.subtree_id !== undefined) {
        const branch = branchIds(topics, request.subtree_id);
        scoped = topics.filter((topic) => branch.has(topic.id));
      } else if (request.parent_id !== undefined) {
        scoped = topics.filter((topic) => topic.parentId === request.parent_id);
      } else {
        scoped =
          request.query === undefined ? topics.filter((topic) => topic.parentId === null) : topics;
      }
      if (request.query !== undefined) {
        const search = request.query.toLowerCase();
        scoped = scoped.filter((topic) => topic.name.toLowerCase().includes(search));
      }
      return {
        items: scoped.map((topic) => summaryOf(topics, topic)),
        read_token: mintToken(
          scoped.map((topic) => ({ id: topic.id, revision: revisionOf(topic) })),
        ),
        next_cursor: null,
      };
    },

    async getTopicOutline(): Promise<ReadResult<TopicOutlineItem>> {
      calls.push({ method: 'getTopicOutline' });
      const ordered = [...topics].sort(
        (left, right) =>
          (Number(left.id.replace(/\D/g, '')) || 0) - (Number(right.id.replace(/\D/g, '')) || 0),
      );
      return {
        item: {
          topics: ordered.map((topic) => {
            const parent = topics.find((item) => item.id === topic.parentId);
            return {
              id: topic.id,
              name: topic.name,
              parent: parent ? { id: parent.id, name: parent.name } : null,
              proficiency: topic.proficiency,
              revision: revisionOf(topic),
              commitments: (topic.commitments ?? []).map((linked) => ({ ...linked })),
            };
          }),
        },
        read_token: mintToken(
          ordered.map((topic) => ({ id: topic.id, revision: revisionOf(topic) })),
        ),
      };
    },

    async getTopic(id: string): Promise<ReadResult<TopicItem>> {
      calls.push({ method: 'getTopic', request: id });
      const topic = topics.find((item) => item.id === id);
      if (!topic) {
        return { error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' } };
      }
      const parent = topics.find((item) => item.id === topic.parentId);
      return {
        item: {
          id: topic.id,
          name: topic.name,
          proficiency: topic.proficiency,
          parent: parent ? { id: parent.id, name: parent.name } : null,
          children: topics
            .filter((item) => item.parentId === topic.id)
            .map((child) => ({ id: child.id, name: child.name })),
          commitments: (topic.commitments ?? []).map((linked) => ({ ...linked })),
        },
        read_token: mintToken([{ id: topic.id, revision: revisionOf(topic) }]),
      };
    },

    async applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult> {
      calls.push({ method: 'applyChanges', request });
      if (refusal) {
        const errors = [refusal];
        refusal = undefined;
        return { applied: false, errors };
      }

      // Freshness is judged against the pre-write snapshot, as the server does,
      // so a batch's earlier changes never invalidate its later ones.
      const snapshot = new Map(topics.map((topic) => [topic.id, { ...topic }]));
      const coverage = coverageOf(request.read_tokens ?? []);

      type Pending =
        | {
            op: 'create';
            index: number;
            ref?: string;
            name: string;
            parentId: string | null;
            proficiency: TopicProficiency | null;
          }
        | {
            op: 'update';
            index: number;
            id: string;
            name?: string;
            proficiency?: TopicProficiency | null;
            hasProficiency: boolean;
            parentId?: string | null;
            hasParent: boolean;
          }
        | { op: 'delete'; index: number; id: string };
      const pending: Pending[] = [];

      for (const [changeIndex, raw] of request.changes.entries()) {
        const change = raw as {
          op: string;
          ref?: string;
          id?: string;
          data?: Record<string, unknown>;
        };

        if (change.op === 'create_topic') {
          const data = change.data ?? {};
          const parentId = (data.parent_id as string | null | undefined) ?? null;
          if (parentId !== null) {
            const parent = snapshot.get(parentId);
            if (!parent) {
              return refused({
                change_index: changeIndex,
                code: 'NOT_FOUND',
                message: 'This parent topic no longer exists.',
              });
            }
            const error = freshnessError(
              coverage,
              parent.id,
              revisionOf(parent),
              changeIndex,
              'Read the parent topic before adding a subtopic.',
            );
            if (error) return refused(error);
          }
          pending.push({
            op: 'create',
            index: changeIndex,
            ...(change.ref === undefined ? {} : { ref: change.ref }),
            name: String(data.name).trim(),
            parentId,
            proficiency: (data.proficiency as TopicProficiency | null | undefined) ?? null,
          });
          continue;
        }

        const current = change.id === undefined ? undefined : snapshot.get(change.id);
        if (!current) {
          return refused({
            change_index: changeIndex,
            code: 'NOT_FOUND',
            message: 'This topic no longer exists.',
          });
        }

        if (change.op === 'update_topic') {
          const own = freshnessError(
            coverage,
            current.id,
            revisionOf(current),
            changeIndex,
            'Read the topic before changing it.',
          );
          if (own) return refused(own);
          const data = change.data ?? {};
          const hasParent = 'parent_id' in data;
          const parentId = hasParent
            ? ((data.parent_id as string | null | undefined) ?? null)
            : undefined;
          if (parentId !== undefined && parentId !== null && parentId !== current.parentId) {
            const parent = snapshot.get(parentId);
            if (!parent) {
              return refused({
                change_index: changeIndex,
                code: 'NOT_FOUND',
                message: 'This parent topic no longer exists.',
              });
            }
            const parentError = freshnessError(
              coverage,
              parent.id,
              revisionOf(parent),
              changeIndex,
              'Read the new parent topic before moving a topic under it.',
            );
            if (parentError) return refused(parentError);
          }
          pending.push({
            op: 'update',
            index: changeIndex,
            id: current.id,
            name: data.name === undefined ? undefined : String(data.name),
            proficiency: data.proficiency as TopicProficiency | null | undefined,
            hasProficiency: 'proficiency' in data,
            parentId,
            hasParent,
          });
          continue;
        }

        if (change.op === 'delete_topic') {
          const own = freshnessError(
            coverage,
            current.id,
            revisionOf(current),
            changeIndex,
            'Read every topic in this branch before deleting it.',
          );
          if (own) return refused(own);
          for (const branchId of branchIds([...snapshot.values()], current.id)) {
            const branchRow = snapshot.get(branchId);
            if (!branchRow) continue;
            const branchError = freshnessError(
              coverage,
              branchRow.id,
              revisionOf(branchRow),
              changeIndex,
              'Read every topic in this branch before deleting it.',
            );
            if (branchError) return refused(branchError);
          }
          pending.push({ op: 'delete', index: changeIndex, id: current.id });
          continue;
        }

        return refused({
          change_index: changeIndex,
          code: 'VALIDATION_ERROR',
          message: `Unknown topic change "${change.op}".`,
        });
      }

      // Every freshness check passed; apply against the live set, bumping the
      // records a read of them would show changing, exactly as the server does.
      const results: Array<{ change_index: number; ref?: string; id: string }> = [];
      for (const change of pending) {
        if (change.op === 'create') {
          const id = `topic_${nextId++}`;
          topics.push({
            id,
            name: change.name,
            parentId: change.parentId,
            proficiency: change.proficiency,
          });
          if (change.parentId !== null) bump(change.parentId);
          results.push({
            change_index: change.index,
            ...(change.ref === undefined ? {} : { ref: change.ref }),
            id,
          });
          continue;
        }

        const topic = topics.find((item) => item.id === change.id);
        if (!topic) continue;

        if (change.op === 'update') {
          const oldParentId = topic.parentId;
          const parentChanged = change.hasParent && change.parentId !== oldParentId;
          const nameChanged = change.name !== undefined && change.name !== topic.name;
          if (change.name !== undefined) topic.name = change.name;
          if (change.hasProficiency) topic.proficiency = change.proficiency ?? null;
          if (change.hasParent) topic.parentId = change.parentId ?? null;
          bump(topic.id);
          if (parentChanged) {
            if (oldParentId !== null) bump(oldParentId);
            if (topic.parentId !== null) bump(topic.parentId);
          } else if (nameChanged && oldParentId !== null) {
            bump(oldParentId);
          }
          results.push({ change_index: change.index, id: topic.id });
          continue;
        }

        const branch = branchIds(topics, topic.id);
        const oldParentId = topic.parentId;
        topics = topics.filter((item) => !branch.has(item.id));
        if (oldParentId !== null) bump(oldParentId);
        results.push({ change_index: change.index, id: topic.id });
      }
      return { applied: true, results };
    },
  };
}

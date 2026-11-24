import type { ApplyChangesRequest } from '../../operations/operations.js';
import type { ListTopicsRequest } from '../../operations/topics.js';
import type { ApplyChangesResult, TopicProficiency, TopicSummary } from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';

export interface TopicRead {
  items: TopicSummary[];
  read_token: string;
  next_cursor: string | null;
}

/** A refused read, keeping the operations error code for callers that care why. */
export class KnowledgeReadError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'KnowledgeReadError';
  }
}

/** Loads one topic scope and keeps the token for writes that need covering evidence. */
export async function readTopics(
  client: KnowledgeClient,
  request: ListTopicsRequest = {},
): Promise<TopicRead> {
  const result = await client.listTopics(request);
  if ('error' in result) throw new KnowledgeReadError(result.error.message, result.error.code);
  return { items: result.items, read_token: result.read_token, next_cursor: result.next_cursor };
}

/** One message for a shown error, whether it came from a refusal or a thrown cause. */
export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Reads every page of one list request, returning the items and each page's token. */
async function readEveryPage(
  client: KnowledgeClient,
  request: Omit<ListTopicsRequest, 'cursor'>,
): Promise<{ items: TopicSummary[]; readTokens: string[] }> {
  const items: TopicSummary[] = [];
  const readTokens: string[] = [];
  let cursor: string | undefined;
  do {
    const read = await readTopics(client, {
      ...request,
      ...(cursor === undefined ? {} : { cursor }),
    });
    items.push(...read.items);
    readTokens.push(read.read_token);
    cursor = read.next_cursor ?? undefined;
  } while (cursor !== undefined);
  return { items, readTokens };
}

export interface TopicTreeEntry {
  id: string;
  name: string;
  parentId: string | null;
  proficiency: TopicProficiency | null;
}

/**
 * Loads every topic by walking the tree breadth-first. No full-tree read exists,
 * so each topic's children are read by parent, following every page cursor.
 */
export async function readTopicTree(client: KnowledgeClient): Promise<TopicTreeEntry[]> {
  const topics: TopicTreeEntry[] = [];
  const queue: Array<string | null> = [null];
  for (let index = 0; index < queue.length; index += 1) {
    const parentId = queue[index] as string | null;
    const { items } = await readEveryPage(client, {
      ...(parentId === null ? {} : { parent_id: parentId }),
      limit: 100,
    });
    for (const item of items) {
      topics.push({
        id: item.id,
        name: item.name,
        parentId,
        proficiency: item.proficiency,
      });
      queue.push(item.id);
    }
  }
  return topics;
}

/** Turns tree entries into summaries that carry their full slash path, for pickers. */
export function summariesOf(
  topics: readonly TopicTreeEntry[],
  byId: ReadonlyMap<string, TopicTreeEntry> = new Map(topics.map((topic) => [topic.id, topic])),
): TopicSummary[] {
  const parentIds = new Set(
    topics.flatMap((topic) => (topic.parentId === null ? [] : [topic.parentId])),
  );
  return topics.map((topic) => {
    const names = [topic.name];
    let parentId = topic.parentId;
    while (parentId !== null) {
      const parent = byId.get(parentId);
      if (!parent) break;
      names.push(parent.name);
      parentId = parent.parentId;
    }
    return {
      id: topic.id,
      name: topic.name,
      path: names.reverse().join('/'),
      proficiency: topic.proficiency,
      has_children: parentIds.has(topic.id),
    };
  });
}

export function addRootTopic(
  client: KnowledgeClient,
  name: string,
  readTokens: string[] = [],
): Promise<ApplyChangesResult> {
  return createTopic(client, name, undefined, readTokens);
}

export function addSubtopic(
  client: KnowledgeClient,
  parentId: string,
  name: string,
  readTokens: string[],
): Promise<ApplyChangesResult> {
  return createTopic(client, name, parentId, readTokens);
}

function createTopic(
  client: KnowledgeClient,
  name: string,
  parentId: string | undefined,
  readTokens: string[],
): Promise<ApplyChangesResult> {
  const request: ApplyChangesRequest = {
    read_tokens: readTokens,
    changes: [
      {
        op: 'create_topic',
        data: parentId === undefined ? { name } : { name, parent_id: parentId },
      },
    ],
  };
  return client.applyChanges(request);
}

export function renameTopic(
  client: KnowledgeClient,
  id: string,
  name: string,
  readTokens: string[],
): Promise<ApplyChangesResult> {
  return client.applyChanges({
    read_tokens: readTokens,
    changes: [{ op: 'update_topic', id, data: { name } }],
  });
}

/** null clears to Unreported; 'none' is an explicit report of no proficiency. */
export function setProficiency(
  client: KnowledgeClient,
  id: string,
  proficiency: TopicProficiency | null,
  readTokens: string[],
): Promise<ApplyChangesResult> {
  return client.applyChanges({
    read_tokens: readTokens,
    changes: [{ op: 'update_topic', id, data: { proficiency } }],
  });
}

/**
 * Moves a topic under a new parent (null for top level) in one write, after
 * reading both records so the request carries covering evidence.
 */
export async function moveTopic(
  client: KnowledgeClient,
  id: string,
  parentId: string | null,
): Promise<ApplyChangesResult> {
  const readTokens: string[] = [];
  for (const readId of parentId === null ? [id] : [id, parentId]) {
    const read = await client.getTopic(readId);
    if ('error' in read) throw new Error(read.error.message);
    readTokens.push(read.read_token);
  }
  return client.applyChanges({
    read_tokens: readTokens,
    changes: [{ op: 'update_topic', id, data: { parent_id: parentId } }],
  });
}

export function parentPathOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

export interface BranchEvidence {
  /** Every topic in the branch, root first as the subtree read returns it. */
  topics: TopicSummary[];
  /** Commitments linked to any topic in the branch, one entry per commitment. */
  commitments: Array<{ id: string; title: string }>;
  /** Tokens covering every topic and linked commitment read. */
  readTokens: string[];
}

/**
 * Reads a whole branch: every subtree page plus each topic's detail. A delete
 * needs evidence for every descendant and the get reads reveal linked commitments.
 */
export async function readBranch(client: KnowledgeClient, rootId: string): Promise<BranchEvidence> {
  const { items: topics, readTokens } = await readEveryPage(client, {
    subtree_id: rootId,
    limit: 100,
  });

  const commitments = new Map<string, { id: string; title: string }>();
  for (const topic of topics) {
    const read = await client.getTopic(topic.id);
    if ('error' in read) throw new KnowledgeReadError(read.error.message, read.error.code);
    readTokens.push(read.read_token);
    for (const commitment of read.item.commitments) {
      commitments.set(commitment.id, commitment);
    }
  }

  return { topics, commitments: [...commitments.values()], readTokens };
}

export function deleteBranch(
  client: KnowledgeClient,
  id: string,
  readTokens: string[],
): Promise<ApplyChangesResult> {
  return client.applyChanges({
    read_tokens: readTokens,
    changes: [{ op: 'delete_topic', id }],
  });
}

export interface SameNameTopics {
  /** The topic with this name under the same parent, which the domain refuses to duplicate. */
  sameParent?: TopicSummary;
  /** Topics with this name elsewhere in the tree, which are allowed. */
  elsewhere: TopicSummary[];
}

/** Searches names across the whole tree and classifies the exact matches by parent. */
export async function findSameNameTopics(
  client: KnowledgeClient,
  name: string,
  parentPath: string,
  excludeId: string,
): Promise<SameNameTopics> {
  const search = name.trim();
  const matches: SameNameTopics = { elsewhere: [] };
  if (search === '') return matches;

  const wanted = search.toLowerCase();
  const parent = parentPath.toLowerCase();
  const { items } = await readEveryPage(client, { query: search, limit: 100 });
  for (const topic of items) {
    if (topic.id === excludeId || topic.name.toLowerCase() !== wanted) continue;
    if (parentPathOf(topic.path).toLowerCase() === parent) {
      matches.sameParent ??= topic;
    } else {
      matches.elsewhere.push(topic);
    }
  }

  return matches;
}

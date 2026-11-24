import type { ApplyChangesRequest } from '../../operations/operations.js';
import type { ListTopicsRequest } from '../../operations/topics.js';
import type { ApplyChangesResult, TopicProficiency, TopicSummary } from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';

export interface TopicRead {
  items: TopicSummary[];
  read_token: string;
  next_cursor: string | null;
}

/** Loads one topic scope and keeps the token for writes that need covering evidence. */
export async function readTopics(
  client: KnowledgeClient,
  request: ListTopicsRequest = {},
): Promise<TopicRead> {
  const result = await client.listTopics(request);
  if ('error' in result) throw new Error(result.error.message);
  return { items: result.items, read_token: result.read_token, next_cursor: result.next_cursor };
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
    let cursor: string | undefined;
    do {
      const read = await readTopics(client, {
        ...(parentId === null ? {} : { parent_id: parentId }),
        limit: 100,
        ...(cursor === undefined ? {} : { cursor }),
      });
      for (const item of read.items) {
        topics.push({
          id: item.id,
          name: item.name,
          parentId,
          proficiency: item.proficiency,
        });
        queue.push(item.id);
      }
      cursor = read.next_cursor ?? undefined;
    } while (cursor !== undefined);
  }
  return topics;
}

export function addRootTopic(
  client: KnowledgeClient,
  name: string,
  readTokens: string[],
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
  let cursor: string | undefined;
  do {
    const read = await readTopics(client, {
      query: search,
      limit: 100,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const topic of read.items) {
      if (topic.id === excludeId || topic.name.toLowerCase() !== wanted) continue;
      if (parentPathOf(topic.path).toLowerCase() === parent) {
        matches.sameParent ??= topic;
      } else {
        matches.elsewhere.push(topic);
      }
    }
    cursor = read.next_cursor ?? undefined;
  } while (cursor !== undefined);

  return matches;
}

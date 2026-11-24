import type { ApplyChangesRequest } from '../../operations/operations.js';
import type {
  ApplyChangesResult,
  TopicOutlineTopic,
  TopicProficiency,
  TopicSummary,
} from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';

export interface TopicOutlineRead {
  topics: TopicOutlineTopic[];
  read_token: string;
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

/** The whole tree and its covering token, in one read. */
export async function readOutline(client: KnowledgeClient): Promise<TopicOutlineRead> {
  const result = await client.getTopicOutline();
  if ('error' in result) throw new KnowledgeReadError(result.error.message, result.error.code);
  return { topics: result.item.topics, read_token: result.read_token };
}

/** One message for a shown error, whether it came from a refusal or a thrown cause. */
export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export interface TopicTreeEntry {
  id: string;
  name: string;
  parentId: string | null;
  proficiency: TopicProficiency | null;
}

/** The outline's parent links in the shape the tree and graph walk. */
export function entriesOf(topics: readonly TopicOutlineTopic[]): TopicTreeEntry[] {
  return topics.map((topic) => ({
    id: topic.id,
    name: topic.name,
    parentId: topic.parent?.id ?? null,
    proficiency: topic.proficiency,
  }));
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
  /** Every topic in the branch, in outline order. */
  topics: TopicSummary[];
  /** Commitments linked to any topic in the branch, one entry per commitment. */
  commitments: Array<{ id: string; title: string }>;
  /** The outline's single token, which covers every topic and linked commitment. */
  readTokens: string[];
}

/** The branch's topics and linked commitments, derived from one loaded outline. */
export function branchEvidenceOf(outline: TopicOutlineRead, rootId: string): BranchEvidence {
  const branch = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const topic of outline.topics) {
      const parentId = topic.parent?.id;
      if (parentId !== undefined && branch.has(parentId) && !branch.has(topic.id)) {
        branch.add(topic.id);
        grew = true;
      }
    }
  }

  const commitments = new Map<string, { id: string; title: string }>();
  for (const topic of outline.topics) {
    if (!branch.has(topic.id)) continue;
    for (const commitment of topic.commitments) commitments.set(commitment.id, commitment);
  }

  return {
    topics: summariesOf(entriesOf(outline.topics)).filter((topic) => branch.has(topic.id)),
    commitments: [...commitments.values()],
    readTokens: [outline.read_token],
  };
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

/** Classifies exact name matches from an already loaded outline by parent. */
export function findSameNameTopics(
  topics: readonly TopicSummary[],
  name: string,
  parentPath: string,
  excludeId: string,
): SameNameTopics {
  const search = name.trim();
  const matches: SameNameTopics = { elsewhere: [] };
  if (search === '') return matches;

  const wanted = search.toLowerCase();
  const parent = parentPath.toLowerCase();
  for (const topic of topics) {
    if (topic.id === excludeId || topic.name.toLowerCase() !== wanted) continue;
    if (parentPathOf(topic.path).toLowerCase() === parent) {
      matches.sameParent ??= topic;
    } else {
      matches.elsewhere.push(topic);
    }
  }

  return matches;
}

import type { ApplyChangesRequest } from '../../operations/operations.js';
import type { ListTopicsRequest } from '../../operations/topics.js';
import type { ApplyChangesResult, TopicSummary } from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';

export interface TopicRead {
  items: TopicSummary[];
  read_token: string;
}

/** Loads one topic scope and keeps the token for writes that need covering evidence. */
export async function readTopics(
  client: KnowledgeClient,
  request: ListTopicsRequest = {},
): Promise<TopicRead> {
  const result = await client.listTopics(request);
  if ('error' in result) throw new Error(result.error.message);
  return { items: result.items, read_token: result.read_token };
}

export function addRootTopic(
  client: KnowledgeClient,
  name: string,
  readTokens: string[],
): Promise<ApplyChangesResult> {
  const request: ApplyChangesRequest = {
    read_tokens: readTokens,
    changes: [{ op: 'create_topic', data: { name } }],
  };
  return client.applyChanges(request);
}

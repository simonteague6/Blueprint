import type { TopicItem, TopicOutlineTopic } from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';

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

/** The editor's covering read of the topic it shows. */
export interface EditorRead {
  item: TopicItem;
  read_token: string;
}

/**
 * A move presents the topic and, unless it goes to top level, its new parent:
 * the server checks freshness for both records.
 */
export async function moveEvidence(
  client: KnowledgeClient,
  topicId: string,
  parentId: string | null,
): Promise<string[]> {
  const readTokens: string[] = [];
  for (const readId of parentId === null ? [topicId] : [topicId, parentId]) {
    const read = await client.getTopic(readId);
    if ('error' in read) throw new KnowledgeReadError(read.error.message, read.error.code);
    readTokens.push(read.read_token);
  }
  return readTokens;
}

/** Rename, subtopic, and rating reuse the read that opened the editor. */
export function editEvidence(read: EditorRead): string[] {
  return [read.read_token];
}

/** A branch delete presents the outline's single covering token. */
export function deleteEvidence(outline: {
  topics: TopicOutlineTopic[];
  read_token: string;
}): string[] {
  return [outline.read_token];
}

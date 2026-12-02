import { describe, expect, it } from 'vite-plus/test';
import { createFakeKnowledgeClient } from './fixtures/knowledge-client.js';

const seed = [
  { id: 'topic_1', name: 'Go', parentId: null, proficiency: null },
  { id: 'topic_2', name: 'Syntax', parentId: 'topic_1', proficiency: null },
];

describe('the knowledge client fake honours the read-token protocol', () => {
  it('refuses an update whose topic was never read', async () => {
    const client = createFakeKnowledgeClient(seed);

    const result = await client.applyChanges({
      read_tokens: [],
      changes: [{ op: 'update_topic', id: 'topic_1', data: { name: 'Golang' } }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        { change_index: 0, code: 'READ_REQUIRED', message: 'Read the topic before changing it.' },
      ],
    });
  });

  it('refuses a subtopic create whose parent was never read', async () => {
    const client = createFakeKnowledgeClient(seed);

    const result = await client.applyChanges({
      read_tokens: [],
      changes: [{ op: 'create_topic', data: { name: 'Generics', parent_id: 'topic_1' } }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the parent topic before adding a subtopic.',
        },
      ],
    });
  });

  it('refuses a branch delete unless every member was read', async () => {
    const client = createFakeKnowledgeClient(seed);
    const root = await client.getTopic('topic_1');
    if ('error' in root) throw new Error('the topic read failed');

    const result = await client.applyChanges({
      read_tokens: [root.read_token],
      changes: [{ op: 'delete_topic', id: 'topic_1' }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read every topic in this branch before deleting it.',
        },
      ],
    });
  });

  it('refuses a repeat write that presents the read from before the last change', async () => {
    const client = createFakeKnowledgeClient(seed);
    const read = await client.getTopic('topic_1');
    if ('error' in read) throw new Error('the topic read failed');

    const first = await client.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_topic', id: 'topic_1', data: { name: 'Golang' } }],
    });
    expect(first.applied).toBe(true);

    const second = await client.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_topic', id: 'topic_1', data: { name: 'Go again' } }],
    });
    expect(second).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The topic changed since it was read. Read it again before retrying.',
        },
      ],
    });
  });

  it('bumps the parent a read of it would show changing', async () => {
    const client = createFakeKnowledgeClient(seed);
    const revisionOf = async (id: string): Promise<number> => {
      const outline = await client.getTopicOutline();
      if ('error' in outline) throw new Error('the outline read failed');
      return outline.item.topics.find((topic) => topic.id === id)?.revision ?? 0;
    };
    expect(await revisionOf('topic_1')).toBe(1);

    const read = await client.getTopic('topic_2');
    if ('error' in read) throw new Error('the topic read failed');
    const applied = await client.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_topic', id: 'topic_2', data: { name: 'Go syntax' } }],
    });
    expect(applied.applied).toBe(true);

    expect(await revisionOf('topic_1')).toBe(2);
  });

  it('ignores tokens the fake never minted', async () => {
    const client = createFakeKnowledgeClient(seed);

    const result = await client.applyChanges({
      read_tokens: ['fake-token-1'],
      changes: [{ op: 'update_topic', id: 'topic_1', data: { name: 'Golang' } }],
    });

    expect(result.applied).toBe(false);
    expect(result.applied === false && result.errors[0]?.code).toBe('READ_REQUIRED');
  });
});

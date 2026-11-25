import { rm } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { KnowledgeClient } from '../src/ui/knowledge/client.js';
import { createHttpKnowledgeClient } from '../src/ui/knowledge/client.js';
import { createTopicStore, type TopicStore } from '../src/ui/knowledge/topics.js';
import { startServe, type ServeProcess } from './harness.js';

// These scenarios and assertions are ticket B's verbatim. Only construction and
// call syntax changed when the helpers became the store; the evidence seam is
// unchanged.
let serve: ServeProcess;
let client: KnowledgeClient;
let store: TopicStore;

beforeAll(async () => {
  serve = await startServe();
  client = createHttpKnowledgeClient((input, init) => serve.fetch(String(input), init));
  store = createTopicStore(client);
  await store.load();
});

afterAll(async () => {
  await serve.stop();
  await rm(serve.dataDir, { recursive: true, force: true });
});

async function coveringRead(id: string, through: KnowledgeClient = client) {
  const result = await through.getTopic(id);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

async function outlineOf() {
  const result = await client.getTopicOutline();
  if ('error' in result) throw new Error(result.error.message);
  return result.item.topics;
}

async function rootTopic(name: string): Promise<string> {
  const result = await store.addRoot(name);
  if (!result.applied) throw new Error(`Could not create ${name}`);
  return result.results[0]?.id ?? '';
}

async function subtopic(parentId: string, name: string): Promise<string> {
  await store.openTopic(parentId);
  const result = await store.addSubtopic(name);
  if (!result.applied) throw new Error(`Could not create ${name}`);
  return result.results[0]?.id ?? '';
}

describe('knowledge writes against the real app', () => {
  it('accepts a new root topic and shows it in the outline', async () => {
    const result = await store.addRoot('Contract root');
    expect(result.applied).toBe(true);
    if (!result.applied) return;

    const id = result.results[0]?.id;
    expect((await outlineOf()).find((topic) => topic.id === id)).toMatchObject({
      name: 'Contract root',
      parent: null,
      proficiency: null,
    });
  });

  it('accepts a subtopic using the editor covering read', async () => {
    const parentId = await rootTopic('Contract subtopic parent');
    await store.openTopic(parentId);
    const result = await store.addSubtopic('Contract subtopic child');
    expect(result.applied).toBe(true);

    expect(
      (await outlineOf()).find((topic) => topic.name === 'Contract subtopic child')?.parent,
    ).toEqual({ id: parentId, name: 'Contract subtopic parent' });
  });

  it('accepts a rename using the editor covering read', async () => {
    const id = await rootTopic('Contract rename before');
    await store.openTopic(id);
    const result = await store.rename('Contract rename after');
    expect(result.applied).toBe(true);

    expect((await coveringRead(id)).item.name).toBe('Contract rename after');
  });

  it('accepts ratings including clearing', async () => {
    const id = await rootTopic('Contract rating');
    await store.openTopic(id);
    const rated = await store.rate('advanced');
    expect(rated.applied).toBe(true);
    expect((await coveringRead(id)).item.proficiency).toBe('advanced');

    const cleared = await store.rate(null);
    expect(cleared.applied).toBe(true);
    expect((await coveringRead(id)).item.proficiency).toBeNull();
  });

  it('moves under a parent and back to top level', async () => {
    const parentId = await rootTopic('Contract move parent');
    const movingId = await rootTopic('Contract move child');
    const moved = await store.move(movingId, parentId);
    expect(moved.applied).toBe(true);
    expect((await outlineOf()).find((topic) => topic.id === movingId)?.parent).toEqual({
      id: parentId,
      name: 'Contract move parent',
    });

    const promoted = await store.move(movingId, null);
    expect(promoted.applied).toBe(true);
    expect((await outlineOf()).find((topic) => topic.id === movingId)?.parent).toBeNull();
  });

  it('deletes a multi-topic branch from the outline coverage', async () => {
    const rootId = await rootTopic('Contract delete root');
    const childId = await subtopic(rootId, 'Contract delete child');
    const grandchildId = await subtopic(childId, 'Contract delete grandchild');
    const keptId = await rootTopic('Contract delete kept');

    await store.openTopic(rootId);
    const result = await store.deleteBranch();
    expect(result.applied).toBe(true);

    const ids = (await outlineOf()).map((topic) => topic.id);
    expect(ids).not.toContain(rootId);
    expect(ids).not.toContain(childId);
    expect(ids).not.toContain(grandchildId);
    expect(ids).toContain(keptId);
  });

  it('refuses a move that presents the topic but not its new parent', async () => {
    const targetId = await rootTopic('Contract refuse move target');
    const movingId = await rootTopic('Contract refuse move source');
    const read = await coveringRead(movingId);

    const result = await client.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_topic', id: movingId, data: { parent_id: targetId } }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the new parent topic before moving a topic under it.',
        },
      ],
    });
    expect((await coveringRead(movingId)).item.parent).toBeNull();
  });

  it('refuses a rename without the topic read', async () => {
    const id = await rootTopic('Contract refuse rename');

    const result = await client.applyChanges({
      read_tokens: [],
      changes: [{ op: 'update_topic', id, data: { name: 'Contract refused rename' } }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the topic before changing it.',
        },
      ],
    });
    expect((await coveringRead(id)).item.name).toBe('Contract refuse rename');
  });

  it('refuses a rating without the topic read', async () => {
    const id = await rootTopic('Contract refuse rating');

    const result = await client.applyChanges({
      read_tokens: [],
      changes: [{ op: 'update_topic', id, data: { proficiency: 'expert' } }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the topic before changing it.',
        },
      ],
    });
    expect((await coveringRead(id)).item.proficiency).toBeNull();
  });

  it('refuses a subtopic without the parent read', async () => {
    const parentId = await rootTopic('Contract refuse subtopic parent');

    const result = await client.applyChanges({
      read_tokens: [],
      changes: [
        { op: 'create_topic', data: { name: 'Contract refused child', parent_id: parentId } },
      ],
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
    expect((await outlineOf()).some((topic) => topic.name === 'Contract refused child')).toBe(
      false,
    );
  });

  it('refuses a branch delete covered by the root alone, then accepts the outline token', async () => {
    const rootId = await rootTopic('Contract refuse delete root');
    const childId = await subtopic(rootId, 'Contract refuse delete child');
    const grandchildId = await subtopic(childId, 'Contract refuse delete grandchild');
    const rootRead = await coveringRead(rootId);

    const refused = await client.applyChanges({
      read_tokens: [rootRead.read_token],
      changes: [{ op: 'delete_topic', id: rootId }],
    });

    expect(refused).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read every topic in this branch before deleting it.',
        },
      ],
    });
    const before = (await outlineOf()).map((topic) => topic.id);
    expect(before).toContain(rootId);
    expect(before).toContain(childId);
    expect(before).toContain(grandchildId);

    await store.openTopic(rootId);
    const accepted = await store.deleteBranch();
    expect(accepted.applied).toBe(true);
    const after = (await outlineOf()).map((topic) => topic.id);
    expect(after).not.toContain(rootId);
    expect(after).not.toContain(childId);
    expect(after).not.toContain(grandchildId);
  });

  it('refuses stale evidence with the server message', async () => {
    const id = await rootTopic('Contract stale before');
    const stale = await coveringRead(id);
    const changed = await client.applyChanges({
      read_tokens: [(await coveringRead(id)).read_token],
      changes: [{ op: 'update_topic', id, data: { name: 'Contract stale after' } }],
    });
    expect(changed.applied).toBe(true);

    const result = await client.applyChanges({
      read_tokens: [stale.read_token],
      changes: [{ op: 'update_topic', id, data: { name: 'Contract stale attempt' } }],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The topic changed since it was read. Read it again before retrying.',
        },
      ],
    });
    expect((await coveringRead(id)).item.name).toBe('Contract stale after');
  });

  it('surfaces a genuine race as the server message through a store action, without retrying', async () => {
    const id = await rootTopic('Contract race before');
    const second = createHttpKnowledgeClient((input, init) => serve.fetch(String(input), init));
    let raced = false;
    let writes = 0;
    const racing: KnowledgeClient = {
      ...client,
      applyChanges: async (request) => {
        writes += 1;
        if (!raced) {
          raced = true;
          const read = await coveringRead(id, second);
          const winner = await second.applyChanges({
            read_tokens: [read.read_token],
            changes: [{ op: 'update_topic', id, data: { name: 'Contract race winner' } }],
          });
          expect(winner.applied).toBe(true);
        }
        return client.applyChanges(request);
      },
    };
    const racingStore = createTopicStore(racing);
    await racingStore.load();
    await racingStore.openTopic(id);

    const result = await racingStore.rename('Contract race loser');

    expect(writes).toBe(1);
    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The topic changed since it was read. Read it again before retrying.',
        },
      ],
    });
    expect((await coveringRead(id)).item.name).toBe('Contract race winner');
  });
});

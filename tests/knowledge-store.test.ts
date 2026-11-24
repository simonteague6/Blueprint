import { rm } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { KnowledgeClient } from '../src/ui/knowledge/client.js';
import { createHttpKnowledgeClient } from '../src/ui/knowledge/client.js';
import { createTopicStore, type TopicStoreState } from '../src/ui/knowledge/topics.js';
import { startServe, type ServeProcess } from './harness.js';

let serve: ServeProcess;
let client: KnowledgeClient;

beforeAll(async () => {
  serve = await startServe();
  client = createHttpKnowledgeClient((input, init) => serve.fetch(String(input), init));
});

afterAll(async () => {
  await serve.stop();
  await rm(serve.dataDir, { recursive: true, force: true });
});

async function createTopic(name: string, parentId?: string): Promise<string> {
  const readTokens = parentId === undefined ? [] : [(await coveringRead(parentId)).read_token];
  const result = await client.applyChanges({
    read_tokens: readTokens,
    changes: [
      {
        op: 'create_topic',
        data: parentId === undefined ? { name } : { name, parent_id: parentId },
      },
    ],
  });
  if (!result.applied) throw new Error(`Could not create ${name}: ${result.errors[0]?.message}`);
  return result.results[0]?.id ?? '';
}

async function coveringRead(id: string) {
  const result = await client.getTopic(id);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

async function outlineRead() {
  const result = await client.getTopicOutline();
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

function names(topics: ReadonlyArray<{ name: string }>): string[] {
  return topics.map((topic) => topic.name);
}

describe('topic store loading', () => {
  it('loads an empty outline as a ready tree', async () => {
    const store = createTopicStore(client);

    await store.load();

    const state = store.getState();
    expect(state.status).toBe('ready');
    expect(state.error).toBeUndefined();
    expect(state.outline?.topics).toEqual([]);
    expect(state.tree?.roots).toEqual([]);
    expect(store.allSummaries()).toEqual([]);
    expect(state.expanded.size).toBe(0);
    expect(state.open).toBeUndefined();
  });

  it('derives roots, children, paths, and has_children once from the outline', async () => {
    const rootA = await createTopic('Store tree root A');
    const childA1 = await createTopic('Store tree child A1', rootA);
    const grandchild = await createTopic('Store tree grandchild A1a', childA1);
    const childA2 = await createTopic('Store tree child A2', rootA);
    const rootB = await createTopic('Store tree root B');
    const store = createTopicStore(client);

    await store.load();

    const state = store.getState();
    expect(names(state.tree?.roots ?? [])).toEqual(['Store tree root A', 'Store tree root B']);
    expect(state.tree?.roots[0]?.has_children).toBe(true);
    expect(state.tree?.roots[1]?.has_children).toBe(false);
    expect(store.summaryOf(grandchild)).toMatchObject({
      name: 'Store tree grandchild A1a',
      path: 'Store tree root A/Store tree child A1/Store tree grandchild A1a',
      has_children: false,
    });
    expect(names(store.childrenOf(rootA))).toEqual(['Store tree child A1', 'Store tree child A2']);
    expect(names(store.childrenOf(childA2))).toEqual([]);
    expect(store.childrenOf(rootB)).toEqual([]);
    expect(store.summaryOf('missing')).toBeUndefined();
    expect(store.childrenOf('missing')).toEqual([]);
    expect(store.allSummaries()).toHaveLength(5);
    expect(state.outline?.read_token).toBeTruthy();
  });

  it('loads the whole tree with exactly one outline read and no detail reads', async () => {
    await createTopic('Store one read root');
    let outlineReads = 0;
    let detailReads = 0;
    const counted: KnowledgeClient = {
      ...client,
      getTopicOutline: () => {
        outlineReads += 1;
        return client.getTopicOutline();
      },
      getTopic: (id) => {
        detailReads += 1;
        return client.getTopic(id);
      },
    };
    const store = createTopicStore(counted);

    await store.load();

    expect(outlineReads).toBe(1);
    expect(detailReads).toBe(0);
    expect(store.getState().status).toBe('ready');
  });

  it('keeps expanded ids across a reload and drops ids no longer in the tree', async () => {
    const root = await createTopic('Store expansion root');
    const child = await createTopic('Store expansion child', root);
    const store = createTopicStore(client);
    await store.load();
    store.toggleExpanded(root);
    store.toggleExpanded(child);

    await store.load();

    expect(store.getState().expanded.has(root)).toBe(true);
    expect(store.getState().expanded.has(child)).toBe(true);

    await store.addRoot('Store expansion after refresh');
    expect(store.getState().expanded.has(root)).toBe(true);
    expect(store.getState().expanded.has(child)).toBe(true);

    const outline = await outlineRead();
    const deleted = await client.applyChanges({
      read_tokens: [outline.read_token],
      changes: [{ op: 'delete_topic', id: child }],
    });
    expect(deleted.applied).toBe(true);

    await store.load();

    expect(store.getState().expanded.has(root)).toBe(true);
    expect(store.getState().expanded.has(child)).toBe(false);
  });

  it('notifies subscribers with stable snapshots only when state changes', async () => {
    const store = createTopicStore(client);
    const states: TopicStoreState[] = [];
    const unsubscribe = store.subscribe(() => states.push(store.getState()));
    const before = store.getState();

    expect(store.getState()).toBe(before);
    await store.load();
    const loaded = store.getState();
    expect(loaded).not.toBe(before);
    expect(store.getState()).toBe(loaded);
    expect(states.length).toBeGreaterThan(0);
    expect(states[states.length - 1]).toBe(loaded);

    unsubscribe();
    const count = states.length;
    store.toggleExpanded('nobody');
    expect(states).toHaveLength(count);
  });
});

describe('topic store editor', () => {
  it('opens one topic with its covering detail read and closes it', async () => {
    const id = await createTopic('Store open topic');
    let detailReads = 0;
    const counted = createTopicStore({
      ...client,
      getTopic: (topicId) => {
        detailReads += 1;
        return client.getTopic(topicId);
      },
    } satisfies KnowledgeClient);

    await counted.load();
    const opened = counted.openTopic(id);
    expect(counted.getState().open).toMatchObject({ id, status: 'loading' });
    await opened;

    expect(detailReads).toBe(1);
    expect(counted.getState().open).toMatchObject({
      id,
      status: 'ready',
      read: { item: { id, name: 'Store open topic' } },
    });
    expect(counted.getState().open?.read?.read_token).toBeTruthy();

    counted.closeTopic();
    expect(counted.getState().open).toBeUndefined();
  });

  it('reports a refused detail read on the open topic', async () => {
    const store = createTopicStore({
      ...client,
      getTopic: async () => ({
        error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
      }),
    } satisfies KnowledgeClient);

    await store.openTopic('topic_999999');

    expect(store.getState().open).toEqual({
      id: 'topic_999999',
      status: 'error',
      error: 'This topic no longer exists.',
    });
  });
});

describe('topic store actions', () => {
  it('adds a root topic and refreshes the tree', async () => {
    const store = createTopicStore(client);
    await store.load();

    const result = await store.addRoot('Store action root');

    expect(result.applied).toBe(true);
    if (!result.applied) return;
    const id = result.results[0]?.id ?? '';
    expect(store.summaryOf(id)).toMatchObject({
      name: 'Store action root',
      path: 'Store action root',
    });
    expect(names(store.getState().tree?.roots ?? [])).toContain('Store action root');
  });

  it('adds a subtopic from the open read, expands the parent, and updates the open read', async () => {
    const parentId = await createTopic('Store action parent');
    const store = createTopicStore(client);
    await store.load();
    await store.openTopic(parentId);

    const result = await store.addSubtopic('Store action child');

    expect(result.applied).toBe(true);
    if (!result.applied) return;
    const childId = result.results[0]?.id ?? '';
    expect(store.getState().expanded.has(parentId)).toBe(true);
    expect(store.childrenOf(parentId).map((topic) => topic.name)).toContain('Store action child');
    expect(store.summaryOf(childId)?.path).toBe('Store action parent/Store action child');
    expect(store.getState().open?.read?.item.children.map((child) => child.id)).toContain(childId);
  });

  it('renames and rates from the open read, refreshing the open read and tree', async () => {
    const id = await createTopic('Store action edit before');
    const store = createTopicStore(client);
    await store.load();
    await store.openTopic(id);

    const renamed = await store.rename('Store action edit after');
    expect(renamed.applied).toBe(true);
    expect(store.summaryOf(id)?.name).toBe('Store action edit after');
    expect(store.getState().open?.read?.item.name).toBe('Store action edit after');

    const rated = await store.rate('advanced');
    expect(rated.applied).toBe(true);
    expect(store.summaryOf(id)?.proficiency).toBe('advanced');
    expect(store.getState().open?.read?.item.proficiency).toBe('advanced');

    const cleared = await store.rate(null);
    expect(cleared.applied).toBe(true);
    expect(store.getState().open?.read?.item.proficiency).toBeNull();
  });

  it('moves any topic, expands the new parent, and refreshes an open topic read', async () => {
    const parentId = await createTopic('Store move parent');
    const movingId = await createTopic('Store move child');
    const openId = await createTopic('Store move open');
    const store = createTopicStore(client);
    await store.load();
    await store.openTopic(openId);

    const moved = await store.move(movingId, parentId);
    expect(moved.applied).toBe(true);
    expect(store.summaryOf(movingId)?.path).toBe('Store move parent/Store move child');
    expect(store.getState().expanded.has(parentId)).toBe(true);
    expect(store.getState().open?.id).toBe(openId);

    const promoted = await store.move(movingId, null);
    expect(promoted.applied).toBe(true);
    expect(store.summaryOf(movingId)?.path).toBe('Store move child');
  });

  it('deletes the open branch and closes the open editor', async () => {
    const rootId = await createTopic('Store delete root');
    const childId = await createTopic('Store delete child', rootId);
    const grandchildId = await createTopic('Store delete grandchild', childId);
    const store = createTopicStore(client);
    await store.load();
    await store.openTopic(rootId);

    const branch = store.branchOf(rootId);
    expect(branch?.topics.map((topic) => topic.id).sort()).toEqual(
      [rootId, childId, grandchildId].sort(),
    );

    const result = await store.deleteBranch();

    expect(result.applied).toBe(true);
    expect(store.getState().open).toBeUndefined();
    expect(store.summaryOf(rootId)).toBeUndefined();
    expect(store.summaryOf(childId)).toBeUndefined();
    expect(store.summaryOf(grandchildId)).toBeUndefined();
    expect(store.branchOf(rootId)).toBeUndefined();
  });

  it('refreshes the outline and open read once after an applied action', async () => {
    const id = await createTopic('Store invalidation');
    let outlineReads = 0;
    let detailReads = 0;
    let writes = 0;
    const counted: KnowledgeClient = {
      ...client,
      getTopicOutline: () => {
        outlineReads += 1;
        return client.getTopicOutline();
      },
      getTopic: (topicId) => {
        detailReads += 1;
        return client.getTopic(topicId);
      },
      applyChanges: (request) => {
        writes += 1;
        return client.applyChanges(request);
      },
    };
    const store = createTopicStore(counted);
    await store.load();
    await store.openTopic(id);
    outlineReads = 0;
    detailReads = 0;

    const result = await store.rename('Store invalidation after');

    expect(result.applied).toBe(true);
    expect(writes).toBe(1);
    expect(outlineReads).toBe(1);
    expect(detailReads).toBe(1);
  });

  it('leaves state untouched and returns the server message for a refused write', async () => {
    const existing = await createTopic('Store refusal existing');
    await createTopic('Store refusal target');
    const id = await createTopic('Store refusal source');
    const store = createTopicStore(client);
    await store.load();
    await store.openTopic(id);
    store.toggleExpanded(existing);
    const before = store.getState();

    const refused = await store.rename('Store refusal existing');

    expect(refused).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'CONFLICT',
          message: 'A topic named "Store refusal existing" already exists at this level.',
        },
      ],
    });
    expect(store.getState()).toBe(before);
    expect(store.summaryOf(id)?.name).toBe('Store refusal source');
    expect(store.getState().open?.read?.item.name).toBe('Store refusal source');
    expect(store.getState().expanded).toBe(before.expanded);
  });
});

describe('topic store queries', () => {
  it('classifies same-name topics from the loaded tree', async () => {
    const java = await createTopic('Store hint Java');
    const interfaces = await createTopic('Store hint Interfaces', java);
    const python = await createTopic('Store hint Python');
    const other = await createTopic('Store hint Interfaces', python);
    const store = createTopicStore(client);
    await store.load();

    expect(store.sameNameTopics('Store hint Interfaces', 'Store hint Java', 'nobody')).toEqual({
      sameParent: expect.objectContaining({ id: interfaces }),
      elsewhere: [expect.objectContaining({ id: other })],
    });
    expect(store.sameNameTopics('Store hint Interfaces', 'Store hint Java', interfaces)).toEqual({
      sameParent: undefined,
      elsewhere: [
        expect.objectContaining({ id: other, path: 'Store hint Python/Store hint Interfaces' }),
      ],
    });
    expect(store.sameNameTopics('   ', '', interfaces)).toEqual({ elsewhere: [] });
  });

  it('derives a branch with its descendants from one tree', async () => {
    const rootId = await createTopic('Store branch root');
    const childId = await createTopic('Store branch child', rootId);
    const grandchildId = await createTopic('Store branch grandchild', childId);
    const keptId = await createTopic('Store branch kept');
    const store = createTopicStore(client);
    await store.load();

    const branch = store.branchOf(rootId);

    expect(branch?.topics.map((topic) => topic.id).sort()).toEqual(
      [rootId, childId, grandchildId].sort(),
    );
    expect(branch?.commitments).toEqual([]);
    expect(store.branchOf(keptId)?.topics.map((topic) => topic.id)).toEqual([keptId]);
    expect(store.branchOf('missing')).toBeUndefined();
  });
});

describe('knowledge view seam', () => {
  it('keeps views free of the client and the outline read', async () => {
    const { readFile } = await import('node:fs/promises');
    const views = [
      'KnowledgeScreen.tsx',
      'KnowledgeGraph.tsx',
      'TopicEditor.tsx',
      'MoveControl.tsx',
      'DeleteControl.tsx',
      'useTopics.ts',
    ];
    for (const view of views) {
      const source = await readFile(
        new URL(`../src/ui/knowledge/${view}`, import.meta.url),
        'utf8',
      );
      expect(source, view).not.toContain('getTopicOutline');
      expect(source, view).not.toContain('KnowledgeClient');
      expect(source, view).not.toContain('getTopic(');
    }
  });
});

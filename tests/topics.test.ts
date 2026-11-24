import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { ListTopicsRequest } from '../src/operations/topics.js';
import type { Operations } from '../src/operations/types.js';
import { openTestDataset, type TestDataset } from './harness.js';
import { ids, listTopics, readTopic, readTopicOutline } from './helpers.js';

function createTopic(
  operations: Operations,
  data: Record<string, unknown>,
  options: { ref?: string; readTokens?: string[] } = {},
) {
  return operations.applyChanges({
    read_tokens: options.readTokens ?? [],
    changes: [{ op: 'create_topic', data, ...(options.ref ? { ref: options.ref } : {}) }],
  });
}

function updateTopic(
  operations: Operations,
  id: string,
  data: Record<string, unknown>,
  readTokens: string[] = [],
) {
  return operations.applyChanges({
    read_tokens: readTokens,
    changes: [{ op: 'update_topic', id, data }],
  });
}

function deleteTopic(operations: Operations, id: string, readTokens: string[] = []) {
  return operations.applyChanges({
    read_tokens: readTokens,
    changes: [{ op: 'delete_topic', id }],
  });
}

function paths(items: Array<{ path: string }>) {
  return items.map((item) => item.path);
}

function createCommitment(
  operations: Operations,
  data: Record<string, unknown>,
  readTokens: string[] = [],
) {
  return operations.applyChanges({
    read_tokens: readTokens,
    changes: [{ op: 'create_commitment', data }],
  });
}

describe('topics', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('creates a root topic with unreported proficiency and no prior reads', () => {
    dataset = openTestDataset();

    expect(createTopic(dataset.operations, { name: 'Programming' })).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'topic_1' }],
    });
    expect(readTopic(dataset.operations, 'topic_1')).toEqual({
      item: {
        id: 'topic_1',
        name: 'Programming',
        proficiency: null,
        parent: null,
        children: [],
        commitments: [],
      },
      read_token: expect.any(String),
    });
    expect(listTopics(dataset.operations).items).toEqual([
      {
        id: 'topic_1',
        name: 'Programming',
        path: 'Programming',
        proficiency: null,
        has_children: false,
      },
    ]);
  });

  it('marks listed topics that have children so the outline can tell branches from leaves', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    const programming = readTopic(dataset.operations, 'topic_1');
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      { readTokens: [programming.read_token] },
    );

    expect(listTopics(dataset.operations).items).toEqual([
      {
        id: 'topic_1',
        name: 'Programming',
        path: 'Programming',
        proficiency: null,
        has_children: true,
      },
    ]);
    expect(listTopics(dataset.operations, { parent_id: 'topic_1' }).items).toEqual([
      {
        id: 'topic_2',
        name: 'Python',
        path: 'Programming/Python',
        proficiency: null,
        has_children: false,
      },
    ]);
  });

  it('echoes a request-local ref in the creation result', () => {
    dataset = openTestDataset();

    expect(createTopic(dataset.operations, { name: 'Programming' }, { ref: 'new_topic' })).toEqual({
      applied: true,
      results: [{ change_index: 0, ref: 'new_topic', id: 'topic_1' }],
    });
  });

  it('stores casing as typed but rejects a sibling name differing only in case', () => {
    dataset = openTestDataset();

    expect(createTopic(dataset.operations, { name: 'Programming' })).toMatchObject({
      applied: true,
    });
    expect(createTopic(dataset.operations, { name: 'programming' })).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'CONFLICT' }],
    });
    expect(createTopic(dataset.operations, { name: 'PROGRAMMING' })).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'CONFLICT' }],
    });
    expect(readTopic(dataset.operations, 'topic_1').item.name).toBe('Programming');
    expect(listTopics(dataset.operations).items).toHaveLength(1);
  });

  it('keeps name uniqueness within the sibling group, not the whole tree', () => {
    dataset = openTestDataset();

    expect(createTopic(dataset.operations, { name: 'Programming' })).toMatchObject({
      applied: true,
    });
    const programming = readTopic(dataset.operations, 'topic_1');
    expect(
      createTopic(
        dataset.operations,
        { name: 'Python', parent_id: 'topic_1' },
        { readTokens: [programming.read_token] },
      ),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'topic_2' }],
    });

    const refreshed = readTopic(dataset.operations, 'topic_1');
    expect(
      createTopic(
        dataset.operations,
        { name: 'python', parent_id: 'topic_1' },
        { readTokens: [refreshed.read_token] },
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'CONFLICT' }],
    });

    expect(createTopic(dataset.operations, { name: 'Scripting' })).toMatchObject({
      applied: true,
    });
    const scripting = readTopic(dataset.operations, 'topic_3');
    expect(
      createTopic(
        dataset.operations,
        { name: 'Python', parent_id: 'topic_3' },
        { readTokens: [scripting.read_token] },
      ),
    ).toMatchObject({ applied: true });

    expect(listTopics(dataset.operations, { query: 'python' }).items).toEqual([
      {
        id: 'topic_2',
        name: 'Python',
        path: 'Programming/Python',
        proficiency: null,
        has_children: false,
      },
      {
        id: 'topic_4',
        name: 'Python',
        path: 'Scripting/Python',
        proficiency: null,
        has_children: false,
      },
    ]);
  });

  it('trims names and rejects blank, long, multiline, or unknown fields', () => {
    dataset = openTestDataset();

    expect(createTopic(dataset.operations, { name: '  Python  ' })).toMatchObject({
      applied: true,
    });
    expect(readTopic(dataset.operations, 'topic_1').item.name).toBe('Python');

    const cases: Array<Record<string, unknown>> = [
      {},
      { name: '' },
      { name: '   ' },
      { name: 'x'.repeat(101) },
      { name: 'Two\nlines' },
      { name: 'Two\rlines' },
      { name: 'Databases', parent_id: 2 },
      { name: 'Databases', parent_id: 'goal_1' },
      { name: 'Databases', proficiency: 'master' },
      { name: 'Databases', parentId: 'topic_2' },
    ];
    for (const data of cases) {
      expect(createTopic(dataset.operations, data)).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(listTopics(dataset.operations).items).toHaveLength(1);
  });

  it('accepts the five proficiency values and keeps unreported distinct from none', () => {
    dataset = openTestDataset();

    expect(createTopic(dataset.operations, { name: 'Unreported' })).toMatchObject({
      applied: true,
    });
    expect(createTopic(dataset.operations, { name: 'None', proficiency: 'none' })).toMatchObject({
      applied: true,
    });
    expect(
      createTopic(dataset.operations, { name: 'Beginner', proficiency: 'beginner' }),
    ).toMatchObject({ applied: true });
    expect(
      createTopic(dataset.operations, { name: 'Intermediate', proficiency: 'intermediate' }),
    ).toMatchObject({ applied: true });
    expect(
      createTopic(dataset.operations, { name: 'Advanced', proficiency: 'advanced' }),
    ).toMatchObject({ applied: true });
    expect(
      createTopic(dataset.operations, { name: 'Expert', proficiency: 'expert' }),
    ).toMatchObject({ applied: true });

    expect(readTopic(dataset.operations, 'topic_1').item.proficiency).toBeNull();
    expect(readTopic(dataset.operations, 'topic_2').item.proficiency).toBe('none');
    expect(listTopics(dataset.operations).items.map((item) => item.proficiency)).toEqual([
      null,
      'none',
      'beginner',
      'intermediate',
      'advanced',
      'expert',
    ]);

    const none = readTopic(dataset.operations, 'topic_2');
    expect(
      updateTopic(dataset.operations, 'topic_2', { proficiency: null }, [none.read_token]),
    ).toMatchObject({ applied: true });
    expect(readTopic(dataset.operations, 'topic_2').item.proficiency).toBeNull();

    const cleared = readTopic(dataset.operations, 'topic_2');
    expect(
      updateTopic(dataset.operations, 'topic_2', { proficiency: 'none' }, [cleared.read_token]),
    ).toMatchObject({ applied: true });
    expect(readTopic(dataset.operations, 'topic_2').item.proficiency).toBe('none');
  });

  it('requires a read of the parent and bumps it when a subtopic is created', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    const parent = readTopic(dataset.operations, 'topic_1');

    expect(createTopic(dataset.operations, { name: 'Python', parent_id: 'topic_1' })).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the parent topic before adding a subtopic.',
        },
      ],
    });

    expect(
      createTopic(
        dataset.operations,
        { name: 'Python', parent_id: 'topic_1' },
        { readTokens: [parent.read_token] },
      ),
    ).toMatchObject({ applied: true });

    expect(readTopic(dataset.operations, 'topic_1').item.children).toEqual([
      { id: 'topic_2', name: 'Python' },
    ]);
    expect(
      updateTopic(dataset.operations, 'topic_1', { name: 'Renamed' }, [parent.read_token]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'STALE_READ' }],
    });
  });

  it('returns parent and immediate-child references, covering them with the token', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    const parent = readTopic(dataset.operations, 'topic_1');
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [parent.read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'Databases', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    const programming = readTopic(dataset.operations, 'topic_1');

    expect(programming.item.parent).toBeNull();
    expect(programming.item.children).toEqual([
      { id: 'topic_2', name: 'Python' },
      { id: 'topic_3', name: 'Databases' },
    ]);
    expect(readTopic(dataset.operations, 'topic_2').item.parent).toEqual({
      id: 'topic_1',
      name: 'Programming',
    });

    // A child reference returned by the parent's detail counts as a read of that child.
    expect(
      updateTopic(dataset.operations, 'topic_2', { name: 'Python 3' }, [programming.read_token]),
    ).toMatchObject({ applied: true });
    expect(readTopic(dataset.operations, 'topic_2').item.name).toBe('Python 3');
  });

  it('lists roots by default, children by parent, a flat subtree, and name matches with paths', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'Decorators', parent_id: 'topic_2' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_2').read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'Databases', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    createTopic(dataset.operations, { name: 'Scripting' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_5' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_5').read_token],
      },
    );

    expect(paths(listTopics(dataset.operations).items)).toEqual(['Programming', 'Scripting']);
    expect(ids(listTopics(dataset.operations, { parent_id: 'topic_1' }).items)).toEqual([
      'topic_2',
      'topic_4',
    ]);
    expect(paths(listTopics(dataset.operations, { parent_id: 'topic_1' }).items)).toEqual([
      'Programming/Python',
      'Programming/Databases',
    ]);
    expect(ids(listTopics(dataset.operations, { subtree_id: 'topic_1' }).items)).toEqual([
      'topic_1',
      'topic_2',
      'topic_3',
      'topic_4',
    ]);
    expect(paths(listTopics(dataset.operations, { subtree_id: 'topic_1' }).items)).toEqual([
      'Programming',
      'Programming/Python',
      'Programming/Python/Decorators',
      'Programming/Databases',
    ]);
    expect(paths(listTopics(dataset.operations, { query: 'PYTHON' }).items)).toEqual([
      'Programming/Python',
      'Scripting/Python',
    ]);
    expect(ids(listTopics(dataset.operations, { query: 'data' }).items)).toEqual(['topic_4']);
    expect(
      ids(listTopics(dataset.operations, { parent_id: 'topic_1', query: 'data' }).items),
    ).toEqual(['topic_4']);
  });

  it('pages topics in ID order and refuses another question\u2019s cursor', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'Decorators', parent_id: 'topic_2' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_2').read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'Databases', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );

    const first = listTopics(dataset.operations, { subtree_id: 'topic_1', limit: 2 });
    expect(ids(first.items)).toEqual(['topic_1', 'topic_2']);
    expect(first.next_cursor).toEqual(expect.any(String));
    expect(first.read_token).toEqual(expect.any(String));

    const second = listTopics(dataset.operations, {
      subtree_id: 'topic_1',
      limit: 2,
      cursor: first.next_cursor!,
    });
    expect(ids(second.items)).toEqual(['topic_3', 'topic_4']);
    expect(second.next_cursor).toBeNull();

    expect(
      dataset.operations.listTopics({ parent_id: 'topic_1', cursor: first.next_cursor! }),
    ).toMatchObject({ error: { code: 'INVALID_CURSOR' } });
    expect(dataset.operations.listTopics({ cursor: first.next_cursor! })).toMatchObject({
      error: { code: 'INVALID_CURSOR' },
    });
    expect(dataset.operations.listTopics({ cursor: 'junk' })).toMatchObject({
      error: { code: 'INVALID_CURSOR' },
    });
  });

  it('validates list scopes and missing scope topics', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });

    expect(
      dataset.operations.listTopics({ parent_id: 'topic_1', subtree_id: 'topic_1' }),
    ).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    expect(dataset.operations.listTopics({ parent_id: 'goal_1' })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listTopics({ limit: 0 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(
      dataset.operations.listTopics({ query: 'x', unknown: true } as ListTopicsRequest),
    ).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listTopics({ subtree_id: 'topic_99' })).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });
    expect(dataset.operations.listTopics({ parent_id: 'topic_99' })).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });
  });

  it('covers exactly the topics shown on a page', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(dataset.operations, { name: 'Scripting' });

    const page = listTopics(dataset.operations, { limit: 1 });
    expect(ids(page.items)).toEqual(['topic_1']);

    expect(
      updateTopic(dataset.operations, 'topic_2', { name: 'Renamed' }, [page.read_token]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'READ_REQUIRED' }],
    });
    expect(
      updateTopic(dataset.operations, 'topic_1', { name: 'Renamed' }, [page.read_token]),
    ).toMatchObject({ applied: true });
  });

  it('moves a topic to a new parent and bumps the topic and both parents', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(dataset.operations, { name: 'Scripting' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );

    const child = readTopic(dataset.operations, 'topic_3');
    const oldParent = readTopic(dataset.operations, 'topic_1');
    const newParent = readTopic(dataset.operations, 'topic_2');

    expect(
      updateTopic(dataset.operations, 'topic_3', { parent_id: 'topic_2' }, [child.read_token]),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the new parent topic before moving a topic under it.',
        },
      ],
    });

    expect(
      updateTopic(dataset.operations, 'topic_3', { parent_id: 'topic_2' }, [
        child.read_token,
        newParent.read_token,
      ]),
    ).toMatchObject({ applied: true });

    expect(readTopic(dataset.operations, 'topic_3').item.parent).toEqual({
      id: 'topic_2',
      name: 'Scripting',
    });
    for (const [id, token] of [
      ['topic_3', child.read_token],
      ['topic_1', oldParent.read_token],
      ['topic_2', newParent.read_token],
    ] as const) {
      expect(updateTopic(dataset.operations, id, { name: `Moved ${id}` }, [token])).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'STALE_READ' }],
      });
    }
  });

  it('clears the parent to move a topic back to the roots', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    const child = readTopic(dataset.operations, 'topic_2');

    expect(
      updateTopic(dataset.operations, 'topic_2', { parent_id: null }, [child.read_token]),
    ).toMatchObject({ applied: true });
    expect(readTopic(dataset.operations, 'topic_2').item.parent).toBeNull();
    expect(paths(listTopics(dataset.operations).items)).toEqual(['Programming', 'Python']);
  });

  it('refuses moving a topic under itself or its own descendant with CONFLICT', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'Decorators', parent_id: 'topic_2' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_2').read_token],
      },
    );

    const programming = readTopic(dataset.operations, 'topic_1');
    const decorators = readTopic(dataset.operations, 'topic_3');

    expect(
      updateTopic(dataset.operations, 'topic_1', { parent_id: 'topic_1' }, [
        programming.read_token,
      ]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'CONFLICT' }],
    });
    expect(
      updateTopic(dataset.operations, 'topic_1', { parent_id: 'topic_3' }, [
        programming.read_token,
        decorators.read_token,
      ]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'CONFLICT' }],
    });
    expect(paths(listTopics(dataset.operations).items)).toEqual(['Programming']);
  });

  it('refuses a move that would duplicate a sibling name', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(dataset.operations, { name: 'Scripting' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'python', parent_id: 'topic_2' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_2').read_token],
      },
    );

    const child = readTopic(dataset.operations, 'topic_4');
    const target = readTopic(dataset.operations, 'topic_1');
    expect(
      updateTopic(dataset.operations, 'topic_4', { parent_id: 'topic_1' }, [
        child.read_token,
        target.read_token,
      ]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'CONFLICT' }],
    });
    expect(readTopic(dataset.operations, 'topic_4').item.parent).toEqual({
      id: 'topic_2',
      name: 'Scripting',
    });
  });

  it('refuses a batch of moves that would make a cycle', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'A' });
    createTopic(dataset.operations, { name: 'B' });
    const a = readTopic(dataset.operations, 'topic_1');
    const b = readTopic(dataset.operations, 'topic_2');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [a.read_token, b.read_token],
        changes: [
          { op: 'update_topic', id: 'topic_1', data: { parent_id: 'topic_2' } },
          { op: 'update_topic', id: 'topic_2', data: { parent_id: 'topic_1' } },
        ],
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 1, code: 'CONFLICT' }],
    });
    expect(paths(listTopics(dataset.operations).items)).toEqual(['A', 'B']);
  });

  it('deletes a whole branch physically and never reuses its IDs', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'Decorators', parent_id: 'topic_2' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_2').read_token],
      },
    );
    createTopic(
      dataset.operations,
      { name: 'Databases', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );

    const root = readTopic(dataset.operations, 'topic_1');
    expect(deleteTopic(dataset.operations, 'topic_1', [root.read_token])).toMatchObject({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read every topic in this branch before deleting it.',
        },
      ],
    });

    const grandchild = readTopic(dataset.operations, 'topic_3');
    expect(
      deleteTopic(dataset.operations, 'topic_1', [root.read_token, grandchild.read_token]),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'topic_1' }],
    });

    expect(listTopics(dataset.operations).items).toEqual([]);
    for (const id of ['topic_1', 'topic_2', 'topic_3', 'topic_4']) {
      expect(dataset.operations.getTopic(id)).toEqual({
        error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
      });
    }
    expect(createTopic(dataset.operations, { name: 'Fresh' })).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'topic_5' }],
    });
  });

  it('deletes after reading every page of the branch', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    for (const name of ['Python', 'Databases', 'Tooling']) {
      createTopic(
        dataset.operations,
        { name, parent_id: 'topic_1' },
        {
          readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
        },
      );
    }

    const first = listTopics(dataset.operations, { subtree_id: 'topic_1', limit: 2 });
    const second = listTopics(dataset.operations, {
      subtree_id: 'topic_1',
      limit: 2,
      cursor: first.next_cursor!,
    });
    expect(ids(first.items)).toEqual(['topic_1', 'topic_2']);
    expect(ids(second.items)).toEqual(['topic_3', 'topic_4']);

    expect(
      deleteTopic(dataset.operations, 'topic_1', [first.read_token, second.read_token]),
    ).toMatchObject({ applied: true });
    expect(listTopics(dataset.operations).items).toEqual([]);
  });

  it('bumps the parent when a subtopic is deleted', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    const parent = readTopic(dataset.operations, 'topic_1');

    expect(deleteTopic(dataset.operations, 'topic_2', [parent.read_token])).toMatchObject({
      applied: true,
    });
    expect(
      updateTopic(dataset.operations, 'topic_1', { name: 'Renamed' }, [parent.read_token]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'STALE_READ' }],
    });
  });

  it('bounces a stale branch read with STALE_READ', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    const root = readTopic(dataset.operations, 'topic_1');

    expect(
      updateTopic(dataset.operations, 'topic_2', { name: 'Python 3' }, [root.read_token]),
    ).toMatchObject({ applied: true });

    expect(deleteTopic(dataset.operations, 'topic_1', [root.read_token])).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'STALE_READ' }],
    });
    expect(listTopics(dataset.operations, { subtree_id: 'topic_1' }).items).toHaveLength(2);
  });

  it('deletes a branch that a move in the same batch grew', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      {
        readTokens: [readTopic(dataset.operations, 'topic_1').read_token],
      },
    );
    createTopic(dataset.operations, { name: 'Scripting' });

    const root = readTopic(dataset.operations, 'topic_1');
    const child = readTopic(dataset.operations, 'topic_2');
    const moved = readTopic(dataset.operations, 'topic_3');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [root.read_token, child.read_token, moved.read_token],
        changes: [
          { op: 'update_topic', id: 'topic_3', data: { parent_id: 'topic_1' } },
          { op: 'delete_topic', id: 'topic_1' },
        ],
      }),
    ).toMatchObject({ applied: true });
    expect(listTopics(dataset.operations).items).toEqual([]);
  });

  it('returns NOT_FOUND for missing topics and parents', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    const parent = readTopic(dataset.operations, 'topic_1');

    expect(dataset.operations.getTopic('topic_99')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
    });
    expect(dataset.operations.getTopic('goal_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
    });
    // @ts-expect-error a number is not a topic ID
    expect(dataset.operations.getTopic(1)).toEqual({
      error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
    });
    expect(createTopic(dataset.operations, { name: 'Python', parent_id: 'topic_99' })).toEqual({
      applied: false,
      errors: [
        { change_index: 0, code: 'NOT_FOUND', message: 'This parent topic no longer exists.' },
      ],
    });
    expect(
      updateTopic(dataset.operations, 'topic_1', { parent_id: 'topic_99' }, [parent.read_token]),
    ).toEqual({
      applied: false,
      errors: [
        { change_index: 0, code: 'NOT_FOUND', message: 'This parent topic no longer exists.' },
      ],
    });
    expect(
      updateTopic(dataset.operations, 'topic_99', { name: 'Missing' }, [parent.read_token]),
    ).toEqual({
      applied: false,
      errors: [{ change_index: 0, code: 'NOT_FOUND', message: 'This topic no longer exists.' }],
    });
    expect(deleteTopic(dataset.operations, 'topic_99', [parent.read_token])).toEqual({
      applied: false,
      errors: [{ change_index: 0, code: 'NOT_FOUND', message: 'This topic no longer exists.' }],
    });
  });

  it('requires the topic\u2019s own read evidence to update it', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(dataset.operations, { name: 'Scripting' });
    const programming = readTopic(dataset.operations, 'topic_1');

    expect(updateTopic(dataset.operations, 'topic_1', { name: 'Renamed' })).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the topic before changing it.',
        },
      ],
    });
    expect(
      updateTopic(dataset.operations, 'topic_2', { name: 'Renamed' }, [programming.read_token]),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the topic before changing it.',
        },
      ],
    });
  });

  it('rejects unsupported update fields with VALIDATION_ERROR and saves nothing', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    const topic = readTopic(dataset.operations, 'topic_1');

    for (const data of [
      { name: null },
      { name: '' },
      { name: 'x'.repeat(101) },
      { name: 'Two\nlines' },
      { proficiency: 'master' },
      { parent_id: 1 },
      { parent_id: 'goal_1' },
      { revision: 2 },
      { unknown: true },
    ]) {
      expect(updateTopic(dataset.operations, 'topic_1', data, [topic.read_token])).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(readTopic(dataset.operations, 'topic_1').item).toEqual({
      id: 'topic_1',
      name: 'Programming',
      proficiency: null,
      parent: null,
      children: [],
      commitments: [],
    });
  });

  it('saves nothing when a later creation reuses a sibling name in the same batch', () => {
    dataset = openTestDataset();

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_topic', data: { name: 'Programming' } },
          { op: 'create_topic', data: { name: 'programming' } },
        ],
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 1, code: 'CONFLICT' }],
    });
    expect(listTopics(dataset.operations).items).toEqual([]);
  });

  it('rejects duplicate request-local refs across topic creations', () => {
    dataset = openTestDataset();

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_topic', ref: 'same', data: { name: 'A' } },
          { op: 'create_topic', ref: 'same', data: { name: 'B' } },
        ],
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 1, code: 'VALIDATION_ERROR' }],
    });
    expect(listTopics(dataset.operations).items).toEqual([]);
  });

  it('returns an empty outline for an empty dataset', () => {
    dataset = openTestDataset();

    expect(readTopicOutline(dataset.operations)).toEqual({
      item: { topics: [] },
      read_token: expect.any(String),
    });
  });

  it('returns the whole tree flat in topic-id order with parents, ratings, and revisions', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming', proficiency: 'advanced' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1', proficiency: 'intermediate' },
      { readTokens: [readTopic(dataset.operations, 'topic_1').read_token] },
    );
    createTopic(
      dataset.operations,
      { name: 'Decorators', parent_id: 'topic_2' },
      { readTokens: [readTopic(dataset.operations, 'topic_2').read_token] },
    );
    createTopic(
      dataset.operations,
      { name: 'Databases', parent_id: 'topic_1' },
      { readTokens: [readTopic(dataset.operations, 'topic_1').read_token] },
    );
    createTopic(dataset.operations, { name: 'Scripting', proficiency: 'none' });

    expect(readTopicOutline(dataset.operations)).toEqual({
      item: {
        topics: [
          {
            id: 'topic_1',
            name: 'Programming',
            parent: null,
            proficiency: 'advanced',
            revision: 3,
            commitments: [],
          },
          {
            id: 'topic_2',
            name: 'Python',
            parent: { id: 'topic_1', name: 'Programming' },
            proficiency: 'intermediate',
            revision: 2,
            commitments: [],
          },
          {
            id: 'topic_3',
            name: 'Decorators',
            parent: { id: 'topic_2', name: 'Python' },
            proficiency: null,
            revision: 1,
            commitments: [],
          },
          {
            id: 'topic_4',
            name: 'Databases',
            parent: { id: 'topic_1', name: 'Programming' },
            proficiency: null,
            revision: 1,
            commitments: [],
          },
          {
            id: 'topic_5',
            name: 'Scripting',
            parent: null,
            proficiency: 'none',
            revision: 1,
            commitments: [],
          },
        ],
      },
      read_token: expect.any(String),
    });
  });

  it('links topics by parent id even when a name contains a slash', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'CI/CD' });
    createTopic(
      dataset.operations,
      { name: 'GitHub Actions', parent_id: 'topic_1' },
      { readTokens: [readTopic(dataset.operations, 'topic_1').read_token] },
    );
    createTopic(
      dataset.operations,
      { name: 'workflows/lint', parent_id: 'topic_2' },
      { readTokens: [readTopic(dataset.operations, 'topic_2').read_token] },
    );

    const outline = readTopicOutline(dataset.operations);
    expect(outline.item.topics.map((topic) => [topic.name, topic.parent])).toEqual([
      ['CI/CD', null],
      ['GitHub Actions', { id: 'topic_1', name: 'CI/CD' }],
      ['workflows/lint', { id: 'topic_2', name: 'GitHub Actions' }],
    ]);
  });

  it('covers every shown topic and linked commitment with the outline token', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Go' });
    createTopic(
      dataset.operations,
      { name: 'Syntax', parent_id: 'topic_1' },
      { readTokens: [readTopic(dataset.operations, 'topic_1').read_token] },
    );
    createTopic(
      dataset.operations,
      { name: 'Generics', parent_id: 'topic_1' },
      { readTokens: [readTopic(dataset.operations, 'topic_1').read_token] },
    );

    const beforeLinks = readTopicOutline(dataset.operations);
    expect(
      createCommitment(
        dataset.operations,
        { title: 'Learn Go', type: 'course', topic_ids: ['topic_1', 'topic_2'] },
        [beforeLinks.read_token],
      ),
    ).toMatchObject({ applied: true });

    const outline = readTopicOutline(dataset.operations);
    expect(outline.item.topics[0]?.commitments).toEqual([
      { id: 'commitment_1', title: 'Learn Go' },
    ]);
    expect(outline.item.topics[1]?.commitments).toEqual([
      { id: 'commitment_1', title: 'Learn Go' },
    ]);

    expect(
      dataset.operations.applyChanges({
        read_tokens: [outline.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { title: 'Learn Go 2' } }],
      }),
    ).toMatchObject({ applied: true });

    createTopic(dataset.operations, { name: 'Rust' });
    expect(
      updateTopic(dataset.operations, 'topic_4', { name: 'Rust 2' }, [outline.read_token]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'READ_REQUIRED' }],
    });

    expect(deleteTopic(dataset.operations, 'topic_1', [outline.read_token])).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'topic_1' }],
    });
    expect(readTopicOutline(dataset.operations).item.topics.map((topic) => topic.name)).toEqual([
      'Rust',
    ]);
  });

  it('refuses an outline token captured before a later write with STALE_READ', () => {
    dataset = openTestDataset();
    createTopic(dataset.operations, { name: 'Programming' });
    createTopic(
      dataset.operations,
      { name: 'Python', parent_id: 'topic_1' },
      { readTokens: [readTopic(dataset.operations, 'topic_1').read_token] },
    );
    const outline = readTopicOutline(dataset.operations);

    expect(
      createTopic(
        dataset.operations,
        { name: 'Databases', parent_id: 'topic_1' },
        { readTokens: [readTopic(dataset.operations, 'topic_1').read_token] },
      ),
    ).toMatchObject({ applied: true });

    expect(
      updateTopic(dataset.operations, 'topic_1', { name: 'Renamed' }, [outline.read_token]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'STALE_READ' }],
    });
  });
});

import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { ListGoalsRequest } from '../src/operations/goals.js';
import type { Operations } from '../src/operations/types.js';
import { openTestDataset, type TestDataset } from './harness.js';
import { ids, listGoals, readGoal } from './helpers.js';

const sampleGoal = {
  title: 'Ship the backend',
  specific: 'Build and deploy the persistence layer.',
  measurable: 'The API serves reads from the dataset file.',
  achievable: 'One focused month of evenings.',
  relevant: 'It unblocks every screen in Blueprint.',
  target_timeframe: 'By the end of February.',
};

function createGoal(
  operations: Operations,
  data: Record<string, unknown> = sampleGoal,
  extra: Record<string, unknown> = {},
) {
  return operations.applyChanges({
    read_tokens: [],
    changes: [{ op: 'create_goal', data, ...extra }],
  });
}

describe('goals', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('creates a goal without prior reads and returns its permanent ID', () => {
    dataset = openTestDataset();

    expect(createGoal(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'goal_1' }],
    });
    expect(readGoal(dataset.operations, 'goal_1')).toEqual({
      item: { id: 'goal_1', ...sampleGoal, commitments: [] },
      read_token: expect.any(String),
    });
  });

  it('returns each linked commitment with the fields a goal sheet shows', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    const goalRead = readGoal(dataset.operations, 'goal_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [goalRead.read_token],
        changes: [
          {
            op: 'create_commitment',
            data: {
              title: 'Data Structures',
              type: 'university_course',
              course_code: 'CS 2124',
              state: 'active',
              goal_ids: ['goal_1'],
            },
          },
        ],
      }),
    ).toMatchObject({ applied: true });

    expect(readGoal(dataset.operations, 'goal_1').item.commitments).toEqual([
      {
        id: 'commitment_1',
        title: 'Data Structures',
        type: 'university_course',
        course_code: 'CS 2124',
        state: 'active',
      },
    ]);
  });

  it('accepts duplicate titles and allocates a new ID for each goal', () => {
    dataset = openTestDataset();

    expect(createGoal(dataset.operations)).toMatchObject({ applied: true });
    expect(createGoal(dataset.operations)).toMatchObject({ applied: true });

    const page = listGoals(dataset.operations);
    expect(page.items).toEqual([
      { id: 'goal_1', title: 'Ship the backend' },
      { id: 'goal_2', title: 'Ship the backend' },
    ]);
  });

  it('echoes a request-local ref in the creation result', () => {
    dataset = openTestDataset();

    expect(createGoal(dataset.operations, sampleGoal, { ref: 'new_goal' })).toEqual({
      applied: true,
      results: [{ change_index: 0, ref: 'new_goal', id: 'goal_1' }],
    });
  });

  it('rejects duplicate request-local refs', () => {
    dataset = openTestDataset();

    const result = dataset.operations.applyChanges({
      read_tokens: [],
      changes: [
        { op: 'create_goal', ref: 'same', data: sampleGoal },
        { op: 'create_goal', ref: 'same', data: sampleGoal },
      ],
    });

    expect(result).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'VALIDATION_ERROR',
          message: 'ref "same" is used more than once in this request.',
        },
      ],
    });
    expect(listGoals(dataset.operations).items).toEqual([]);
  });

  it('rejects missing and invalid required fields with VALIDATION_ERROR', () => {
    dataset = openTestDataset();
    const without = (field: keyof typeof sampleGoal) => {
      const data: Record<string, unknown> = { ...sampleGoal };
      delete data[field];
      return data;
    };

    const cases: Array<Record<string, unknown>> = [
      {},
      without('title'),
      without('specific'),
      without('measurable'),
      without('achievable'),
      without('relevant'),
      without('target_timeframe'),
      { ...sampleGoal, title: 'x'.repeat(141) },
      { ...sampleGoal, specific: 'x'.repeat(281) },
      { ...sampleGoal, measurable: 'x'.repeat(281) },
      { ...sampleGoal, achievable: 'x'.repeat(281) },
      { ...sampleGoal, relevant: 'x'.repeat(281) },
      { ...sampleGoal, target_timeframe: 'x'.repeat(281) },
      { ...sampleGoal, title: 'Two\nlines' },
      { ...sampleGoal, specific: 'Two\nlines' },
      { ...sampleGoal, measurable: 'Two\rlines' },
      { ...sampleGoal, achievable: 'Two\nlines' },
      { ...sampleGoal, relevant: 'Two\nlines' },
      { ...sampleGoal, target_timeframe: 'Two\nlines' },
      { ...sampleGoal, revision: 3 },
    ];

    for (const data of cases) {
      const result = createGoal(dataset.operations, data);
      expect(result).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(listGoals(dataset.operations).items).toEqual([]);
  });

  it('pages goals in ID order with the shared keyset cursor', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 5; index += 1) createGoal(dataset.operations);

    const first = listGoals(dataset.operations, { limit: 2 });
    expect(ids(first.items)).toEqual(['goal_1', 'goal_2']);
    expect(first.next_cursor).toEqual(expect.any(String));
    expect(first.read_token).toEqual(expect.any(String));

    const second = listGoals(dataset.operations, {
      limit: 2,
      cursor: first.next_cursor!,
    });
    expect(ids(second.items)).toEqual(['goal_3', 'goal_4']);

    const third = listGoals(dataset.operations, {
      limit: 2,
      cursor: second.next_cursor!,
    });
    expect(ids(third.items)).toEqual(['goal_5']);
    expect(third.next_cursor).toBeNull();
  });

  it('neither duplicates nor drops goals created mid-scroll', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 4; index += 1) createGoal(dataset.operations);

    const first = listGoals(dataset.operations, { limit: 2 });
    expect(ids(first.items)).toEqual(['goal_1', 'goal_2']);

    createGoal(dataset.operations);

    const second = listGoals(dataset.operations, {
      limit: 2,
      cursor: first.next_cursor!,
    });
    expect(ids(second.items)).toEqual(['goal_3', 'goal_4']);

    const third = listGoals(dataset.operations, {
      limit: 2,
      cursor: second.next_cursor!,
    });
    expect(ids(third.items)).toEqual(['goal_5']);
    expect(third.next_cursor).toBeNull();
  });

  it('covers exactly the goals shown on the page with its read token', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 4; index += 1) createGoal(dataset.operations);

    const page = listGoals(dataset.operations, { limit: 2 });
    expect(ids(page.items)).toEqual(['goal_1', 'goal_2']);

    const uncovered = dataset.operations.applyChanges({
      read_tokens: [page.read_token],
      changes: [{ op: 'update_goal', id: 'goal_3', data: { title: 'Renamed' } }],
    });
    expect(uncovered).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the goal before changing it.',
        },
      ],
    });

    const covered = dataset.operations.applyChanges({
      read_tokens: [page.read_token],
      changes: [{ op: 'update_goal', id: 'goal_1', data: { title: 'Renamed' } }],
    });
    expect(covered).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'goal_1' }],
    });
    expect(readGoal(dataset.operations, 'goal_1').item.title).toBe('Renamed');
    expect(readGoal(dataset.operations, 'goal_3').item.title).toBe('Ship the backend');
  });

  it('finds titles case-insensitively by substring', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations, { ...sampleGoal, title: 'Backend systems' });
    createGoal(dataset.operations, { ...sampleGoal, title: 'Backendless reading' });
    createGoal(dataset.operations, { ...sampleGoal, title: 'Frontend polish' });

    expect(ids(listGoals(dataset.operations, { query: 'backend' }).items)).toEqual([
      'goal_1',
      'goal_2',
    ]);
    expect(ids(listGoals(dataset.operations, { query: 'BACKEND' }).items)).toEqual([
      'goal_1',
      'goal_2',
    ]);
    expect(ids(listGoals(dataset.operations, { query: 'endles' }).items)).toEqual(['goal_2']);
    expect(listGoals(dataset.operations, { query: 'missing' }).items).toEqual([]);
  });

  it('rejects another query\u2019s cursor with INVALID_CURSOR', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations, { ...sampleGoal, title: 'Backend systems' });
    createGoal(dataset.operations, { ...sampleGoal, title: 'Backendless reading' });
    createGoal(dataset.operations, { ...sampleGoal, title: 'Frontend polish' });

    const backend = listGoals(dataset.operations, { query: 'backend', limit: 1 });
    expect(backend.next_cursor).toEqual(expect.any(String));

    expect(
      dataset.operations.listGoals({ query: 'frontend', cursor: backend.next_cursor! }),
    ).toMatchObject({ error: { code: 'INVALID_CURSOR' } });
    expect(dataset.operations.listGoals({ cursor: backend.next_cursor! })).toMatchObject({
      error: { code: 'INVALID_CURSOR' },
    });
    expect(dataset.operations.listGoals({ cursor: 'junk' })).toMatchObject({
      error: { code: 'INVALID_CURSOR' },
    });
  });

  it('validates the list request', () => {
    dataset = openTestDataset();

    expect(dataset.operations.listGoals({ limit: 101 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listGoals({ limit: 0 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listGoals({ state: 'active' } as ListGoalsRequest)).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('returns NOT_FOUND for a missing or malformed goal ID', () => {
    dataset = openTestDataset();

    expect(dataset.operations.getGoal('goal_99')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' },
    });
    expect(dataset.operations.getGoal('commitment_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' },
    });
  });

  it('updates only the supplied fields and keeps the permanent ID', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    const read = readGoal(dataset.operations, 'goal_1');

    const result = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_goal', id: 'goal_1', data: { title: 'Renamed goal' } }],
    });

    expect(result).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'goal_1' }],
    });
    expect(readGoal(dataset.operations, 'goal_1')).toEqual({
      item: { id: 'goal_1', ...sampleGoal, title: 'Renamed goal', commitments: [] },
      read_token: expect.any(String),
    });
  });

  it('bounces a stale goal token with STALE_READ and saves nothing', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    const read = readGoal(dataset.operations, 'goal_1');

    dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_goal', id: 'goal_1', data: { title: 'First rename' } }],
    });

    const stale = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_goal', id: 'goal_1', data: { title: 'Second rename' } }],
    });

    expect(stale).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The goal changed since it was read. Read it again before retrying.',
        },
      ],
    });
    expect(readGoal(dataset.operations, 'goal_1').item.title).toBe('First rename');
  });

  it('requires the goal\u2019s own read evidence to update it', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    createGoal(dataset.operations);
    const read = readGoal(dataset.operations, 'goal_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'update_goal', id: 'goal_1', data: { title: 'Renamed' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the goal before changing it.',
        },
      ],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_goal', id: 'goal_2', data: { title: 'Renamed' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the goal before changing it.',
        },
      ],
    });
  });

  it('rejects null and unsupported goal fields with VALIDATION_ERROR', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    const read = readGoal(dataset.operations, 'goal_1');

    for (const data of [
      { title: null },
      { specific: null },
      { measurable: null },
      { achievable: null },
      { relevant: null },
      { target_timeframe: null },
      { revision: 2 },
      { title: '' },
      { title: 'x'.repeat(141) },
      { specific: 'Two\nlines' },
    ]) {
      expect(
        dataset.operations.applyChanges({
          read_tokens: [read.read_token],
          changes: [{ op: 'update_goal', id: 'goal_1', data }],
        }),
      ).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(readGoal(dataset.operations, 'goal_1').item).toEqual({
      id: 'goal_1',
      ...sampleGoal,
      commitments: [],
    });
  });

  it('returns NOT_FOUND when updating or deleting a goal that is gone', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    const read = readGoal(dataset.operations, 'goal_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'update_goal', id: 'goal_99', data: { title: 'Missing' } },
          { op: 'delete_goal', id: 'goal_98' },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [{ change_index: 0, code: 'NOT_FOUND', message: 'This goal no longer exists.' }],
    });
  });

  it('deletes the goal, names its ID, and never reuses it', () => {
    dataset = openTestDataset();
    expect(createGoal(dataset.operations)).toMatchObject({ applied: true });
    const read = readGoal(dataset.operations, 'goal_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'delete_goal', id: 'goal_1' }],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'goal_1' }],
    });

    expect(dataset.operations.getGoal('goal_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' },
    });
    expect(listGoals(dataset.operations).items).toEqual([]);

    expect(createGoal(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'goal_2' }],
    });
  });

  it('requires read evidence to delete a goal', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    readGoal(dataset.operations, 'goal_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'delete_goal', id: 'goal_1' }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the goal before changing it.',
        },
      ],
    });
    expect(listGoals(dataset.operations).items).toHaveLength(1);
  });

  it('saves nothing when any change in the batch is invalid', () => {
    dataset = openTestDataset();

    const result = dataset.operations.applyChanges({
      read_tokens: [],
      changes: [
        { op: 'create_goal', data: sampleGoal },
        { op: 'create_goal', data: { ...sampleGoal, title: 'x'.repeat(141) } },
      ],
    });

    expect(result).toMatchObject({
      applied: false,
      errors: [{ change_index: 1, code: 'VALIDATION_ERROR' }],
    });
    expect(listGoals(dataset.operations).items).toEqual([]);
  });

  it('applies a batch of goal changes in request order', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    const read = readGoal(dataset.operations, 'goal_1');

    const result = dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [
        { op: 'create_goal', data: sampleGoal },
        { op: 'update_goal', id: 'goal_1', data: { title: 'First' } },
        { op: 'update_goal', id: 'goal_1', data: { title: 'Second' } },
      ],
    });

    expect(result).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'goal_2' },
        { change_index: 1, id: 'goal_1' },
        { change_index: 2, id: 'goal_1' },
      ],
    });
    expect(readGoal(dataset.operations, 'goal_1').item.title).toBe('Second');
  });

  it('refuses a batch that deletes and then changes the same goal', () => {
    dataset = openTestDataset();
    createGoal(dataset.operations);
    const read = readGoal(dataset.operations, 'goal_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'delete_goal', id: 'goal_1' },
          { op: 'update_goal', id: 'goal_1', data: { title: 'After delete' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [{ change_index: 1, code: 'NOT_FOUND', message: 'This goal no longer exists.' }],
    });
    expect(readGoal(dataset.operations, 'goal_1').item.title).toBe('Ship the backend');
  });

  it('keeps goal and career-direction changes in one atomic batch', () => {
    dataset = openTestDataset();
    const career = dataset.operations.getCareerDirection();
    if ('error' in career) throw new Error(career.error.message);

    expect(
      dataset.operations.applyChanges({
        read_tokens: [career.read_token],
        changes: [
          { op: 'set_career_direction', data: { text: 'Backend.' } },
          { op: 'create_goal', data: sampleGoal },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'career_direction' },
        { change_index: 1, id: 'goal_1' },
      ],
    });
  });
});

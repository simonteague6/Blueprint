import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { ListCommitmentsRequest } from '../src/operations/commitments.js';
import type { Operations } from '../src/operations/types.js';
import { fixedToday } from '../src/shared/today.js';
import { openTestDataset, type TestDataset } from './harness.js';
import { listCommitments, readCommitment } from './helpers.js';

const minimal = { title: 'Finish the database course', type: 'course' };

function createCommitment(
  operations: Operations,
  data: Record<string, unknown> = minimal,
  extra: Record<string, unknown> = {},
) {
  return operations.applyChanges({
    read_tokens: [],
    changes: [{ op: 'create_commitment', data, ...extra }],
  });
}

const emptyReferences = { goals: [], periods: [], topics: [], resources: [], notices: [] };

const samplePeriod = {
  name: 'Winter 2026',
  start_date: '2026-01-05',
  end_date: '2026-04-10',
};

function createPeriod(operations: Operations, data: Record<string, unknown>) {
  const result = operations.applyChanges({
    read_tokens: [],
    changes: [{ op: 'create_period', data }],
  });
  if (!result.applied) throw new Error(JSON.stringify(result.errors));
  return result.results[0].id as string;
}

function createLinkedCommitment(
  operations: Operations,
  data: Record<string, unknown>,
  periodIds: string[],
) {
  const tokens = periodIds.map((id) => {
    const period = operations.getPeriod(id);
    if ('error' in period) throw new Error(period.error.message);
    return period.read_token;
  });
  const result = operations.applyChanges({
    read_tokens: tokens,
    changes: [{ op: 'create_commitment', data: { ...data, period_ids: periodIds } }],
  });
  if (!result.applied) throw new Error(JSON.stringify(result.errors));
  return result.results[0].id as string;
}

function updateCommitmentAfterRead(
  operations: Operations,
  id: string,
  data: Record<string, unknown>,
) {
  const read = readCommitment(operations, id);
  const periodTokens = Array.isArray(data.period_ids)
    ? data.period_ids.map((periodId) => {
        const period = operations.getPeriod(periodId);
        if ('error' in period) throw new Error(period.error.message);
        return period.read_token;
      })
    : [];
  const result = operations.applyChanges({
    read_tokens: [read.read_token, ...periodTokens],
    changes: [{ op: 'update_commitment', id, data }],
  });
  if (!result.applied) throw new Error(JSON.stringify(result.errors));
}

describe('commitments', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('creates a commitment from only a title and type, defaulting to planned', () => {
    dataset = openTestDataset();

    expect(createCommitment(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'commitment_1' }],
    });
    expect(readCommitment(dataset.operations, 'commitment_1')).toEqual({
      item: {
        id: 'commitment_1',
        title: 'Finish the database course',
        type: 'course',
        state: 'planned',
        scope: null,
        resume_note: null,
        workload: null,
        started_date: null,
        finished_date: null,
        course_code: null,
        credits: null,
        ...emptyReferences,
      },
      read_token: expect.any(String),
    });
  });

  it('accepts and returns every optional field and university detail', () => {
    dataset = openTestDataset();

    expect(
      createCommitment(dataset.operations, {
        title: 'Database systems',
        type: 'university_course',
        state: 'active',
        scope: 'Chapters 1 to 6',
        resume_note: 'Finished chapter 3.',
        workload: 'heavy',
        started_date: '2026-10-05',
        course_code: 'CS-350',
        credits: 350,
      }),
    ).toMatchObject({ applied: true });

    expect(readCommitment(dataset.operations, 'commitment_1').item).toEqual({
      id: 'commitment_1',
      title: 'Database systems',
      type: 'university_course',
      state: 'active',
      scope: 'Chapters 1 to 6',
      resume_note: 'Finished chapter 3.',
      workload: 'heavy',
      started_date: '2026-10-05',
      finished_date: null,
      course_code: 'CS-350',
      credits: 350,
      ...emptyReferences,
    });
  });

  it('records historical entry as one ordinary completed write with past dates', () => {
    dataset = openTestDataset();

    expect(
      createCommitment(dataset.operations, {
        title: 'Introduction to databases',
        type: 'university_course',
        state: 'completed',
        started_date: '2024-09-01',
        finished_date: '2025-01-15',
        credits: 350,
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'commitment_1' }],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      state: 'completed',
      started_date: '2024-09-01',
      finished_date: '2025-01-15',
      credits: 350,
    });
  });

  it('rejects invalid create data with VALIDATION_ERROR and saves nothing', () => {
    dataset = openTestDataset();
    const withBase = (data: Record<string, unknown>) => ({ ...minimal, ...data });

    const cases: Array<Record<string, unknown>> = [
      {},
      { title: 'No type' },
      { type: 'course' },
      withBase({ title: '' }),
      withBase({ title: 'x'.repeat(141) }),
      withBase({ title: 'Two\nlines' }),
      withBase({ title: 'Two\rlines' }),
      withBase({ type: 'seminar' }),
      withBase({ state: 'archived' }),
      withBase({ scope: 'x'.repeat(281) }),
      withBase({ scope: 'Two\nlines' }),
      withBase({ resume_note: 'x'.repeat(281) }),
      withBase({ resume_note: 'Two\nlines' }),
      withBase({ workload: 'extreme' }),
      withBase({ course_code: 'x'.repeat(17) }),
      withBase({ course_code: 'Two\nlines' }),
      withBase({ credits: -1 }),
      withBase({ credits: 9901 }),
      withBase({ credits: 3.5 }),
      withBase({ credits: '350' }),
      withBase({ type: 'course', course_code: 'CS101' }),
      withBase({ type: 'reading', credits: 0 }),
      withBase({ started_date: '2026-02-30' }),
      withBase({ finished_date: '2025-02-29' }),
      withBase({ started_date: '2026-1-01' }),
      withBase({ started_date: '2026-13-01' }),
      withBase({ started_date: '01-01-2026' }),
      withBase({ started_date: '2026-01-01T00:00:00Z' }),
      withBase({ started_date: '2026-02-01', finished_date: '2026-01-01', state: 'completed' }),
      withBase({ finished_date: '2026-01-01' }),
      withBase({ state: 'active', finished_date: '2026-01-01' }),
      withBase({ title: null }),
      withBase({ type: null }),
      withBase({ state: null }),
      withBase({ scope: 5 }),
      withBase({ revision: 2 }),
    ];

    for (const data of cases) {
      const result = createCommitment(dataset.operations, data);
      expect(result).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(listCommitments(dataset.operations).items).toEqual([]);
  });

  it('accepts a real leap day but no other impossible date', () => {
    dataset = openTestDataset();

    expect(
      createCommitment(dataset.operations, {
        title: 'Leap day reading',
        type: 'reading',
        started_date: '2024-02-29',
      }),
    ).toMatchObject({ applied: true });
    expect(readCommitment(dataset.operations, 'commitment_1').item.started_date).toBe('2024-02-29');
    expect(
      createCommitment(dataset.operations, {
        title: 'Not a leap day',
        type: 'reading',
        started_date: '2026-02-29',
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
    });
  });

  it('keeps null credits distinct from an explicit zero', () => {
    dataset = openTestDataset();

    createCommitment(dataset.operations, {
      title: 'Recorded zero',
      type: 'university_course',
      credits: 0,
    });
    createCommitment(dataset.operations, {
      title: 'Unknown credits',
      type: 'university_course',
    });
    createCommitment(dataset.operations, {
      title: 'Not a university course',
      type: 'course',
    });

    expect(readCommitment(dataset.operations, 'commitment_1').item.credits).toBe(0);
    expect(readCommitment(dataset.operations, 'commitment_2').item.credits).toBeNull();
    expect(readCommitment(dataset.operations, 'commitment_3').item.credits).toBeNull();
  });

  it('accepts course details only on university courses, including through a type change', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'university_course',
      course_code: 'CS-350',
      credits: 350,
    });

    let read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { type: 'course' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'VALIDATION_ERROR',
          message: 'course_code and credits are only valid on university courses.',
        },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      type: 'university_course',
      course_code: 'CS-350',
      credits: 350,
    });

    read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: { type: 'course', course_code: null, credits: null },
          },
        ],
      }),
    ).toMatchObject({ applied: true });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      type: 'course',
      course_code: null,
      credits: null,
    });

    read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { credits: 300 } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'VALIDATION_ERROR',
          message: 'course_code and credits are only valid on university courses.',
        },
      ],
    });
  });

  it('lists commitment summaries filtered by state, type, and title query', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Backend foundations',
      type: 'course',
      state: 'active',
    });
    createCommitment(dataset.operations, {
      title: 'Backendless reading',
      type: 'reading',
      state: 'planned',
    });
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'university_course',
      state: 'completed',
    });
    createCommitment(dataset.operations, {
      title: 'Backend project',
      type: 'project',
      state: 'paused',
    });
    createCommitment(dataset.operations, {
      title: 'Backend foundations',
      type: 'course',
      state: 'planned',
    });

    const ids = (request: ListCommitmentsRequest) =>
      listCommitments(dataset!.operations, request).items.map((item) => item.id);

    expect(ids({})).toEqual([
      'commitment_1',
      'commitment_2',
      'commitment_3',
      'commitment_4',
      'commitment_5',
    ]);
    expect(ids({ state: 'active' })).toEqual(['commitment_1']);
    expect(ids({ type: 'reading' })).toEqual(['commitment_2']);
    expect(ids({ state: 'planned', type: 'reading' })).toEqual(['commitment_2']);
    expect(ids({ query: 'BACKEND' })).toEqual([
      'commitment_1',
      'commitment_2',
      'commitment_4',
      'commitment_5',
    ]);
    expect(ids({ query: 'backend', state: 'planned' })).toEqual(['commitment_2', 'commitment_5']);
    expect(ids({ query: 'missing' })).toEqual([]);
    expect(listCommitments(dataset.operations, { state: 'active' }).items).toEqual([
      { id: 'commitment_1', title: 'Backend foundations', type: 'course', state: 'active' },
    ]);
  });

  it('rejects linked filters naming missing, deleted, or malformed records', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;
    const created = operations.applyChanges({
      read_tokens: [],
      changes: [
        {
          op: 'create_goal',
          ref: 'g_linked',
          data: {
            title: 'Backend goal',
            specific: 'Specific',
            measurable: 'Measurable',
            achievable: 'Achievable',
            relevant: 'Relevant',
            target_timeframe: 'This year',
          },
        },
        {
          op: 'create_goal',
          ref: 'g_unlinked',
          data: {
            title: 'Unlinked goal',
            specific: 'Specific',
            measurable: 'Measurable',
            achievable: 'Achievable',
            relevant: 'Relevant',
            target_timeframe: 'This year',
          },
        },
        {
          op: 'create_period',
          ref: 'p_linked',
          data: { name: 'Winter 2026', start_date: '2026-01-05', end_date: '2026-04-10' },
        },
        { op: 'create_topic', ref: 't_linked', data: { name: 'SQL' } },
        { op: 'create_resource', ref: 'r_linked', data: { title: 'Database course' } },
        {
          op: 'create_commitment',
          ref: 'c_linked',
          data: {
            title: 'Study databases',
            type: 'course',
            goal_ids: [{ ref: 'g_linked' }],
            period_ids: [{ ref: 'p_linked' }],
            topic_ids: [{ ref: 't_linked' }],
            supporting_resource_ids: [{ ref: 'r_linked' }],
          },
        },
      ],
    });
    if (!created.applied) throw new Error(JSON.stringify(created.errors));
    const createdIds = created.results.map((result) => result.id);
    const [gLinked, gUnlinked, pLinked, tLinked, rLinked, cLinked] = createdIds as string[];

    const filtered = (request: ListCommitmentsRequest) =>
      listCommitments(operations, request).items.map((item) => item.id);
    for (const [field, id] of [
      ['goal_id', gLinked],
      ['period_id', pLinked],
      ['resource_id', rLinked],
      ['topic_id', tLinked],
    ]) {
      expect(filtered({ [field]: id } as ListCommitmentsRequest)).toEqual([cLinked]);
    }
    expect(filtered({ goal_id: gUnlinked })).toEqual([]);

    const linked = readCommitment(operations, cLinked);
    expect(
      operations.applyChanges({
        read_tokens: [linked.read_token],
        changes: [
          { op: 'delete_goal', id: gLinked },
          { op: 'delete_period', id: pLinked },
          { op: 'delete_topic', id: tLinked },
          { op: 'delete_resource', id: rLinked },
        ],
      }),
    ).toMatchObject({ applied: true });

    const missing: Array<[Record<string, string>, string]> = [
      [{ goal_id: gLinked }, 'This goal no longer exists.'],
      [{ period_id: pLinked }, 'This period no longer exists.'],
      [{ resource_id: rLinked }, 'This resource no longer exists.'],
      [{ topic_id: tLinked }, 'This topic no longer exists.'],
      [{ goal_id: 'goal_999' }, 'This goal no longer exists.'],
      [{ period_id: 'period_999' }, 'This period no longer exists.'],
      [{ resource_id: 'resource_999' }, 'This resource no longer exists.'],
      [{ topic_id: 'topic_999' }, 'This topic no longer exists.'],
      [{ goal_id: 'goal_1x' }, 'This goal no longer exists.'],
      [{ period_id: 'period_0' }, 'This period no longer exists.'],
      [{ resource_id: 'resource_x' }, 'This resource no longer exists.'],
      [{ topic_id: 'topic_01' }, 'This topic no longer exists.'],
    ];
    for (const [request, message] of missing) {
      expect(operations.listCommitments(request as ListCommitmentsRequest)).toEqual({
        error: { code: 'NOT_FOUND', message },
      });
    }
  });

  it('pages commitments in ID order with the shared keyset cursor', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 5; index += 1) createCommitment(dataset.operations);

    const first = listCommitments(dataset.operations, { limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(['commitment_1', 'commitment_2']);
    expect(first.next_cursor).toEqual(expect.any(String));
    expect(first.read_token).toEqual(expect.any(String));

    createCommitment(dataset.operations);

    const second = listCommitments(dataset.operations, { limit: 2, cursor: first.next_cursor! });
    expect(second.items.map((item) => item.id)).toEqual(['commitment_3', 'commitment_4']);

    const third = listCommitments(dataset.operations, { limit: 2, cursor: second.next_cursor! });
    expect(third.items.map((item) => item.id)).toEqual(['commitment_5', 'commitment_6']);
    expect(third.next_cursor).toBeNull();
  });

  it('covers exactly the commitments shown on the page with its read token', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 4; index += 1) createCommitment(dataset.operations);

    const page = listCommitments(dataset.operations, { limit: 2 });
    expect(page.items.map((item) => item.id)).toEqual(['commitment_1', 'commitment_2']);

    expect(
      dataset.operations.applyChanges({
        read_tokens: [page.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_3', data: { title: 'Unseen' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the commitment before changing it.',
        },
      ],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [page.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { title: 'Renamed' } }],
      }),
    ).toEqual({ applied: true, results: [{ change_index: 0, id: 'commitment_1' }] });
    expect(readCommitment(dataset.operations, 'commitment_1').item.title).toBe('Renamed');
  });

  it('rejects another query\u2019s cursor with INVALID_CURSOR', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, { title: 'Backend systems', type: 'course' });
    createCommitment(dataset.operations, { title: 'Backendless reading', type: 'reading' });
    createCommitment(dataset.operations, { title: 'Frontend polish', type: 'course' });

    const backend = listCommitments(dataset.operations, { query: 'backend', limit: 1 });
    expect(backend.next_cursor).toEqual(expect.any(String));

    for (const request of [
      { query: 'frontend', cursor: backend.next_cursor! },
      { cursor: backend.next_cursor! },
      { type: 'course', cursor: backend.next_cursor! },
      { query: 'backend', state: 'active', cursor: backend.next_cursor! },
      { cursor: 'junk' },
    ]) {
      expect(dataset.operations.listCommitments(request as ListCommitmentsRequest)).toMatchObject({
        error: { code: 'INVALID_CURSOR' },
      });
    }
  });

  it('validates the commitment list request', () => {
    dataset = openTestDataset();

    for (const request of [
      { state: 'archived' },
      { type: 'seminar' },
      { limit: 101 },
      { limit: 0 },
      { query: 5 },
      { goal_id: 5 },
      { period_id: 5 },
      { resource_id: 4 },
      { topic_id: 5 },
    ]) {
      expect(dataset.operations.listCommitments(request as ListCommitmentsRequest)).toMatchObject({
        error: { code: 'VALIDATION_ERROR' },
      });
    }
  });

  it('updates only supplied fields and clears optional values with null', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'university_course',
      state: 'active',
      scope: 'Chapters 1 to 6',
      resume_note: 'Finished chapter 3.',
      workload: 'heavy',
      started_date: '2026-10-05',
      course_code: 'CS-350',
      credits: 350,
    });
    const read = readCommitment(dataset.operations, 'commitment_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: {
              scope: null,
              resume_note: null,
              workload: null,
              started_date: null,
              course_code: null,
              credits: null,
            },
          },
        ],
      }),
    ).toEqual({ applied: true, results: [{ change_index: 0, id: 'commitment_1' }] });

    expect(readCommitment(dataset.operations, 'commitment_1').item).toEqual({
      id: 'commitment_1',
      title: 'Database systems',
      type: 'university_course',
      state: 'active',
      scope: null,
      resume_note: null,
      workload: null,
      started_date: null,
      finished_date: null,
      course_code: null,
      credits: null,
      ...emptyReferences,
    });
  });

  it('refuses to clear required fields', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations);

    for (const data of [{ title: null }, { type: null }, { state: null }, { title: '' }]) {
      const read = readCommitment(dataset.operations, 'commitment_1');
      expect(
        dataset.operations.applyChanges({
          read_tokens: [read.read_token],
          changes: [{ op: 'update_commitment', id: 'commitment_1', data }],
        }),
      ).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      title: 'Finish the database course',
      type: 'course',
      state: 'planned',
    });
  });

  it('rejects invalid or unsupported update fields with VALIDATION_ERROR', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations);

    for (const data of [
      { title: 'x'.repeat(141) },
      { title: 'Two\nlines' },
      { scope: 'x'.repeat(281) },
      { resume_note: 'x'.repeat(281) },
      { workload: 'extreme' },
      { started_date: '2026-02-30' },
      { finished_date: '2026-01-01T00:00:00Z' },
      { course_code: 'x'.repeat(17) },
      { credits: 3.5 },
      { credits: 9901 },
      { revision: 2 },
    ]) {
      const read = readCommitment(dataset.operations, 'commitment_1');
      expect(
        dataset.operations.applyChanges({
          read_tokens: [read.read_token],
          changes: [{ op: 'update_commitment', id: 'commitment_1', data }],
        }),
      ).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: {}, ref: 'x' }],
      }),
    ).toMatchObject({ applied: false, errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }] });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      title: 'Finish the database course',
      workload: null,
    });
  });

  it('allows a finished date only in or into completed or dropped', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'course',
      state: 'active',
      started_date: '2026-01-01',
    });

    let read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'update_commitment', id: 'commitment_1', data: { finished_date: '2026-02-01' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'CONFLICT',
          message:
            'finished_date is only valid while completed or dropped. Clear it in the same change.',
        },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      state: 'active',
      finished_date: null,
    });

    read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: { state: 'completed', finished_date: '2026-02-01' },
          },
        ],
      }),
    ).toMatchObject({ applied: true });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      state: 'completed',
      started_date: '2026-01-01',
      finished_date: '2026-02-01',
    });

    read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { state: 'active' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'CONFLICT',
          message:
            'finished_date is only valid while completed or dropped. Clear it in the same change.',
        },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      state: 'completed',
      finished_date: '2026-02-01',
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: { state: 'active', finished_date: null },
          },
        ],
      }),
    ).toMatchObject({ applied: true });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      state: 'active',
      started_date: '2026-01-01',
      finished_date: null,
    });
  });

  it('keeps a finished date while remaining completed or dropped', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'course',
      state: 'completed',
      started_date: '2026-01-01',
      finished_date: '2026-02-01',
    });

    let read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { title: 'Renamed' } }],
      }),
    ).toMatchObject({ applied: true });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      title: 'Renamed',
      state: 'completed',
      finished_date: '2026-02-01',
    });

    read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { state: 'dropped' } }],
      }),
    ).toMatchObject({ applied: true });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      state: 'dropped',
      finished_date: '2026-02-01',
    });

    read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { finished_date: null } }],
      }),
    ).toMatchObject({ applied: true });
    expect(readCommitment(dataset.operations, 'commitment_1').item.finished_date).toBeNull();
  });

  it('keeps the started date valid in any state and untouched by transitions', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'course',
      state: 'planned',
      started_date: '2025-12-01',
    });

    for (const nextState of ['active', 'paused', 'completed', 'dropped', 'planned']) {
      const read = readCommitment(dataset.operations, 'commitment_1');
      expect(
        dataset.operations.applyChanges({
          read_tokens: [read.read_token],
          changes: [{ op: 'update_commitment', id: 'commitment_1', data: { state: nextState } }],
        }),
      ).toMatchObject({ applied: true });
      expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
        state: nextState,
        started_date: '2025-12-01',
      });
    }
  });

  it('refuses a started date after the finished date', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'course',
      state: 'active',
      started_date: '2026-02-01',
    });

    let read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: { state: 'completed', finished_date: '2026-01-31' },
          },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'VALIDATION_ERROR',
          message: 'started_date must not be after finished_date.',
        },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      state: 'active',
      started_date: '2026-02-01',
      finished_date: null,
    });

    read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: { state: 'completed', finished_date: '2026-02-01' },
          },
        ],
      }),
    ).toMatchObject({ applied: true });
  });

  it('requires the commitment\u2019s own read evidence to update or delete it', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations);
    const read = readCommitment(dataset.operations, 'commitment_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { title: 'Renamed' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the commitment before changing it.',
        },
      ],
    });
    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'delete_commitment', id: 'commitment_1' }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the commitment before changing it.',
        },
      ],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { title: 'First' } }],
      }),
    ).toMatchObject({ applied: true });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id: 'commitment_1', data: { title: 'Second' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The commitment changed since it was read. Read it again before retrying.',
        },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item.title).toBe('First');
  });

  it('bounces malformed tokens and tokens from another dataset', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations);
    const other = openTestDataset();
    try {
      createCommitment(other.operations);
      const otherRead = readCommitment(other.operations, 'commitment_1');
      for (const token of ['not-a-token', '', otherRead.read_token]) {
        expect(
          dataset.operations.applyChanges({
            read_tokens: [token],
            changes: [{ op: 'update_commitment', id: 'commitment_1', data: { title: 'Renamed' } }],
          }),
        ).toMatchObject({
          applied: false,
          errors: [{ change_index: null, code: 'READ_REQUIRED' }],
        });
      }
    } finally {
      other.remove();
    }
  });

  it('returns NOT_FOUND for a missing or malformed commitment ID', () => {
    dataset = openTestDataset();

    expect(dataset.operations.getCommitment('commitment_99')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
    });
    expect(dataset.operations.getCommitment('goal_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
    });
    // @ts-expect-error a number is not a commitment ID
    expect(dataset.operations.getCommitment(5)).toEqual({
      error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'update_commitment', id: 'commitment_99', data: { title: 'Missing' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        { change_index: 0, code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
      ],
    });
    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'delete_commitment', id: 'commitment_98' }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        { change_index: 0, code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
      ],
    });
    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'update_commitment', id: 'commitment_abc', data: { title: 'Bad' } }],
      }),
    ).toMatchObject({ applied: false, errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }] });
  });

  it('deletes the commitment, names its ID, and never reuses it', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations);
    createCommitment(dataset.operations);
    const read = readCommitment(dataset.operations, 'commitment_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'delete_commitment', id: 'commitment_1' }],
      }),
    ).toEqual({ applied: true, results: [{ change_index: 0, id: 'commitment_1' }] });

    expect(dataset.operations.getCommitment('commitment_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
    });
    expect(listCommitments(dataset.operations).items.map((item) => item.id)).toEqual([
      'commitment_2',
    ]);

    expect(createCommitment(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'commitment_3' }],
    });
  });

  it('saves nothing when any change in the batch is invalid or conflicts', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'course',
      state: 'completed',
      started_date: '2026-01-01',
      finished_date: '2026-02-01',
    });
    let read = readCommitment(dataset.operations, 'commitment_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'update_commitment', id: 'commitment_1', data: { title: 'Renamed' } },
          { op: 'update_commitment', id: 'commitment_1', data: { state: 'active' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'CONFLICT',
          message:
            'finished_date is only valid while completed or dropped. Clear it in the same change.',
        },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item.title).toBe('Database systems');

    read = readCommitment(dataset.operations, 'commitment_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'create_commitment', data: minimal },
          { op: 'create_commitment', data: { ...minimal, title: 'x'.repeat(141) } },
        ],
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 1, code: 'VALIDATION_ERROR' }],
    });
    expect(listCommitments(dataset.operations).items).toHaveLength(1);
  });

  it('applies a batch of commitment changes in request order', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations);
    const read = readCommitment(dataset.operations, 'commitment_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'create_commitment', ref: 'second', data: { ...minimal, title: 'Second' } },
          { op: 'update_commitment', id: 'commitment_1', data: { title: 'First' } },
          { op: 'update_commitment', id: 'commitment_1', data: { title: 'Final' } },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, ref: 'second', id: 'commitment_2' },
        { change_index: 1, id: 'commitment_1' },
        { change_index: 2, id: 'commitment_1' },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item.title).toBe('Final');
  });

  it('checks a batch\u2019s own earlier changes when validating later ones', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'course',
      state: 'active',
    });
    const read = readCommitment(dataset.operations, 'commitment_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: { state: 'completed', finished_date: '2026-02-01' },
          },
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: { finished_date: '2026-03-01' },
          },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'commitment_1' },
        { change_index: 1, id: 'commitment_1' },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      state: 'completed',
      finished_date: '2026-03-01',
    });
  });

  it('refuses a batch that deletes and then changes the same commitment', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations);
    const read = readCommitment(dataset.operations, 'commitment_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'delete_commitment', id: 'commitment_1' },
          { op: 'update_commitment', id: 'commitment_1', data: { title: 'After delete' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        { change_index: 1, code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item.title).toBe(
      'Finish the database course',
    );
  });

  it('unions tokens from separate reads for one batch', () => {
    dataset = openTestDataset();
    createCommitment(dataset.operations);
    createCommitment(dataset.operations);
    const first = readCommitment(dataset.operations, 'commitment_1');
    const second = readCommitment(dataset.operations, 'commitment_2');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [first.read_token],
        changes: [
          { op: 'update_commitment', id: 'commitment_1', data: { title: 'One' } },
          { op: 'update_commitment', id: 'commitment_2', data: { title: 'Two' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'READ_REQUIRED',
          message: 'Read the commitment before changing it.',
        },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item.title).toBe(
      'Finish the database course',
    );

    expect(
      dataset.operations.applyChanges({
        read_tokens: [first.read_token, second.read_token],
        changes: [
          { op: 'update_commitment', id: 'commitment_1', data: { title: 'One' } },
          { op: 'update_commitment', id: 'commitment_2', data: { title: 'Two' } },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'commitment_1' },
        { change_index: 1, id: 'commitment_2' },
      ],
    });
    expect(readCommitment(dataset.operations, 'commitment_1').item.title).toBe('One');
    expect(readCommitment(dataset.operations, 'commitment_2').item.title).toBe('Two');
  });

  it('shares request-local refs across record kinds', () => {
    dataset = openTestDataset();

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          {
            op: 'create_goal',
            ref: 'same',
            data: {
              title: 'Ship the backend',
              specific: 'Build it.',
              measurable: 'It serves reads.',
              achievable: 'One month.',
              relevant: 'It unblocks screens.',
              target_timeframe: 'By March.',
            },
          },
          { op: 'create_commitment', ref: 'same', data: minimal },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'VALIDATION_ERROR',
          message: 'ref "same" is used more than once in this request.',
        },
      ],
    });
    expect(listCommitments(dataset.operations).items).toEqual([]);
  });

  it('keeps commitments and their IDs across a restart', () => {
    dataset = openTestDataset();
    const dir = dataset.dir;
    createCommitment(dataset.operations, {
      title: 'Database systems',
      type: 'university_course',
      credits: 350,
    });
    dataset.close();

    dataset = openTestDataset({ dir });
    expect(readCommitment(dataset.operations, 'commitment_1').item).toMatchObject({
      title: 'Database systems',
      credits: 350,
    });
    expect(createCommitment(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'commitment_2' }],
    });
  });

  it('gathers a commitment\u2019s notices with their period references in one read', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    const operations = dataset.operations;
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Current',
      start_date: '2026-11-01',
      end_date: '2026-12-15',
    });
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Ended',
      start_date: '2026-09-01',
      end_date: '2026-10-31',
    });
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Future',
      start_date: '2027-01-01',
      end_date: '2027-02-01',
    });

    createLinkedCommitment(operations, minimal, ['period_1', 'period_2', 'period_3']);
    createLinkedCommitment(operations, { ...minimal, title: 'Unplaced' }, []);

    expect(readCommitment(operations, 'commitment_1').item.notices).toEqual([
      { type: 'not_started', period: { id: 'period_1', name: 'Current' } },
      { type: 'ended_leftover', period: { id: 'period_2', name: 'Ended' } },
    ]);
    expect(readCommitment(operations, 'commitment_2').item.notices).toEqual([]);
  });

  it('keeps an ended leftover through starting and clears only on completing, dropping, or moving', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    const operations = dataset.operations;
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Ended',
      start_date: '2026-09-01',
      end_date: '2026-10-31',
    });
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Current',
      start_date: '2026-11-01',
      end_date: '2026-12-15',
    });
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Future',
      start_date: '2027-01-01',
      end_date: '2027-02-01',
    });
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Older ended',
      start_date: '2026-07-01',
      end_date: '2026-08-31',
    });

    createLinkedCommitment(operations, minimal, ['period_1']);
    const notices = () => readCommitment(operations, 'commitment_1').item.notices;

    expect(notices()).toEqual([
      { type: 'ended_leftover', period: { id: 'period_1', name: 'Ended' } },
    ]);

    for (const state of ['active', 'paused', 'planned']) {
      updateCommitmentAfterRead(operations, 'commitment_1', { state });
      expect(notices()).toEqual([
        { type: 'ended_leftover', period: { id: 'period_1', name: 'Ended' } },
      ]);
    }

    updateCommitmentAfterRead(operations, 'commitment_1', {
      state: 'active',
      period_ids: ['period_2'],
    });
    expect(notices()).toEqual([]);

    updateCommitmentAfterRead(operations, 'commitment_1', { state: 'planned' });
    expect(notices()).toEqual([
      { type: 'not_started', period: { id: 'period_2', name: 'Current' } },
    ]);

    updateCommitmentAfterRead(operations, 'commitment_1', { period_ids: ['period_3'] });
    expect(notices()).toEqual([]);

    updateCommitmentAfterRead(operations, 'commitment_1', { period_ids: ['period_1'] });
    updateCommitmentAfterRead(operations, 'commitment_1', {
      state: 'completed',
      finished_date: '2026-11-22',
    });
    expect(notices()).toEqual([]);

    updateCommitmentAfterRead(operations, 'commitment_1', { period_ids: ['period_4'] });
    expect(notices()).toEqual([]);

    updateCommitmentAfterRead(operations, 'commitment_1', {
      state: 'active',
      finished_date: null,
      period_ids: ['period_2'],
    });
    expect(notices()).toEqual([]);
  });
});

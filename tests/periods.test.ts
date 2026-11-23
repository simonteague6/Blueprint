import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../src/operations/types.js';
import { fixedToday } from '../src/shared/today.js';
import { openTestDataset, type TestDataset } from './harness.js';

const samplePeriod = {
  name: 'Winter 2026',
  start_date: '2026-01-05',
  end_date: '2026-04-10',
  university: false,
};

const minimalCommitment = { title: 'Read the chapter', type: 'reading' };

function createPeriod(
  operations: Operations,
  data: Record<string, unknown> = samplePeriod,
  extra: Record<string, unknown> = {},
) {
  return operations.applyChanges({
    read_tokens: [],
    changes: [{ op: 'create_period', data, ...extra }],
  });
}

function readPeriod(operations: Operations, id: string) {
  const result = operations.getPeriod(id);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

function listPeriods(operations: Operations, request: Record<string, unknown> = {}) {
  const result = operations.listPeriods(request);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

function periodIds(items: Array<{ id: string }>) {
  return items.map((item) => item.id);
}

function createLinkedCommitment(
  operations: Operations,
  data: Record<string, unknown>,
  periodIds: string[],
) {
  const readTokens = periodIds.map((id) => readPeriod(operations, id).read_token);
  return operations.applyChanges({
    read_tokens: readTokens,
    changes: [{ op: 'create_commitment', data: { ...data, period_ids: periodIds } }],
  });
}

describe('periods', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('creates a period without prior reads and returns its permanent ID', () => {
    dataset = openTestDataset();

    expect(createPeriod(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'period_1' }],
    });
    expect(readPeriod(dataset.operations, 'period_1')).toEqual({
      item: { id: 'period_1', ...samplePeriod, commitments: [] },
      read_token: expect.any(String),
    });
  });

  it('defaults the university flag to false', () => {
    dataset = openTestDataset();

    const data = { ...samplePeriod };
    delete (data as { university?: boolean }).university;
    expect(createPeriod(dataset.operations, data)).toMatchObject({ applied: true });
    expect(readPeriod(dataset.operations, 'period_1').item.university).toBe(false);
  });

  it('echoes a request-local ref in the creation result', () => {
    dataset = openTestDataset();

    expect(createPeriod(dataset.operations, samplePeriod, { ref: 'new_period' })).toEqual({
      applied: true,
      results: [{ change_index: 0, ref: 'new_period', id: 'period_1' }],
    });
  });

  it('returns NOT_FOUND for a missing or malformed period ID', () => {
    dataset = openTestDataset();

    expect(dataset.operations.getPeriod('period_99')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This period no longer exists.' },
    });
    expect(dataset.operations.getPeriod('goal_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This period no longer exists.' },
    });
  });

  it('rejects missing and invalid fields with VALIDATION_ERROR', () => {
    dataset = openTestDataset();
    const without = (field: keyof typeof samplePeriod) => {
      const data: Record<string, unknown> = { ...samplePeriod };
      delete data[field];
      return data;
    };

    const cases: Array<Record<string, unknown>> = [
      {},
      without('name'),
      without('start_date'),
      without('end_date'),
      { ...samplePeriod, name: '' },
      { ...samplePeriod, name: '   ' },
      { ...samplePeriod, name: 'x'.repeat(101) },
      { ...samplePeriod, name: 'Two\nlines' },
      { ...samplePeriod, start_date: '2026-1-5' },
      { ...samplePeriod, start_date: '05/01/2026' },
      { ...samplePeriod, start_date: 'not-a-date' },
      { ...samplePeriod, start_date: '2026-13-01' },
      { ...samplePeriod, start_date: '2026-02-30' },
      { ...samplePeriod, start_date: '2025-02-29' },
      { ...samplePeriod, end_date: '2026-02-30' },
      { ...samplePeriod, end_date: '2026-00-10' },
      { ...samplePeriod, end_date: '2026-04-31' },
      { ...samplePeriod, start_date: '2026-05-01', end_date: '2026-04-30' },
      { ...samplePeriod, university: 1 },
      { ...samplePeriod, university: 'false' },
      { ...samplePeriod, revision: 3 },
    ];

    for (const data of cases) {
      const result = createPeriod(dataset.operations, data);
      expect(result).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(listPeriods(dataset.operations).items).toEqual([]);
  });

  it('accepts leap days, a single-day period, and the full name bounds', () => {
    dataset = openTestDataset();

    expect(
      createPeriod(dataset.operations, {
        name: 'x'.repeat(100),
        start_date: '2024-02-29',
        end_date: '2024-02-29',
        university: true,
      }),
    ).toMatchObject({ applied: true });
    expect(readPeriod(dataset.operations, 'period_1').item).toEqual({
      id: 'period_1',
      name: 'x'.repeat(100),
      start_date: '2024-02-29',
      end_date: '2024-02-29',
      university: true,
      commitments: [],
      university_totals: { credits: 0, missing: 0 },
    });
  });

  it('updates only the supplied fields and keeps the permanent ID', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    const read = readPeriod(dataset.operations, 'period_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_period', id: 'period_1', data: { university: true } }],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'period_1' }],
    });
    expect(readPeriod(dataset.operations, 'period_1').item).toEqual({
      id: 'period_1',
      ...samplePeriod,
      university: true,
      commitments: [],
      university_totals: { credits: 0, missing: 0 },
    });

    const fresh = readPeriod(dataset.operations, 'period_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [fresh.read_token],
        changes: [
          {
            op: 'update_period',
            id: 'period_1',
            data: { name: 'Spring 2026', start_date: '2026-02-01', end_date: '2026-05-31' },
          },
        ],
      }),
    ).toMatchObject({ applied: true });
    expect(readPeriod(dataset.operations, 'period_1').item).toEqual({
      id: 'period_1',
      name: 'Spring 2026',
      start_date: '2026-02-01',
      end_date: '2026-05-31',
      university: true,
      commitments: [],
      university_totals: { credits: 0, missing: 0 },
    });
  });

  it('rejects clearing required update fields and unknown fields', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    const read = readPeriod(dataset.operations, 'period_1');

    for (const data of [
      { name: null },
      { start_date: null },
      { end_date: null },
      { university: null },
      { revision: 2 },
      { name: '' },
      { start_date: '2026-02-30' },
      { university: 1 },
    ]) {
      expect(
        dataset.operations.applyChanges({
          read_tokens: [read.read_token],
          changes: [{ op: 'update_period', id: 'period_1', data }],
        }),
      ).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(readPeriod(dataset.operations, 'period_1').item).toEqual({
      id: 'period_1',
      ...samplePeriod,
      commitments: [],
    });
  });

  it('validates the date order against the stored dates when only one changes', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    let read = readPeriod(dataset.operations, 'period_1');

    for (const data of [
      { start_date: '2026-05-01' },
      { end_date: '2026-01-04' },
      { start_date: '2026-04-11' },
    ]) {
      expect(
        dataset.operations.applyChanges({
          read_tokens: [read.read_token],
          changes: [{ op: 'update_period', id: 'period_1', data }],
        }),
      ).toEqual({
        applied: false,
        errors: [
          {
            change_index: 0,
            code: 'VALIDATION_ERROR',
            message: 'end_date must not be before start_date',
          },
        ],
      });
    }

    read = readPeriod(dataset.operations, 'period_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_period',
            id: 'period_1',
            data: { start_date: '2026-05-01', end_date: '2026-05-01' },
          },
        ],
      }),
    ).toMatchObject({ applied: true });
    expect(readPeriod(dataset.operations, 'period_1').item).toMatchObject({
      start_date: '2026-05-01',
      end_date: '2026-05-01',
    });
  });

  it('requires the period\u2019s own current read evidence to update or delete it', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    createPeriod(dataset.operations, { ...samplePeriod, name: 'Spring 2026' });
    const first = readPeriod(dataset.operations, 'period_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'update_period', id: 'period_1', data: { university: true } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the period before changing it.',
        },
      ],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [first.read_token],
        changes: [{ op: 'update_period', id: 'period_2', data: { university: true } }],
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'READ_REQUIRED' }],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'delete_period', id: 'period_1' }],
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'READ_REQUIRED' }],
    });
    expect(listPeriods(dataset.operations).items).toHaveLength(2);
  });

  it('bounces a stale token with STALE_READ and saves nothing', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    const read = readPeriod(dataset.operations, 'period_1');

    dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_period', id: 'period_1', data: { university: true } }],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_period', id: 'period_1', data: { name: 'Renamed' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The period changed since it was read. Read it again before retrying.',
        },
      ],
    });
    expect(readPeriod(dataset.operations, 'period_1').item).toMatchObject({
      name: 'Winter 2026',
      university: true,
    });
  });

  it('returns NOT_FOUND when updating or deleting a period that is gone', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    const read = readPeriod(dataset.operations, 'period_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'update_period', id: 'period_99', data: { university: true } },
          { op: 'delete_period', id: 'period_98' },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [{ change_index: 0, code: 'NOT_FOUND', message: 'This period no longer exists.' }],
    });
  });

  it('deletes the period, names its ID, and never reuses it', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    const read = readPeriod(dataset.operations, 'period_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'delete_period', id: 'period_1' }],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'period_1' }],
    });

    expect(dataset.operations.getPeriod('period_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This period no longer exists.' },
    });
    expect(listPeriods(dataset.operations).items).toEqual([]);

    expect(createPeriod(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'period_2' }],
    });
  });

  it('applies a batch of period changes in request order', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    const read = readPeriod(dataset.operations, 'period_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'create_period', data: { ...samplePeriod, name: 'Spring 2026' } },
          { op: 'update_period', id: 'period_1', data: { name: 'First' } },
          { op: 'update_period', id: 'period_1', data: { university: true } },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'period_2' },
        { change_index: 1, id: 'period_1' },
        { change_index: 2, id: 'period_1' },
      ],
    });
    expect(readPeriod(dataset.operations, 'period_1').item).toMatchObject({
      name: 'First',
      university: true,
    });
  });

  it('refuses a batch that deletes and then changes the same period', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    const read = readPeriod(dataset.operations, 'period_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'delete_period', id: 'period_1' },
          { op: 'update_period', id: 'period_1', data: { university: true } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [{ change_index: 1, code: 'NOT_FOUND', message: 'This period no longer exists.' }],
    });
    expect(readPeriod(dataset.operations, 'period_1').item.university).toBe(false);
  });

  it('keeps period names unique case-insensitively and preserves the stored casing', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);

    for (const name of ['winter 2026', 'WINTER 2026', 'Winter 2026']) {
      expect(createPeriod(dataset.operations, { ...samplePeriod, name })).toEqual({
        applied: false,
        errors: [
          {
            change_index: 0,
            code: 'CONFLICT',
            message: `A period named "${name}" already exists.`,
          },
        ],
      });
    }

    expect(listPeriods(dataset.operations).items).toEqual([
      {
        id: 'period_1',
        name: 'Winter 2026',
        start_date: '2026-01-05',
        end_date: '2026-04-10',
        university: false,
      },
    ]);
  });

  it('trims surrounding whitespace without touching the stored casing', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations, { ...samplePeriod, name: '  winter 2026  ' });

    expect(listPeriods(dataset.operations).items[0].name).toBe('winter 2026');
    expect(
      createPeriod(dataset.operations, { ...samplePeriod, name: 'Winter 2026' }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'CONFLICT' }],
    });
  });

  it('refuses a rename onto another period\u2019s name but allows changing its own casing', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    createPeriod(dataset.operations, { ...samplePeriod, name: 'Spring 2026' });
    const second = readPeriod(dataset.operations, 'period_2');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [second.read_token],
        changes: [{ op: 'update_period', id: 'period_2', data: { name: 'winter 2026' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'CONFLICT',
          message: 'A period named "winter 2026" already exists.',
        },
      ],
    });
    expect(readPeriod(dataset.operations, 'period_2').item.name).toBe('Spring 2026');

    const first = readPeriod(dataset.operations, 'period_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [first.read_token],
        changes: [{ op: 'update_period', id: 'period_1', data: { name: 'winter 2026' } }],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'period_1' }],
    });
    expect(readPeriod(dataset.operations, 'period_1').item.name).toBe('winter 2026');
  });

  it('refuses duplicate names created inside one batch and saves nothing', () => {
    dataset = openTestDataset();

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_period', data: { ...samplePeriod, name: 'Winter' } },
          { op: 'create_period', data: { ...samplePeriod, name: 'WINTER' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'CONFLICT',
          message: 'A period named "WINTER" already exists.',
        },
      ],
    });
    expect(listPeriods(dataset.operations).items).toEqual([]);
  });

  it('checks name changes in request order so a deleted or renamed name can be reused', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations);
    createPeriod(dataset.operations, { ...samplePeriod, name: 'Spring 2026' });
    const first = readPeriod(dataset.operations, 'period_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [first.read_token],
        changes: [
          { op: 'delete_period', id: 'period_1' },
          { op: 'create_period', data: { ...samplePeriod, name: 'winter 2026' } },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'period_1' },
        { change_index: 1, id: 'period_3' },
      ],
    });
    expect(listPeriods(dataset.operations).items.map((period) => period.name)).toEqual([
      'Spring 2026',
      'winter 2026',
    ]);

    const spring = readPeriod(dataset.operations, 'period_2');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [spring.read_token],
        changes: [
          { op: 'update_period', id: 'period_2', data: { name: 'Autumn 2026' } },
          { op: 'create_period', data: { ...samplePeriod, name: 'Spring 2026' } },
        ],
      }),
    ).toMatchObject({ applied: true });
    expect(listPeriods(dataset.operations).items.map((period) => period.name)).toEqual([
      'Autumn 2026',
      'winter 2026',
      'Spring 2026',
    ]);
  });

  it('pages periods in ID order with the shared keyset cursor', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 5; index += 1) {
      createPeriod(dataset.operations, { ...samplePeriod, name: `Period ${index}` });
    }

    const first = listPeriods(dataset.operations, { limit: 2 });
    expect(periodIds(first.items)).toEqual(['period_1', 'period_2']);
    expect(first.next_cursor).toEqual(expect.any(String));
    expect(first.read_token).toEqual(expect.any(String));

    const second = listPeriods(dataset.operations, {
      limit: 2,
      cursor: first.next_cursor,
    });
    expect(periodIds(second.items)).toEqual(['period_3', 'period_4']);

    const third = listPeriods(dataset.operations, {
      limit: 2,
      cursor: second.next_cursor,
    });
    expect(periodIds(third.items)).toEqual(['period_5']);
    expect(third.next_cursor).toBeNull();
  });

  it('neither duplicates nor drops periods created mid-scroll', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 4; index += 1) {
      createPeriod(dataset.operations, { ...samplePeriod, name: `Period ${index}` });
    }

    const first = listPeriods(dataset.operations, { limit: 2 });
    expect(periodIds(first.items)).toEqual(['period_1', 'period_2']);

    createPeriod(dataset.operations, { ...samplePeriod, name: 'Inserted' });

    const second = listPeriods(dataset.operations, {
      limit: 2,
      cursor: first.next_cursor,
    });
    expect(periodIds(second.items)).toEqual(['period_3', 'period_4']);

    const third = listPeriods(dataset.operations, {
      limit: 2,
      cursor: second.next_cursor,
    });
    expect(periodIds(third.items)).toEqual(['period_5']);
    expect(third.next_cursor).toBeNull();
  });

  it('selects current and noncurrent periods against the injected local today', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    const period = (name: string, start: string, end: string) =>
      createPeriod(dataset!.operations, {
        ...samplePeriod,
        name,
        start_date: start,
        end_date: end,
      });

    period('Ended', '2026-09-01', '2026-10-31');
    period('Containing', '2026-11-01', '2026-12-15');
    period('Starts today', '2026-11-23', '2026-11-30');
    period('Ends today', '2026-11-20', '2026-11-23');
    period('Ended yesterday', '2026-11-01', '2026-11-22');
    period('Starts tomorrow', '2026-11-24', '2026-12-20');
    period('Future', '2027-01-01', '2027-02-01');

    expect(periodIds(listPeriods(dataset.operations, { current: true }).items)).toEqual([
      'period_2',
      'period_3',
      'period_4',
    ]);
    expect(periodIds(listPeriods(dataset.operations, { current: false }).items)).toEqual([
      'period_1',
      'period_5',
      'period_6',
      'period_7',
    ]);
  });

  it('filters by university marking and narrows combined filters', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    createPeriod(dataset.operations, {
      ...samplePeriod,
      name: 'Autumn semester',
      start_date: '2026-09-01',
      end_date: '2026-12-20',
      university: true,
    });
    createPeriod(dataset.operations, {
      ...samplePeriod,
      name: 'Autumn break',
      start_date: '2026-10-01',
      end_date: '2026-10-15',
      university: true,
    });
    createPeriod(dataset.operations, {
      ...samplePeriod,
      name: 'Autumn side project',
      start_date: '2026-09-15',
      end_date: '2026-12-01',
    });

    expect(periodIds(listPeriods(dataset.operations, { university: true }).items)).toEqual([
      'period_1',
      'period_2',
    ]);
    expect(periodIds(listPeriods(dataset.operations, { university: false }).items)).toEqual([
      'period_3',
    ]);
    expect(
      periodIds(listPeriods(dataset.operations, { query: 'autumn', university: true }).items),
    ).toEqual(['period_1', 'period_2']);
    expect(
      periodIds(
        listPeriods(dataset.operations, {
          query: 'autumn',
          university: true,
          current: true,
        }).items,
      ),
    ).toEqual(['period_1']);
    expect(
      periodIds(listPeriods(dataset.operations, { query: 'break', current: true }).items),
    ).toEqual([]);
  });

  it('matches period names case-insensitively by substring', () => {
    dataset = openTestDataset();
    createPeriod(dataset.operations, { ...samplePeriod, name: 'Winter 2026' });
    createPeriod(dataset.operations, { ...samplePeriod, name: 'Winter break' });
    createPeriod(dataset.operations, { ...samplePeriod, name: 'Summer 2026' });

    expect(periodIds(listPeriods(dataset.operations, { query: 'winter' }).items)).toEqual([
      'period_1',
      'period_2',
    ]);
    expect(periodIds(listPeriods(dataset.operations, { query: 'WINTER' }).items)).toEqual([
      'period_1',
      'period_2',
    ]);
    expect(periodIds(listPeriods(dataset.operations, { query: 'break' }).items)).toEqual([
      'period_2',
    ]);
    expect(listPeriods(dataset.operations, { query: 'missing' }).items).toEqual([]);
  });

  it('refuses another query\u2019s cursor with INVALID_CURSOR', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    createPeriod(dataset.operations, {
      ...samplePeriod,
      name: 'Winter',
      start_date: '2026-11-01',
      end_date: '2026-12-20',
    });
    createPeriod(dataset.operations, {
      ...samplePeriod,
      name: 'Spring',
      start_date: '2026-11-15',
      end_date: '2026-12-31',
      university: true,
    });

    const page = listPeriods(dataset.operations, { current: true, limit: 1 });
    expect(page.next_cursor).toEqual(expect.any(String));

    for (const request of [
      { current: false, cursor: page.next_cursor },
      { current: true, university: true, cursor: page.next_cursor },
      { query: 'winter', cursor: page.next_cursor },
      { cursor: page.next_cursor },
    ]) {
      expect(dataset.operations.listPeriods(request)).toMatchObject({
        error: { code: 'INVALID_CURSOR' },
      });
    }
    expect(dataset.operations.listPeriods({ cursor: 'junk' })).toMatchObject({
      error: { code: 'INVALID_CURSOR' },
    });
  });

  it('covers exactly the periods shown on the page with its read token', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 4; index += 1) {
      createPeriod(dataset.operations, { ...samplePeriod, name: `Period ${index}` });
    }

    const page = listPeriods(dataset.operations, { limit: 2, university: false });
    expect(periodIds(page.items)).toEqual(['period_1', 'period_2']);

    expect(
      dataset.operations.applyChanges({
        read_tokens: [page.read_token],
        changes: [{ op: 'update_period', id: 'period_3', data: { university: true } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the period before changing it.',
        },
      ],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [page.read_token],
        changes: [{ op: 'update_period', id: 'period_1', data: { university: true } }],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'period_1' }],
    });
    expect(readPeriod(dataset.operations, 'period_1').item.university).toBe(true);
    expect(readPeriod(dataset.operations, 'period_3').item.university).toBe(false);
  });

  it('validates the list request', () => {
    dataset = openTestDataset();

    expect(dataset.operations.listPeriods({ limit: 101 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listPeriods({ limit: 0 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listPeriods({ current: 'yes' })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listPeriods({ university: 1 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listPeriods({ name: 'Winter' })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('persists periods across a close and reopen', () => {
    dataset = openTestDataset();
    const dir = dataset.dir;
    createPeriod(dataset.operations);
    const read = readPeriod(dataset.operations, 'period_1');
    dataset.close();

    dataset = openTestDataset({ dir });
    expect(readPeriod(dataset.operations, 'period_1')).toMatchObject({
      item: { id: 'period_1', ...samplePeriod, commitments: [] },
    });
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_period', id: 'period_1', data: { university: true } }],
      }),
    ).toMatchObject({ applied: true });
  });

  it('shares the writer with goals in one atomic batch', () => {
    dataset = openTestDataset();
    const goal = {
      title: 'Ship the backend',
      specific: 'Build it.',
      measurable: 'It serves reads.',
      achievable: 'One month.',
      relevant: 'It unblocks the app.',
      target_timeframe: 'By February.',
    };

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_goal', ref: 'same', data: goal },
          { op: 'create_period', ref: 'same', data: samplePeriod },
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
    expect(dataset.operations.listGoals()).toMatchObject({ items: [] });
    expect(listPeriods(dataset.operations).items).toEqual([]);

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_goal', data: goal },
          { op: 'create_period', data: { ...samplePeriod, end_date: '2026-01-01' } },
        ],
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 1, code: 'VALIDATION_ERROR' }],
    });
    expect(dataset.operations.listGoals()).toMatchObject({ items: [] });
    expect(listPeriods(dataset.operations).items).toEqual([]);
  });

  it('marks every commitment state against current, ended, and future periods', () => {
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

    for (const state of ['planned', 'active', 'paused', 'completed', 'dropped']) {
      for (const periodId of ['period_1', 'period_2', 'period_3']) {
        expect(
          createLinkedCommitment(
            operations,
            {
              title: `${state} in ${periodId}`,
              type: 'course',
              state,
              ...(state === 'completed' || state === 'dropped'
                ? { finished_date: '2026-11-20' }
                : {}),
            },
            [periodId],
          ),
        ).toMatchObject({ applied: true });
      }
    }

    const noticesIn = (periodId: string) =>
      Object.fromEntries(
        readPeriod(operations, periodId).item.commitments.map((commitment) => [
          commitment.title,
          commitment.notice,
        ]),
      );

    expect(noticesIn('period_1')).toEqual({
      'planned in period_1': 'not_started',
      'active in period_1': null,
      'paused in period_1': null,
      'completed in period_1': null,
      'dropped in period_1': null,
    });
    expect(noticesIn('period_2')).toEqual({
      'planned in period_2': 'ended_leftover',
      'active in period_2': 'ended_leftover',
      'paused in period_2': 'ended_leftover',
      'completed in period_2': null,
      'dropped in period_2': null,
    });
    expect(noticesIn('period_3')).toEqual({
      'planned in period_3': null,
      'active in period_3': null,
      'paused in period_3': null,
      'completed in period_3': null,
      'dropped in period_3': null,
    });
  });

  it('recomputes notices from the clock without changing state or placement', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    const dir = dataset.dir;
    createPeriod(dataset.operations, {
      ...samplePeriod,
      name: 'Autumn',
      start_date: '2026-09-01',
      end_date: '2026-12-15',
    });
    createLinkedCommitment(dataset.operations, minimalCommitment, ['period_1']);

    expect(readPeriod(dataset.operations, 'period_1').item.commitments[0].notice).toBe(
      'not_started',
    );
    dataset.close();

    dataset = openTestDataset({ dir, today: fixedToday('2026-12-20') });
    expect(readPeriod(dataset.operations, 'period_1').item.commitments[0].notice).toBe(
      'ended_leftover',
    );
    const commitment = dataset.operations.getCommitment('commitment_1');
    if ('error' in commitment) throw new Error(commitment.error.message);
    expect(commitment.item).toMatchObject({
      state: 'planned',
      periods: [{ id: 'period_1', name: 'Autumn' }],
    });
  });

  it('carries credits on university-course references and totals each placement', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    const operations = dataset.operations;
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Semester',
      start_date: '2026-09-01',
      end_date: '2026-12-20',
      university: true,
    });
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Overlapping month',
      start_date: '2026-10-01',
      end_date: '2026-11-30',
      university: true,
    });
    createPeriod(operations, {
      ...samplePeriod,
      name: 'Personal plan',
      start_date: '2026-09-15',
      end_date: '2026-12-01',
    });

    const courses: Array<[Record<string, unknown>, string[]]> = [
      [
        {
          title: 'Completed course',
          type: 'university_course',
          state: 'completed',
          finished_date: '2026-11-20',
          credits: 350,
        },
        ['period_1', 'period_2', 'period_3'],
      ],
      [
        {
          title: 'Dropped course',
          type: 'university_course',
          state: 'dropped',
          finished_date: '2026-11-20',
          credits: 500,
        },
        ['period_1'],
      ],
      [
        { title: 'Zero-credit course', type: 'university_course', credits: 0 },
        ['period_1', 'period_2'],
      ],
      [
        { title: 'Unknown credits', type: 'university_course', state: 'active' },
        ['period_1', 'period_2'],
      ],
      [{ title: 'Not a university course', type: 'course' }, ['period_1', 'period_3']],
    ];
    for (const [data, placements] of courses) {
      expect(createLinkedCommitment(operations, data, placements)).toMatchObject({
        applied: true,
      });
    }

    const semester = readPeriod(operations, 'period_1');
    expect(semester.item.commitments).toEqual([
      {
        id: 'commitment_1',
        title: 'Completed course',
        type: 'university_course',
        notice: null,
        credits: 350,
      },
      {
        id: 'commitment_2',
        title: 'Dropped course',
        type: 'university_course',
        notice: null,
        credits: 500,
      },
      {
        id: 'commitment_3',
        title: 'Zero-credit course',
        type: 'university_course',
        notice: 'not_started',
        credits: 0,
      },
      {
        id: 'commitment_4',
        title: 'Unknown credits',
        type: 'university_course',
        notice: null,
        credits: null,
      },
      {
        id: 'commitment_5',
        title: 'Not a university course',
        type: 'course',
        notice: 'not_started',
      },
    ]);
    expect('credits' in semester.item.commitments[4]).toBe(false);
    expect(semester.item.university_totals).toEqual({ credits: 350, missing: 1 });

    expect(readPeriod(operations, 'period_2').item.university_totals).toEqual({
      credits: 350,
      missing: 1,
    });
    expect(readPeriod(operations, 'period_3').item).not.toHaveProperty('university_totals');

    const university = listPeriods(operations, { university: true });
    expect(periodIds(university.items)).toEqual(['period_1', 'period_2']);
    expect(university.university_grand_total).toEqual({ credits: 350, missing: 1 });

    expect(listPeriods(operations, { university: true, limit: 1 }).university_grand_total).toEqual({
      credits: 350,
      missing: 1,
    });
    expect(listPeriods(operations, {})).not.toHaveProperty('university_grand_total');
    expect(listPeriods(operations, { university: false })).not.toHaveProperty(
      'university_grand_total',
    );

    const course = operations.getCommitment('commitment_3');
    if ('error' in course) throw new Error(course.error.message);
    expect(
      operations.applyChanges({
        read_tokens: [course.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_3',
            data: { state: 'completed', finished_date: '2026-11-21', credits: 150 },
          },
        ],
      }),
    ).toMatchObject({ applied: true });

    expect(readPeriod(operations, 'period_1').item.university_totals).toEqual({
      credits: 500,
      missing: 1,
    });
    expect(listPeriods(operations, { university: true }).university_grand_total).toEqual({
      credits: 500,
      missing: 1,
    });
  });

  it('reports empty university totals for a university period with no courses', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    createPeriod(dataset.operations, { ...samplePeriod, university: true });

    expect(readPeriod(dataset.operations, 'period_1').item.university_totals).toEqual({
      credits: 0,
      missing: 0,
    });
    expect(listPeriods(dataset.operations, { university: true }).university_grand_total).toEqual({
      credits: 0,
      missing: 0,
    });
  });
});

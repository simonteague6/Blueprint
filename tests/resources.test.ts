import { afterEach, describe, expect, it } from 'vite-plus/test';
import { fixedToday } from '../src/shared/today.js';
import type { ListResourcesRequest } from '../src/operations/resources.js';
import type { Operations } from '../src/operations/types.js';
import { openTestDataset, type TestDataset } from './harness.js';
import { ids, listResources, readResource } from './helpers.js';

const today = fixedToday('2026-03-04');

function createResource(
  operations: Operations,
  data: Record<string, unknown> = { url: 'https://example.com/databases' },
  extra: Record<string, unknown> = {},
) {
  return operations.applyChanges({
    read_tokens: [],
    changes: [{ op: 'create_resource', data, ...extra }],
  });
}

const sampleEvaluation = {
  review_date: '2026-03-02',
  verdict: 'A good fit for the backend goal.',
  prerequisites: 'Basic SQL knowledge.',
  overlap: 'Some familiar SQL concepts.',
  cost_time: 'Free. About eight hours.',
  inspected: [
    { label: 'Course syllabus', url: 'https://example.com/databases/syllabus' },
    { label: 'Sample lesson', url: 'https://example.com/databases/lesson-1' },
  ],
  not_inspected: 'Exercises were not reviewed.',
  revisit: 'After the SQL refresher.',
};

describe('resource capture', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('creates a resource from a URL alone without prior reads', () => {
    dataset = openTestDataset({ today });

    expect(createResource(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'resource_1' }],
    });
    expect(readResource(dataset.operations, 'resource_1')).toEqual({
      item: {
        id: 'resource_1',
        title: null,
        url: 'https://example.com/databases',
        note: null,
        saved_date: '2026-03-04',
        latest_evaluation: null,
        commitments: [],
      },
      read_token: expect.any(String),
    });
  });

  it('records the saved date as the learner\u2019s local today and refuses a supplied one', () => {
    dataset = openTestDataset({ today });

    expect(
      createResource(dataset.operations, { title: 'Backfilled', saved_date: '2026-01-15' }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
    });
    expect(listResources(dataset.operations).items).toEqual([]);

    createResource(dataset.operations);
    expect(readResource(dataset.operations, 'resource_1').item.saved_date).toBe('2026-03-04');
  });

  it('stores titles trimmed and refuses a whitespace-only title', () => {
    dataset = openTestDataset({ today });

    expect(createResource(dataset.operations, { title: '  Database course  ' })).toMatchObject({
      applied: true,
    });
    expect(readResource(dataset.operations, 'resource_1').item.title).toBe('Database course');

    expect(createResource(dataset.operations, { title: '   ' })).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
    });
    expect(ids(listResources(dataset.operations).items)).toEqual(['resource_1']);
  });

  it('accepts a title alone, both fields, and an optional note', () => {
    dataset = openTestDataset({ today });

    expect(createResource(dataset.operations, { title: 'Database ideas' })).toMatchObject({
      applied: true,
    });
    expect(
      createResource(dataset.operations, {
        title: 'Introduction to databases',
        url: 'example.com/databases',
        note: 'Recommended in chat.',
      }),
    ).toMatchObject({ applied: true });

    expect(readResource(dataset.operations, 'resource_1').item).toMatchObject({
      title: 'Database ideas',
      url: null,
      note: null,
    });
    expect(readResource(dataset.operations, 'resource_2').item).toMatchObject({
      title: 'Introduction to databases',
      url: 'example.com/databases',
      note: 'Recommended in chat.',
    });
  });

  it('rejects a capture with neither title nor URL or with invalid fields', () => {
    dataset = openTestDataset({ today });

    const cases: Array<Record<string, unknown>> = [
      {},
      { title: null, url: null },
      { title: '' },
      { title: 'x'.repeat(201) },
      { title: 'Two\nlines' },
      { title: 'Two\rlines' },
      { url: '' },
      { url: `https://example.com/${'x'.repeat(2030)}` },
      { note: 'x'.repeat(281) },
      { note: 'Two\nlines' },
      { revision: 2 },
    ];

    for (const data of cases) {
      expect(createResource(dataset.operations, data)).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(listResources(dataset.operations).items).toEqual([]);
  });

  it('allows duplicate URLs as separate resources and never reuses IDs', () => {
    dataset = openTestDataset({ today });

    expect(createResource(dataset.operations)).toMatchObject({ applied: true });
    expect(createResource(dataset.operations)).toMatchObject({ applied: true });
    expect(
      ids(listResources(dataset.operations, { url: 'https://example.com/databases' }).items),
    ).toEqual(['resource_1', 'resource_2']);

    const read = readResource(dataset.operations, 'resource_1');
    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'delete_resource', id: 'resource_1' }],
      }),
    ).toEqual({ applied: true, results: [{ change_index: 0, id: 'resource_1' }] });

    expect(createResource(dataset.operations)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'resource_3' }],
    });
  });

  it('echoes a request-local ref and rejects duplicate refs', () => {
    dataset = openTestDataset({ today });

    expect(createResource(dataset.operations, undefined, { ref: 'new_resource' })).toEqual({
      applied: true,
      results: [{ change_index: 0, ref: 'new_resource', id: 'resource_1' }],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_resource', ref: 'same', data: { title: 'One' } },
          { op: 'create_resource', ref: 'same', data: { title: 'Two' } },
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
  });

  it('saves nothing when any change in the batch is invalid', () => {
    dataset = openTestDataset({ today });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_resource', data: { title: 'Valid' } },
          { op: 'create_resource', data: {} },
        ],
      }),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 1, code: 'VALIDATION_ERROR' }],
    });
    expect(listResources(dataset.operations).items).toEqual([]);
  });
});

describe('resource reads', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('returns compact summaries with the stored URL and evaluation presence', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database course', url: 'https://example.com/db' });
    createResource(dataset.operations, { title: 'Idea without a link' });

    expect(listResources(dataset.operations).items).toEqual([
      {
        id: 'resource_1',
        title: 'Database course',
        url: 'https://example.com/db',
        saved_date: '2026-03-04',
        evaluated: false,
      },
      {
        id: 'resource_2',
        title: 'Idea without a link',
        url: null,
        saved_date: '2026-03-04',
        evaluated: false,
      },
    ]);
  });

  it('finds titles case-insensitively by substring', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database systems' });
    createResource(dataset.operations, { title: 'Backendless reading' });
    createResource(dataset.operations, { url: 'https://example.com/databases' });

    expect(ids(listResources(dataset.operations, { query: 'data' }).items)).toEqual(['resource_1']);
    expect(ids(listResources(dataset.operations, { query: 'DATA' }).items)).toEqual(['resource_1']);
    expect(ids(listResources(dataset.operations, { query: 'endles' }).items)).toEqual([
      'resource_2',
    ]);
    expect(listResources(dataset.operations, { query: 'missing' }).items).toEqual([]);
  });

  it('filters by the exact stored URL without deduplicating', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations);
    createResource(dataset.operations);
    createResource(dataset.operations, { url: 'https://example.com/other' });
    createResource(dataset.operations, { url: 'HTTP://EXAMPLE.COM/DATABASES' });

    expect(
      ids(listResources(dataset.operations, { url: 'https://example.com/databases' }).items),
    ).toEqual(['resource_1', 'resource_2']);
    expect(listResources(dataset.operations, { url: 'example.com/databases' }).items).toEqual([]);
  });

  it('filters resources by evaluation presence', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Evaluated' });
    createResource(dataset.operations, { title: 'Unevaluated' });
    const read = readResource(dataset.operations, 'resource_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_resource',
            id: 'resource_1',
            data: { latest_evaluation: sampleEvaluation },
          },
        ],
      }),
    ).toMatchObject({ applied: true });

    expect(ids(listResources(dataset.operations, { evaluated: true }).items)).toEqual([
      'resource_1',
    ]);
    expect(ids(listResources(dataset.operations, { evaluated: false }).items)).toEqual([
      'resource_2',
    ]);
    expect(ids(listResources(dataset.operations).items)).toEqual(['resource_1', 'resource_2']);
  });

  it('pages resources in ID order with the shared keyset cursor', () => {
    dataset = openTestDataset({ today });
    for (let index = 1; index <= 5; index += 1) createResource(dataset.operations);

    const first = listResources(dataset.operations, { limit: 2 });
    expect(ids(first.items)).toEqual(['resource_1', 'resource_2']);
    expect(first.next_cursor).toEqual(expect.any(String));
    expect(first.read_token).toEqual(expect.any(String));

    const second = listResources(dataset.operations, { limit: 2, cursor: first.next_cursor! });
    expect(ids(second.items)).toEqual(['resource_3', 'resource_4']);

    const third = listResources(dataset.operations, { limit: 2, cursor: second.next_cursor! });
    expect(ids(third.items)).toEqual(['resource_5']);
    expect(third.next_cursor).toBeNull();
  });

  it('neither duplicates nor drops resources created mid-scroll', () => {
    dataset = openTestDataset({ today });
    for (let index = 1; index <= 4; index += 1) createResource(dataset.operations);

    const first = listResources(dataset.operations, { limit: 2 });
    expect(ids(first.items)).toEqual(['resource_1', 'resource_2']);

    createResource(dataset.operations);

    const second = listResources(dataset.operations, { limit: 2, cursor: first.next_cursor! });
    expect(ids(second.items)).toEqual(['resource_3', 'resource_4']);

    const third = listResources(dataset.operations, { limit: 2, cursor: second.next_cursor! });
    expect(ids(third.items)).toEqual(['resource_5']);
    expect(third.next_cursor).toBeNull();
  });

  it('refuses a cursor from another resource query with INVALID_CURSOR', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database systems' });
    createResource(dataset.operations, { title: 'Database reading' });
    createResource(dataset.operations, { title: 'Frontend polish' });

    const database = listResources(dataset.operations, { query: 'database', limit: 1 });
    expect(database.next_cursor).toEqual(expect.any(String));

    expect(
      dataset.operations.listResources({ query: 'frontend', cursor: database.next_cursor! }),
    ).toMatchObject({ error: { code: 'INVALID_CURSOR' } });
    expect(
      dataset.operations.listResources({ evaluated: false, cursor: database.next_cursor! }),
    ).toMatchObject({ error: { code: 'INVALID_CURSOR' } });
    expect(dataset.operations.listResources({ cursor: 'junk' })).toMatchObject({
      error: { code: 'INVALID_CURSOR' },
    });
  });

  it('covers exactly the resources shown on the page with its read token', () => {
    dataset = openTestDataset({ today });
    for (let index = 1; index <= 4; index += 1) createResource(dataset.operations);

    const page = listResources(dataset.operations, { limit: 2 });
    expect(ids(page.items)).toEqual(['resource_1', 'resource_2']);

    expect(
      dataset.operations.applyChanges({
        read_tokens: [page.read_token],
        changes: [{ op: 'update_resource', id: 'resource_3', data: { note: 'Unseen' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the resource before changing it.',
        },
      ],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [page.read_token],
        changes: [{ op: 'update_resource', id: 'resource_1', data: { note: 'Seen' } }],
      }),
    ).toMatchObject({ applied: true });
    expect(readResource(dataset.operations, 'resource_1').item.note).toBe('Seen');
    expect(readResource(dataset.operations, 'resource_3').item.note).toBeNull();
  });

  it('validates the list request', () => {
    dataset = openTestDataset({ today });

    expect(dataset.operations.listResources({ limit: 101 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dataset.operations.listResources({ limit: 0 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(
      dataset.operations.listResources({ evaluated: 'yes' } as unknown as ListResourcesRequest),
    ).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(
      dataset.operations.listResources({ state: 'active' } as unknown as ListResourcesRequest),
    ).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('returns NOT_FOUND for a missing or malformed resource ID', () => {
    dataset = openTestDataset({ today });

    expect(dataset.operations.getResource('resource_99')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' },
    });
    expect(dataset.operations.getResource('goal_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' },
    });
  });
});

describe('resource updates and evaluations', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  function update(
    operations: Operations,
    data: Record<string, unknown>,
    ids: string[] = ['resource_1'],
  ) {
    const read = readResource(operations, ids[0]);
    return operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_resource', id: ids[0], data }],
    });
  }

  it('updates only the supplied fields and keeps the permanent ID', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, {
      title: 'Database course',
      url: 'https://example.com/db',
      note: 'Saved in chat.',
    });

    expect(update(dataset.operations, { title: 'Renamed course' })).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'resource_1' }],
    });
    expect(readResource(dataset.operations, 'resource_1').item).toEqual({
      id: 'resource_1',
      title: 'Renamed course',
      url: 'https://example.com/db',
      note: 'Saved in chat.',
      saved_date: '2026-03-04',
      latest_evaluation: null,
      commitments: [],
    });
  });

  it('corrects the saved date through an ordinary update', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations);

    expect(update(dataset.operations, { saved_date: '2026-02-14' })).toMatchObject({
      applied: true,
    });
    expect(readResource(dataset.operations, 'resource_1').item.saved_date).toBe('2026-02-14');
  });

  it('clears optional fields and never allows title and URL to both be absent', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, {
      title: 'Database course',
      url: 'https://example.com/db',
      note: 'Saved in chat.',
    });

    expect(update(dataset.operations, { title: null, note: null, url: null })).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
    });

    expect(update(dataset.operations, { note: null, title: null })).toMatchObject({
      applied: true,
    });
    expect(readResource(dataset.operations, 'resource_1').item).toMatchObject({
      title: null,
      url: 'https://example.com/db',
      note: null,
    });
    expect(update(dataset.operations, { url: null })).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
    });
  });

  it('requires current read evidence and bounces a stale token', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations);
    const read = readResource(dataset.operations, 'resource_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'update_resource', id: 'resource_1', data: { note: 'No read' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the resource before changing it.',
        },
      ],
    });

    dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'update_resource', id: 'resource_1', data: { note: 'First' } }],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_resource', id: 'resource_1', data: { note: 'Second' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The resource changed since it was read. Read it again before retrying.',
        },
      ],
    });
    expect(readResource(dataset.operations, 'resource_1').item.note).toBe('First');
  });

  it('replaces the whole latest evaluation and reads it back', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database course' });

    expect(update(dataset.operations, { latest_evaluation: sampleEvaluation })).toMatchObject({
      applied: true,
    });
    expect(readResource(dataset.operations, 'resource_1').item.latest_evaluation).toEqual(
      sampleEvaluation,
    );
    expect(ids(listResources(dataset.operations, { evaluated: true }).items)).toEqual([
      'resource_1',
    ]);
  });

  it('omitting the evaluation preserves it and null removes only the evaluation', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database course' });
    const read = readResource(dataset.operations, 'resource_1');

    dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [
        {
          op: 'update_resource',
          id: 'resource_1',
          data: { latest_evaluation: sampleEvaluation },
        },
      ],
    });

    expect(update(dataset.operations, { note: 'Still evaluated.' })).toMatchObject({
      applied: true,
    });
    expect(readResource(dataset.operations, 'resource_1').item.latest_evaluation).toEqual(
      sampleEvaluation,
    );

    expect(update(dataset.operations, { latest_evaluation: null })).toMatchObject({
      applied: true,
    });
    expect(readResource(dataset.operations, 'resource_1').item).toMatchObject({
      title: 'Database course',
      note: 'Still evaluated.',
      latest_evaluation: null,
    });
  });

  it('ticks the owning resource when an evaluation is replaced or removed', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database course' });
    const beforeEvaluation = readResource(dataset.operations, 'resource_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [beforeEvaluation.read_token],
        changes: [
          {
            op: 'update_resource',
            id: 'resource_1',
            data: { latest_evaluation: sampleEvaluation },
          },
        ],
      }),
    ).toMatchObject({ applied: true });

    const staleAfterReplace = dataset.operations.applyChanges({
      read_tokens: [beforeEvaluation.read_token],
      changes: [{ op: 'update_resource', id: 'resource_1', data: { note: 'Stale' } }],
    });
    expect(staleAfterReplace).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'STALE_READ' }],
    });

    const afterReplace = readResource(dataset.operations, 'resource_1');
    const staleAfterRemove = (() => {
      dataset.operations.applyChanges({
        read_tokens: [afterReplace.read_token],
        changes: [{ op: 'update_resource', id: 'resource_1', data: { latest_evaluation: null } }],
      });
      return dataset.operations.applyChanges({
        read_tokens: [afterReplace.read_token],
        changes: [{ op: 'update_resource', id: 'resource_1', data: { note: 'Stale again' } }],
      });
    })();
    expect(staleAfterRemove).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'STALE_READ' }],
    });
  });

  it('accepts an evaluation on creation in the same write', () => {
    dataset = openTestDataset({ today });

    expect(
      createResource(dataset.operations, {
        title: 'Database course',
        latest_evaluation: sampleEvaluation,
      }),
    ).toMatchObject({ applied: true });
    expect(readResource(dataset.operations, 'resource_1').item.latest_evaluation).toEqual(
      sampleEvaluation,
    );
  });

  it('rejects malformed evaluations with VALIDATION_ERROR and saves nothing', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database course' });
    const read = readResource(dataset.operations, 'resource_1');
    const without = (field: keyof typeof sampleEvaluation) => {
      const data: Record<string, unknown> = { ...sampleEvaluation };
      delete data[field];
      return data;
    };

    const cases: Array<Record<string, unknown> | null> = [
      { ...sampleEvaluation, review_date: '21-11-2026' },
      { ...sampleEvaluation, review_date: '2026-99-99' },
      without('review_date'),
      without('verdict'),
      without('prerequisites'),
      without('overlap'),
      without('cost_time'),
      without('inspected'),
      without('not_inspected'),
      { ...sampleEvaluation, verdict: 'x'.repeat(281) },
      { ...sampleEvaluation, prerequisites: 'x'.repeat(281) },
      { ...sampleEvaluation, overlap: 'x'.repeat(281) },
      { ...sampleEvaluation, cost_time: 'x'.repeat(281) },
      { ...sampleEvaluation, not_inspected: 'x'.repeat(281) },
      { ...sampleEvaluation, verdict: 'Two\nlines' },
      { ...sampleEvaluation, verdict: 'A good fit 🎉' },
      { ...sampleEvaluation, prerequisites: 'Python — basics' },
      { ...sampleEvaluation, overlap: 'Some overlap; some new' },
      { ...sampleEvaluation, cost_time: 'Free 😀' },
      { ...sampleEvaluation, not_inspected: 'Exercises; notes' },
      { ...sampleEvaluation, revisit: 'x'.repeat(281) },
      { ...sampleEvaluation, revisit: 'Two\rlines' },
      { ...sampleEvaluation, revisit: 'Later 🎉' },
      { ...sampleEvaluation, inspected: [{ label: '', url: 'https://example.com' }] },
      { ...sampleEvaluation, inspected: [{ label: 'Course 🎉', url: 'https://example.com' }] },
      {
        ...sampleEvaluation,
        inspected: [{ label: 'Course — overview', url: 'https://example.com' }],
      },
      {
        ...sampleEvaluation,
        inspected: [{ label: 'Course; overview', url: 'https://example.com' }],
      },
      { ...sampleEvaluation, inspected: [{ label: 'x'.repeat(201), url: 'https://example.com' }] },
      { ...sampleEvaluation, inspected: [{ label: 'Two\nlines', url: 'https://example.com' }] },
      { ...sampleEvaluation, inspected: [{ label: 'Label', url: '' }] },
      {
        ...sampleEvaluation,
        inspected: [{ label: 'Label', url: `https://example.com/${'x'.repeat(2030)}` }],
      },
      {
        ...sampleEvaluation,
        inspected: [{ label: 'Label', url: 'https://example.com', extra: true }],
      },
      { ...sampleEvaluation, inspected: 'Syllabus' },
      {
        ...sampleEvaluation,
        inspected: Array.from({ length: 6 }, (_, index) => ({
          label: `Page ${index}`,
          url: `https://example.com/${index}`,
        })),
      },
      { ...sampleEvaluation, verdict_extra: 'Unsupported' },
      { ...sampleEvaluation, review_date: null },
    ];

    for (const evaluation of cases) {
      expect(
        dataset.operations.applyChanges({
          read_tokens: [read.read_token],
          changes: [
            { op: 'update_resource', id: 'resource_1', data: { latest_evaluation: evaluation } },
          ],
        }),
      ).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
    expect(readResource(dataset.operations, 'resource_1').item.latest_evaluation).toBeNull();
  });

  it('accepts five inspected pairs and an absent revisit', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database course' });
    const evaluation = {
      ...sampleEvaluation,
      inspected: Array.from({ length: 5 }, (_, index) => ({
        label: `Page ${index}`,
        url: `https://example.com/${index}`,
      })),
      revisit: undefined,
    };

    expect(update(dataset.operations, { latest_evaluation: evaluation })).toMatchObject({
      applied: true,
    });
    expect(readResource(dataset.operations, 'resource_1').item.latest_evaluation).toEqual({
      ...evaluation,
      revisit: null,
    });

    expect(
      update(dataset.operations, {
        latest_evaluation: { ...sampleEvaluation, inspected: [] },
      }),
    ).toMatchObject({ applied: true });
    expect(readResource(dataset.operations, 'resource_1').item.latest_evaluation).toMatchObject({
      inspected: [],
    });
  });

  it('accepts plain check marks and sections at the length bound', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database course' });
    const evaluation = {
      ...sampleEvaluation,
      verdict: 'v'.repeat(280),
      prerequisites: 'Python ✓ · linear algebra (in progress) · PyTorch unreported',
      inspected: [{ label: 'Course ✓ overview', url: 'https://example.com/overview' }],
    };

    expect(update(dataset.operations, { latest_evaluation: evaluation })).toMatchObject({
      applied: true,
    });
    expect(readResource(dataset.operations, 'resource_1').item.latest_evaluation).toEqual(
      evaluation,
    );
  });

  it('stores inspected labels trimmed', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, { title: 'Database course' });
    const evaluation = {
      ...sampleEvaluation,
      inspected: [{ label: '  Course syllabus  ', url: 'https://example.com/syllabus' }],
    };

    expect(update(dataset.operations, { latest_evaluation: evaluation })).toMatchObject({
      applied: true,
    });
    expect(
      readResource(dataset.operations, 'resource_1').item.latest_evaluation?.inspected,
    ).toEqual([{ label: 'Course syllabus', url: 'https://example.com/syllabus' }]);
  });

  it('returns NOT_FOUND when updating or deleting a resource that is gone', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations);
    const read = readResource(dataset.operations, 'resource_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [
          { op: 'delete_resource', id: 'resource_1' },
          { op: 'update_resource', id: 'resource_1', data: { note: 'After delete' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [{ change_index: 1, code: 'NOT_FOUND', message: 'This resource no longer exists.' }],
    });
    expect(readResource(dataset.operations, 'resource_1').item.id).toBe('resource_1');
  });

  it('deletes the resource and its evaluation in one write', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations, {
      title: 'Database course',
      latest_evaluation: sampleEvaluation,
    });
    expect(ids(listResources(dataset.operations, { evaluated: true }).items)).toEqual([
      'resource_1',
    ]);
    const read = readResource(dataset.operations, 'resource_1');

    expect(
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'delete_resource', id: 'resource_1' }],
      }),
    ).toEqual({ applied: true, results: [{ change_index: 0, id: 'resource_1' }] });

    expect(dataset.operations.getResource('resource_1')).toEqual({
      error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' },
    });
    expect(listResources(dataset.operations).items).toEqual([]);
    expect(listResources(dataset.operations, { evaluated: true }).items).toEqual([]);
  });

  it('requires read evidence to delete a resource', () => {
    dataset = openTestDataset({ today });
    createResource(dataset.operations);

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'delete_resource', id: 'resource_1' }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the resource before changing it.',
        },
      ],
    });
    expect(readResource(dataset.operations, 'resource_1').item.id).toBe('resource_1');
  });

  it('keeps resource and goal changes in one atomic batch', () => {
    dataset = openTestDataset({ today });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_resource', data: { url: 'https://example.com/db' } },
          {
            op: 'create_goal',
            data: {
              title: 'Ship the backend',
              specific: 'Build it.',
              measurable: 'It serves reads.',
              achievable: 'One month.',
              relevant: 'Unblocks the app.',
              target_timeframe: 'February.',
            },
          },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'resource_1' },
        { change_index: 1, id: 'goal_1' },
      ],
    });
  });
});

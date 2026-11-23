import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../src/operations/types.js';
import { openTestDataset, type TestDataset } from './harness.js';

/** Year zero is not a calendar year; every date-accepting path must refuse it. */
const invalidDate = '0000-01-01';

const evaluation = {
  review_date: '2026-03-02',
  verdict: 'Useful',
  prerequisites: 'None',
  overlap: 'None',
  cost_time: 'A weekend',
  inspected: [{ label: 'Syllabus', url: 'https://example.com/syllabus' }],
  not_inspected: 'Exercises',
  revisit: null,
};

function createRecord(operations: Operations, op: string, data: Record<string, unknown>): string {
  const result = operations.applyChanges({ read_tokens: [], changes: [{ op, data }] });
  if (!result.applied) throw new Error(JSON.stringify(result.errors));
  return result.results[0].id;
}

function readToken(read: { read_token: string } | { error: unknown }): string {
  if ('error' in read) throw new Error('The read failed.');
  return read.read_token;
}

describe('calendar dates', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('rejects the same impossible date on every accepting path', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const commitmentId = createRecord(operations, 'create_commitment', {
      title: 'Course',
      type: 'course',
    });
    const periodId = createRecord(operations, 'create_period', {
      name: 'Term',
      start_date: '2026-01-01',
      end_date: '2026-06-30',
    });
    const resourceId = createRecord(operations, 'create_resource', {
      title: 'Book',
      saved_date: '2026-01-02',
    });

    const commitmentToken = readToken(operations.getCommitment(commitmentId));
    const periodToken = readToken(operations.getPeriod(periodId));
    const resourceToken = readToken(operations.getResource(resourceId));

    const cases: Array<{ path: string; readTokens: string[]; changes: unknown[] }> = [
      {
        path: 'create_commitment started_date',
        readTokens: [],
        changes: [
          {
            op: 'create_commitment',
            data: { title: 'New course', type: 'course', started_date: invalidDate },
          },
        ],
      },
      {
        path: 'create_commitment finished_date',
        readTokens: [],
        changes: [
          {
            op: 'create_commitment',
            data: {
              title: 'New course',
              type: 'course',
              state: 'completed',
              finished_date: invalidDate,
            },
          },
        ],
      },
      {
        path: 'update_commitment started_date',
        readTokens: [commitmentToken],
        changes: [
          { op: 'update_commitment', id: commitmentId, data: { started_date: invalidDate } },
        ],
      },
      {
        path: 'update_commitment finished_date',
        readTokens: [commitmentToken],
        changes: [
          {
            op: 'update_commitment',
            id: commitmentId,
            data: { state: 'completed', finished_date: invalidDate },
          },
        ],
      },
      {
        path: 'create_period start_date',
        readTokens: [],
        changes: [
          {
            op: 'create_period',
            data: { name: 'First term', start_date: invalidDate, end_date: '2026-06-30' },
          },
        ],
      },
      {
        path: 'create_period end_date',
        readTokens: [],
        changes: [
          {
            op: 'create_period',
            data: { name: 'Second term', start_date: '2026-01-01', end_date: invalidDate },
          },
        ],
      },
      {
        path: 'update_period start_date',
        readTokens: [periodToken],
        changes: [{ op: 'update_period', id: periodId, data: { start_date: invalidDate } }],
      },
      {
        path: 'update_period end_date',
        readTokens: [periodToken],
        changes: [{ op: 'update_period', id: periodId, data: { end_date: invalidDate } }],
      },
      {
        path: 'create_resource saved_date',
        readTokens: [],
        changes: [{ op: 'create_resource', data: { title: 'New book', saved_date: invalidDate } }],
      },
      {
        path: 'update_resource saved_date',
        readTokens: [resourceToken],
        changes: [{ op: 'update_resource', id: resourceId, data: { saved_date: invalidDate } }],
      },
      {
        path: 'create_resource review_date',
        readTokens: [],
        changes: [
          {
            op: 'create_resource',
            data: {
              title: 'New book',
              latest_evaluation: { ...evaluation, review_date: invalidDate },
            },
          },
        ],
      },
      {
        path: 'update_resource review_date',
        readTokens: [resourceToken],
        changes: [
          {
            op: 'update_resource',
            id: resourceId,
            data: { latest_evaluation: { ...evaluation, review_date: invalidDate } },
          },
        ],
      },
    ];

    for (const { path, readTokens, changes } of cases) {
      const result = operations.applyChanges({ read_tokens: readTokens, changes });
      expect(result, path).toMatchObject({
        applied: false,
        errors: [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      });
    }
  });
});

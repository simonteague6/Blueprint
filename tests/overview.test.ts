import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../src/operations/types.js';
import { fixedToday } from '../src/shared/today.js';
import { openTestDataset, type TestDataset } from './harness.js';

function readOverview(operations: Operations) {
  const result = operations.getOverview({});
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

const goalData = (title: string) => ({
  title,
  specific: 'Specific outcome.',
  measurable: 'Measured by tests.',
  achievable: 'One month of work.',
  relevant: 'It unblocks the app.',
  target_timeframe: 'By next month.',
});

function createCommitment(
  operations: Operations,
  data: Record<string, unknown>,
  placementIds: string[] = [],
) {
  const readTokens = placementIds.map((id) => {
    const result = operations.getPeriod(id);
    if ('error' in result) throw new Error(result.error.message);
    return result.read_token;
  });
  return operations.applyChanges({
    read_tokens: readTokens,
    changes: [
      {
        op: 'create_commitment',
        data: { ...data, ...(placementIds.length === 0 ? {} : { period_ids: placementIds }) },
      },
    ],
  });
}

describe('overview', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('returns the bounded orientation shape on an empty dataset', () => {
    dataset = openTestDataset();

    expect(readOverview(dataset.operations)).toEqual({
      item: {
        career_direction: null,
        goals: { total: 0, items: [] },
        active_commitments: { total: 0, items: [] },
        commitment_counts: { planned: 0, active: 0, paused: 0, completed: 0, dropped: 0 },
        periods: { total: 0, current: { total: 0, items: [] }, notice_count: 0 },
        knowledge: { total_topics: 0, total_roots: 0, roots: [] },
        resources: { total: 0, evaluated: 0 },
      },
      read_token: expect.any(String),
    });
  });

  it('rejects fields outside the empty request', () => {
    dataset = openTestDataset();

    expect(dataset.operations.getOverview({ limit: 10 })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('shows the career direction and its token covers the singleton even when unset', () => {
    dataset = openTestDataset();

    const overview = readOverview(dataset.operations);
    expect(overview.item.career_direction).toBeNull();

    expect(
      dataset.operations.applyChanges({
        read_tokens: [overview.read_token],
        changes: [
          { op: 'set_career_direction', data: { text: 'Backend and systems engineering.' } },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'career_direction' }],
    });
    expect(readOverview(dataset.operations).item.career_direction).toBe(
      'Backend and systems engineering.',
    );
  });

  it('caps goal references at ten, reports the total, and covers only shown goals', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 12; index += 1) {
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [{ op: 'create_goal', data: goalData(`Goal ${index}`) }],
      });
    }

    const overview = readOverview(dataset.operations);
    expect(overview.item.goals.total).toBe(12);
    expect(overview.item.goals.items).toEqual(
      Array.from({ length: 10 }, (_, index) => ({
        id: `goal_${index + 1}`,
        title: `Goal ${index + 1}`,
      })),
    );

    expect(
      dataset.operations.applyChanges({
        read_tokens: [overview.read_token],
        changes: [{ op: 'update_goal', id: 'goal_11', data: { title: 'Unseen goal' } }],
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
        read_tokens: [overview.read_token],
        changes: [{ op: 'update_goal', id: 'goal_1', data: { title: 'Renamed goal' } }],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'goal_1' }],
    });

    expect(
      dataset.operations.applyChanges({
        read_tokens: [overview.read_token],
        changes: [{ op: 'update_goal', id: 'goal_1', data: { title: 'Renamed again' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The goal changed since it was read. Read it again before retrying.',
        },
      ],
    });
  });

  it('counts every state, caps active summaries at ten, and covers only shown commitments', () => {
    dataset = openTestDataset();
    for (let index = 1; index <= 12; index += 1) {
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          {
            op: 'create_commitment',
            data: { title: `Active ${index}`, type: 'course', state: 'active' },
          },
        ],
      });
    }
    for (const state of ['planned', 'paused', 'completed', 'dropped']) {
      dataset.operations.applyChanges({
        read_tokens: [],
        changes: [
          {
            op: 'create_commitment',
            data: {
              title: state,
              type: 'course',
              state,
              ...(state === 'completed' || state === 'dropped'
                ? { finished_date: '2026-11-20' }
                : {}),
            },
          },
        ],
      });
    }

    const overview = readOverview(dataset.operations);
    expect(overview.item.commitment_counts).toEqual({
      planned: 1,
      active: 12,
      paused: 1,
      completed: 1,
      dropped: 1,
    });
    expect(overview.item.active_commitments.total).toBe(12);
    expect(overview.item.active_commitments.items).toEqual(
      Array.from({ length: 10 }, (_, index) => ({
        id: `commitment_${index + 1}`,
        title: `Active ${index + 1}`,
        type: 'course',
        state: 'active',
      })),
    );

    expect(
      dataset.operations.applyChanges({
        read_tokens: [overview.read_token],
        changes: [
          { op: 'update_commitment', id: 'commitment_11', data: { resume_note: 'Unseen.' } },
        ],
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
        read_tokens: [overview.read_token],
        changes: [
          { op: 'update_commitment', id: 'commitment_13', data: { resume_note: 'Counted.' } },
        ],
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
        read_tokens: [overview.read_token],
        changes: [
          { op: 'update_commitment', id: 'commitment_1', data: { resume_note: 'Chapter 3.' } },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'commitment_1' }],
    });
  });

  it('keeps all-period totals while capping current periods at ten and covering only shown ones', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    const makePeriod = (name: string, start: string, end: string) =>
      dataset!.operations.applyChanges({
        read_tokens: [],
        changes: [
          {
            op: 'create_period',
            data: { name, start_date: start, end_date: end, university: false },
          },
        ],
      });

    for (let index = 1; index <= 11; index += 1) {
      makePeriod(`Current ${index}`, '2026-11-01', '2026-12-15');
    }
    makePeriod('Ended', '2026-09-01', '2026-10-31');
    makePeriod('Future', '2027-01-01', '2027-02-01');

    const overview = readOverview(dataset.operations);
    expect(overview.item.periods.total).toBe(13);
    expect(overview.item.periods.current).toEqual({
      total: 11,
      items: Array.from({ length: 10 }, (_, index) => ({
        id: `period_${index + 1}`,
        name: `Current ${index + 1}`,
      })),
    });

    for (const id of ['period_11', 'period_12']) {
      expect(
        dataset.operations.applyChanges({
          read_tokens: [overview.read_token],
          changes: [{ op: 'update_period', id, data: { university: true } }],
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
    }

    expect(
      dataset.operations.applyChanges({
        read_tokens: [overview.read_token],
        changes: [{ op: 'update_period', id: 'period_1', data: { university: true } }],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'period_1' }],
    });
  });

  it('counts every plan notice exactly as period reads do, once per placement', () => {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    const operations = dataset.operations;
    for (let index = 1; index <= 11; index += 1) {
      operations.applyChanges({
        read_tokens: [],
        changes: [
          {
            op: 'create_period',
            data: {
              name: `Current ${index}`,
              start_date: '2026-11-01',
              end_date: '2026-12-15',
              university: false,
            },
          },
        ],
      });
    }
    for (const [name, start, end] of [
      ['Ended', '2026-09-01', '2026-10-31'],
      ['Future', '2027-01-01', '2027-02-01'],
    ]) {
      operations.applyChanges({
        read_tokens: [],
        changes: [
          {
            op: 'create_period',
            data: { name, start_date: start, end_date: end, university: false },
          },
        ],
      });
    }

    const finished = { finished_date: '2026-11-20' };
    const placements: Array<[Record<string, unknown>, string[]]> = [
      [{ title: 'Planned in both current periods', type: 'course' }, ['period_1', 'period_2']],
      [{ title: 'Active in current', type: 'course', state: 'active' }, ['period_1']],
      [{ title: 'Paused in current', type: 'course', state: 'paused' }, ['period_1']],
      [
        { title: 'Completed in current', type: 'course', state: 'completed', ...finished },
        ['period_1'],
      ],
      [
        { title: 'Dropped in current', type: 'course', state: 'dropped', ...finished },
        ['period_1'],
      ],
      [{ title: 'Planned beyond the cap', type: 'course' }, ['period_11']],
      [{ title: 'Planned in ended', type: 'course' }, ['period_12']],
      [{ title: 'Active in ended', type: 'course', state: 'active' }, ['period_12']],
      [{ title: 'Paused in ended', type: 'course', state: 'paused' }, ['period_12']],
      [
        { title: 'Completed in ended', type: 'course', state: 'completed', ...finished },
        ['period_12'],
      ],
      [{ title: 'Dropped in ended', type: 'course', state: 'dropped', ...finished }, ['period_12']],
      [{ title: 'Planned in future', type: 'course' }, ['period_13']],
    ];
    for (const [data, periodIds] of placements) {
      expect(createCommitment(operations, data, periodIds)).toMatchObject({ applied: true });
    }

    const allPeriods = operations.listPeriods({});
    if ('error' in allPeriods) throw new Error(allPeriods.error.message);
    const noticesInPeriodReads = allPeriods.items.reduce((total, period) => {
      const read = operations.getPeriod(period.id);
      if ('error' in read) throw new Error(read.error.message);
      return total + read.item.commitments.filter((item) => item.notice !== null).length;
    }, 0);

    // Three current-period placements plus three ended-period leftovers; completed
    // and dropped never count, and the future period has no notice yet.
    expect(noticesInPeriodReads).toBe(6);
    expect(readOverview(operations).item.periods.notice_count).toBe(noticesInPeriodReads);
  });

  it('caps knowledge roots at ten, totals every topic, and covers only shown roots', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;
    for (let index = 1; index <= 12; index += 1) {
      operations.applyChanges({
        read_tokens: [],
        changes: [
          {
            op: 'create_topic',
            data: {
              name: `Root ${index}`,
              ...(index === 1 ? { proficiency: 'intermediate' } : {}),
            },
          },
        ],
      });
    }
    for (let index = 1; index <= 3; index += 1) {
      const parent = operations.getTopic('topic_1');
      if ('error' in parent) throw new Error(parent.error.message);
      operations.applyChanges({
        read_tokens: [parent.read_token],
        changes: [{ op: 'create_topic', data: { name: `Child ${index}`, parent_id: 'topic_1' } }],
      });
    }

    const overview = readOverview(operations);
    expect(overview.item.knowledge.total_topics).toBe(15);
    expect(overview.item.knowledge.total_roots).toBe(12);
    expect(overview.item.knowledge.roots).toEqual(
      Array.from({ length: 10 }, (_, index) => ({
        id: `topic_${index + 1}`,
        name: `Root ${index + 1}`,
        proficiency: index === 0 ? 'intermediate' : null,
      })),
    );

    for (const id of ['topic_11', 'topic_13']) {
      expect(
        operations.applyChanges({
          read_tokens: [overview.read_token],
          changes: [{ op: 'update_topic', id, data: { proficiency: 'advanced' } }],
        }),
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
    }

    expect(
      operations.applyChanges({
        read_tokens: [overview.read_token],
        changes: [{ op: 'update_topic', id: 'topic_1', data: { proficiency: 'advanced' } }],
      }),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'topic_1' }],
    });
  });

  it('reports resource totals without covering resources or evaluations', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;
    operations.applyChanges({
      read_tokens: [],
      changes: [
        {
          op: 'create_resource',
          data: {
            title: 'Databases course',
            url: 'https://example.com/databases',
            latest_evaluation: {
              review_date: '2026-11-21',
              verdict: 'A good fit.',
              prerequisites: 'Basic SQL.',
              overlap: 'Some familiarity.',
              cost_time: 'Free, eight hours.',
              inspected: [],
              not_inspected: 'Exercises.',
            },
          },
        },
      ],
    });
    operations.applyChanges({
      read_tokens: [],
      changes: [{ op: 'create_resource', data: { title: 'Second resource' } }],
    });
    operations.applyChanges({
      read_tokens: [],
      changes: [{ op: 'create_resource', data: { url: 'https://example.com/third' } }],
    });

    const overview = readOverview(operations);
    expect(overview.item.resources).toEqual({ total: 3, evaluated: 1 });

    expect(
      operations.applyChanges({
        read_tokens: [overview.read_token],
        changes: [{ op: 'update_resource', id: 'resource_1', data: { note: 'Unseen.' } }],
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
  });
});

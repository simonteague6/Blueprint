import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { ListCommitmentsRequest } from '../src/operations/commitments.js';
import type { Operations } from '../src/operations/types.js';
import { fixedToday } from '../src/shared/today.js';
import { openTestDataset, type TestDataset } from './harness.js';
import {
  applyChanges,
  listResources,
  readCommitment,
  readGoal,
  readPeriod,
  readResource,
  readTopic,
  succeed as succeedRequest,
  tokens,
} from './helpers.js';

const goalData = {
  title: 'Ship the backend',
  specific: 'Build the persistence layer.',
  measurable: 'Reads and writes work.',
  achievable: 'One month of evenings.',
  relevant: 'It unblocks every screen.',
  target_timeframe: 'By February.',
};

const periodData = {
  name: 'Winter 2026',
  start_date: '2026-01-05',
  end_date: '2026-04-10',
};

const commitmentData = { title: 'Study databases', type: 'course' };

function apply(operations: Operations, changes: unknown[], readTokens: string[] = []) {
  return applyChanges(operations, { read_tokens: readTokens, changes });
}

function succeed(operations: Operations, changes: unknown[], readTokens: string[] = []) {
  return succeedRequest(operations, { read_tokens: readTokens, changes });
}

function createGoal(operations: Operations, extra: Record<string, unknown> = {}) {
  return succeed(operations, [{ op: 'create_goal', data: { ...goalData, ...extra } }]).results[0]
    .id as string;
}

function createPeriod(operations: Operations, extra: Record<string, unknown> = {}) {
  return succeed(operations, [{ op: 'create_period', data: { ...periodData, ...extra } }])
    .results[0].id as string;
}

function createTopic(operations: Operations, name = 'SQL', extra: Record<string, unknown> = {}) {
  return succeed(operations, [{ op: 'create_topic', data: { name, ...extra } }]).results[0]
    .id as string;
}

function createResource(operations: Operations, title: string) {
  return succeed(operations, [{ op: 'create_resource', data: { title } }]).results[0].id as string;
}

function createCommitment(
  operations: Operations,
  data: Record<string, unknown> = {},
  readTokens: string[] = [],
) {
  return succeed(
    operations,
    [{ op: 'create_commitment', data: { ...commitmentData, ...data } }],
    readTokens,
  ).results[0].id as string;
}

function updateCommitment(
  operations: Operations,
  id: string,
  data: Record<string, unknown>,
  readTokens: string[] = [],
) {
  return succeed(operations, [{ op: 'update_commitment', id, data }], readTokens);
}

function ids(
  operations: Operations,
  kind: 'goal' | 'commitment' | 'period' | 'resource' | 'topic',
) {
  const result =
    kind === 'goal'
      ? operations.listGoals()
      : kind === 'commitment'
        ? operations.listCommitments()
        : kind === 'period'
          ? operations.listPeriods()
          : kind === 'resource'
            ? operations.listResources()
            : operations.listTopics();
  if ('error' in result) throw new Error(result.error.message);
  return result.items.map((item) => item.id);
}

describe('commitment links', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  it('creates a commitment with every link kind and returns back-references on both sides', () => {
    dataset = openTestDataset({ today: fixedToday('2026-02-10') });
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const periodId = createPeriod(operations);
    const topicId = createTopic(operations);
    const mainId = createResource(operations, 'Introduction to databases');
    const supportingId = createResource(operations, 'SQL reference');

    const goal = readGoal(operations, goalId);
    const period = readPeriod(operations, periodId);
    const topic = readTopic(operations, topicId);
    const main = readResource(operations, mainId);
    const supporting = readResource(operations, supportingId);

    expect(
      apply(
        operations,
        [
          {
            op: 'create_commitment',
            data: {
              ...commitmentData,
              goal_ids: [goalId],
              period_ids: [periodId],
              topic_ids: [topicId],
              main_resource_id: mainId,
              supporting_resource_ids: [supportingId],
            },
          },
        ],
        tokens(goal, period, topic, main, supporting),
      ),
    ).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'commitment_1' }],
    });

    expect(readCommitment(operations, 'commitment_1').item).toMatchObject({
      id: 'commitment_1',
      title: 'Study databases',
      type: 'course',
      goals: [{ id: goalId, title: 'Ship the backend' }],
      periods: [{ id: periodId, name: 'Winter 2026' }],
      topics: [{ id: topicId, name: 'SQL' }],
      resources: [
        { id: mainId, title: 'Introduction to databases', role: 'main' },
        { id: supportingId, title: 'SQL reference', role: 'supporting' },
      ],
    });

    expect(readGoal(operations, goalId).item.commitments).toEqual([
      {
        id: 'commitment_1',
        title: 'Study databases',
        type: 'course',
        course_code: null,
        state: 'planned',
      },
    ]);
    expect(readPeriod(operations, periodId).item.commitments).toEqual([
      {
        id: 'commitment_1',
        title: 'Study databases',
        type: 'course',
        notice: 'not_started',
      },
    ]);
    expect(readTopic(operations, topicId).item.commitments).toEqual([
      { id: 'commitment_1', title: 'Study databases' },
    ]);
    expect(readResource(operations, mainId).item.commitments).toEqual([
      { id: 'commitment_1', title: 'Study databases', state: 'planned', role: 'main' },
    ]);
    expect(readResource(operations, supportingId).item.commitments).toEqual([
      { id: 'commitment_1', title: 'Study databases', state: 'planned', role: 'supporting' },
    ]);
  });

  it('replaces whole link sets and bumps both ends once per call', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const firstGoal = createGoal(operations, { title: 'First goal' });
    const secondGoal = createGoal(operations, { title: 'Second goal' });
    const commitmentId = createCommitment(operations, { goal_ids: [firstGoal] }, [
      readGoal(operations, firstGoal).read_token,
    ]);

    const commitmentBefore = readCommitment(operations, commitmentId);
    const firstGoalBefore = readGoal(operations, firstGoal);
    const secondGoalBefore = readGoal(operations, secondGoal);

    updateCommitment(
      operations,
      commitmentId,
      { goal_ids: [secondGoal] },
      tokens(commitmentBefore, secondGoalBefore),
    );

    expect(readCommitment(operations, commitmentId).item.goals).toEqual([
      { id: secondGoal, title: 'Second goal' },
    ]);
    expect(readGoal(operations, firstGoal).item.commitments).toEqual([]);
    expect(readGoal(operations, secondGoal).item.commitments).toEqual([
      {
        id: commitmentId,
        title: 'Study databases',
        type: 'course',
        course_code: null,
        state: 'planned',
      },
    ]);

    expect(
      apply(
        operations,
        [{ op: 'update_goal', id: firstGoal, data: { title: 'Renamed' } }],
        [firstGoalBefore.read_token],
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'STALE_READ', change_index: 0 }],
    });
    expect(
      apply(
        operations,
        [{ op: 'update_commitment', id: commitmentId, data: { title: 'Renamed' } }],
        [commitmentBefore.read_token],
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'STALE_READ', change_index: 0 }],
    });
  });

  it('does not require reads of links that are only kept or removed', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const commitmentId = createCommitment(operations, { goal_ids: [goalId] }, [
      readGoal(operations, goalId).read_token,
    ]);

    const read = readCommitment(operations, commitmentId);
    expect(
      apply(
        operations,
        [{ op: 'update_commitment', id: commitmentId, data: { goal_ids: [] } }],
        [read.read_token],
      ),
    ).toEqual({ applied: true, results: [{ change_index: 0, id: commitmentId }] });

    expect(readGoal(operations, goalId).item.commitments).toEqual([]);
  });

  it('requires a current read before linking an existing record', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const commitmentId = createCommitment(operations);
    const commitmentBefore = readCommitment(operations, commitmentId);
    const goalBefore = readGoal(operations, goalId);

    expect(
      apply(
        operations,
        [
          {
            op: 'update_commitment',
            id: commitmentId,
            data: { title: 'Must not save', goal_ids: [goalId] },
          },
        ],
        [commitmentBefore.read_token],
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'READ_REQUIRED', change_index: 0 }],
    });
    expect(readCommitment(operations, commitmentId).item).toMatchObject({
      title: 'Study databases',
      goals: [],
    });

    succeed(
      operations,
      [{ op: 'update_goal', id: goalId, data: { title: 'Renamed' } }],
      [goalBefore.read_token],
    );
    expect(
      apply(
        operations,
        [{ op: 'update_commitment', id: commitmentId, data: { goal_ids: [goalId] } }],
        tokens(commitmentBefore, goalBefore),
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'STALE_READ', change_index: 0 }],
    });
  });

  it('creates and links every record kind through request-local refs', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const result = apply(operations, [
      { op: 'create_goal', ref: 'goal', data: goalData },
      { op: 'create_period', ref: 'period', data: periodData },
      { op: 'create_topic', ref: 'parent', data: { name: 'Databases' } },
      {
        op: 'create_topic',
        ref: 'topic',
        data: { name: 'SQL', parent_id: { ref: 'parent' } },
      },
      {
        op: 'create_resource',
        ref: 'main',
        data: { title: 'Introduction to databases' },
      },
      {
        op: 'create_resource',
        ref: 'supporting',
        data: { title: 'SQL reference' },
      },
      {
        op: 'create_commitment',
        ref: 'commitment',
        data: {
          ...commitmentData,
          goal_ids: [{ ref: 'goal' }],
          period_ids: [{ ref: 'period' }],
          topic_ids: [{ ref: 'topic' }],
          main_resource_id: { ref: 'main' },
          supporting_resource_ids: [{ ref: 'supporting' }],
        },
      },
    ]);

    expect(result).toEqual({
      applied: true,
      results: [
        { change_index: 0, ref: 'goal', id: 'goal_1' },
        { change_index: 1, ref: 'period', id: 'period_1' },
        { change_index: 2, ref: 'parent', id: 'topic_1' },
        { change_index: 3, ref: 'topic', id: 'topic_2' },
        { change_index: 4, ref: 'main', id: 'resource_1' },
        { change_index: 5, ref: 'supporting', id: 'resource_2' },
        { change_index: 6, ref: 'commitment', id: 'commitment_1' },
      ],
    });

    expect(readTopic(operations, 'topic_2').item.parent).toEqual({
      id: 'topic_1',
      name: 'Databases',
    });
    expect(readCommitment(operations, 'commitment_1').item).toMatchObject({
      goals: [{ id: 'goal_1', title: 'Ship the backend' }],
      periods: [{ id: 'period_1', name: 'Winter 2026' }],
      topics: [{ id: 'topic_2', name: 'SQL' }],
      resources: [
        { id: 'resource_1', title: 'Introduction to databases', role: 'main' },
        { id: 'resource_2', title: 'SQL reference', role: 'supporting' },
      ],
    });
  });

  it('uses refs as targets in later updates and deletes', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const result = apply(operations, [
      { op: 'create_goal', ref: 'goal', data: goalData },
      { op: 'update_goal', id: { ref: 'goal' }, data: { title: 'Renamed goal' } },
      { op: 'create_commitment', ref: 'commitment', data: commitmentData },
      {
        op: 'update_commitment',
        id: { ref: 'commitment' },
        data: { title: 'Renamed commitment' },
      },
      { op: 'create_topic', ref: 'topic', data: { name: 'Temporary' } },
      { op: 'delete_topic', id: { ref: 'topic' } },
    ]);

    expect(result).toMatchObject({ applied: true });
    expect(readGoal(operations, 'goal_1').item.title).toBe('Renamed goal');
    expect(readCommitment(operations, 'commitment_1').item.title).toBe('Renamed commitment');
    expect(ids(operations, 'topic')).toEqual([]);
  });

  it('rejects duplicate, unknown, forward, and wrong-kind refs without saving anything', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const cases: Array<{ changes: unknown[]; message: RegExp }> = [
      {
        changes: [
          { op: 'create_goal', ref: 'same', data: { ...goalData, title: 'One' } },
          { op: 'create_goal', ref: 'same', data: { ...goalData, title: 'Two' } },
        ],
        message: /used more than once/,
      },
      {
        changes: [
          {
            op: 'create_commitment',
            data: { ...commitmentData, goal_ids: [{ ref: 'missing' }] },
          },
        ],
        message: /does not match any creation/,
      },
      {
        changes: [
          {
            op: 'create_commitment',
            data: { ...commitmentData, goal_ids: [{ ref: 'later' }] },
          },
          { op: 'create_goal', ref: 'later', data: goalData },
        ],
        message: /used before its creation/,
      },
      {
        changes: [
          { op: 'create_goal', ref: 'goal', data: goalData },
          {
            op: 'create_commitment',
            data: { ...commitmentData, main_resource_id: { ref: 'goal' } },
          },
        ],
        message: /creates a goal, not a resource/,
      },
    ];

    for (const testCase of cases) {
      const result = apply(operations, testCase.changes);
      expect(result.applied).toBe(false);
      if (result.applied) throw new Error('unreachable');
      expect(result.errors[0]?.code).toBe('VALIDATION_ERROR');
      expect(result.errors[0]?.message).toMatch(testCase.message);
      expect(ids(operations, 'goal')).toEqual([]);
      expect(ids(operations, 'commitment')).toEqual([]);
    }
  });

  it('requires a read before a creation links existing content', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);

    expect(
      apply(operations, [
        {
          op: 'create_commitment',
          data: { ...commitmentData, goal_ids: [goalId] },
        },
      ]),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'READ_REQUIRED', change_index: 0 }],
    });
    expect(ids(operations, 'commitment')).toEqual([]);
    expect(readGoal(operations, goalId).item.commitments).toEqual([]);

    expect(
      apply(
        operations,
        [
          {
            op: 'create_commitment',
            data: { ...commitmentData, goal_ids: [goalId] },
          },
        ],
        [readGoal(operations, goalId).read_token],
      ),
    ).toEqual({ applied: true, results: [{ change_index: 0, id: 'commitment_1' }] });
  });

  it('rejects duplicate link IDs and a main resource that is also supporting', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const mainId = createResource(operations, 'Main');
    const supportingId = createResource(operations, 'Supporting');
    const commitmentId = createCommitment(
      operations,
      { goal_ids: [goalId], main_resource_id: mainId },
      tokens(readGoal(operations, goalId), readResource(operations, mainId)),
    );
    const commitmentRead = readCommitment(operations, commitmentId);

    for (const data of [
      { goal_ids: [goalId, goalId] },
      { supporting_resource_ids: [supportingId, supportingId] },
      { supporting_resource_ids: [mainId] },
    ]) {
      expect(
        apply(
          operations,
          [{ op: 'update_commitment', id: commitmentId, data }],
          [commitmentRead.read_token],
        ),
      ).toMatchObject({
        applied: false,
        errors: [{ code: 'VALIDATION_ERROR', change_index: 0 }],
      });
    }

    expect(readCommitment(operations, commitmentId).item).toMatchObject({
      goals: [{ id: goalId, title: 'Ship the backend' }],
      resources: [{ id: mainId, title: 'Main', role: 'main' }],
    });
  });

  it('moves roles between main and supporting without a fresh read of either resource', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const mainId = createResource(operations, 'Main');
    const supportingId = createResource(operations, 'Supporting');
    const commitmentId = createCommitment(
      operations,
      { main_resource_id: mainId, supporting_resource_ids: [supportingId] },
      tokens(readResource(operations, mainId), readResource(operations, supportingId)),
    );

    updateCommitment(
      operations,
      commitmentId,
      { main_resource_id: supportingId, supporting_resource_ids: [mainId] },
      [readCommitment(operations, commitmentId).read_token],
    );

    expect(readCommitment(operations, commitmentId).item.resources).toEqual([
      { id: mainId, title: 'Main', role: 'supporting' },
      { id: supportingId, title: 'Supporting', role: 'main' },
    ]);
  });

  it('bumps the period and the commitment when a placement changes', () => {
    dataset = openTestDataset({ today: fixedToday('2026-02-10') });
    const operations = dataset.operations;

    const periodId = createPeriod(operations);
    const commitmentId = createCommitment(operations);
    const periodBefore = readPeriod(operations, periodId);
    const commitmentBefore = readCommitment(operations, commitmentId);

    updateCommitment(
      operations,
      commitmentId,
      { period_ids: [periodId] },
      tokens(commitmentBefore, periodBefore),
    );

    expect(readPeriod(operations, periodId).item.commitments).toEqual([
      {
        id: commitmentId,
        title: 'Study databases',
        type: 'course',
        notice: 'not_started',
      },
    ]);
    expect(
      apply(
        operations,
        [{ op: 'update_period', id: periodId, data: { name: 'Renamed' } }],
        [periodBefore.read_token],
      ),
    ).toMatchObject({ applied: false, errors: [{ code: 'STALE_READ' }] });
    expect(
      apply(
        operations,
        [{ op: 'update_commitment', id: commitmentId, data: { title: 'Renamed' } }],
        [commitmentBefore.read_token],
      ),
    ).toMatchObject({ applied: false, errors: [{ code: 'STALE_READ' }] });

    updateCommitment(operations, commitmentId, { period_ids: [] }, [
      readCommitment(operations, commitmentId).read_token,
    ]);
    expect(readPeriod(operations, periodId).item.commitments).toEqual([]);
  });

  it('filters commitments by each linked record and fingerprints the filters', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const firstGoal = createGoal(operations, { title: 'First goal' });
    const secondGoal = createGoal(operations, { title: 'Second goal' });
    const periodId = createPeriod(operations);
    const topicId = createTopic(operations);
    const resourceId = createResource(operations, 'Reference');

    const first = createCommitment(operations, { title: 'First', goal_ids: [firstGoal] }, [
      readGoal(operations, firstGoal).read_token,
    ]);
    const second = createCommitment(
      operations,
      {
        title: 'Second',
        goal_ids: [secondGoal],
        period_ids: [periodId],
        topic_ids: [topicId],
        main_resource_id: resourceId,
      },
      tokens(
        readGoal(operations, secondGoal),
        readPeriod(operations, periodId),
        readTopic(operations, topicId),
        readResource(operations, resourceId),
      ),
    );

    const expectIds = (request: ListCommitmentsRequest, expected: string[]) => {
      const result = operations.listCommitments(request);
      if ('error' in result) throw new Error(result.error.message);
      expect(result.items.map((item) => item.id)).toEqual(expected);
    };

    expectIds({ goal_id: firstGoal }, [first]);
    expectIds({ goal_id: secondGoal }, [second]);
    expectIds({ period_id: periodId }, [second]);
    expectIds({ topic_id: topicId }, [second]);
    expectIds({ resource_id: resourceId }, [second]);
    expectIds({ goal_id: secondGoal, period_id: periodId, topic_id: topicId }, [second]);
    expectIds({ goal_id: firstGoal, period_id: periodId }, []);

    const page = operations.listCommitments({ goal_id: firstGoal, limit: 1 });
    if ('error' in page) throw new Error(page.error.message);
    expect(page.next_cursor).toBeNull();

    const two = operations.listCommitments({ limit: 1 });
    if ('error' in two) throw new Error(two.error.message);
    expect(two.next_cursor).toEqual(expect.any(String));
    expect(
      operations.listCommitments({ goal_id: firstGoal, cursor: two.next_cursor! }),
    ).toMatchObject({ error: { code: 'INVALID_CURSOR' } });
  });

  it('lets a detail token cover the short references it shows', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const commitmentId = createCommitment(operations, { goal_ids: [goalId] }, [
      readGoal(operations, goalId).read_token,
    ]);

    const commitmentRead = readCommitment(operations, commitmentId);
    const goalRead = readGoal(operations, goalId);

    succeed(
      operations,
      [{ op: 'update_goal', id: goalId, data: { title: 'Renamed' } }],
      [commitmentRead.read_token],
    );
    succeed(
      operations,
      [{ op: 'update_commitment', id: commitmentId, data: { title: 'Renamed' } }],
      [goalRead.read_token],
    );
  });

  it('deletes a goal and keeps its commitments, bumping the commitments it unlinks', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const commitmentId = createCommitment(operations, { goal_ids: [goalId] }, [
      readGoal(operations, goalId).read_token,
    ]);
    const goalRead = readGoal(operations, goalId);
    const commitmentBefore = readCommitment(operations, commitmentId);

    succeed(operations, [{ op: 'delete_goal', id: goalId }], [goalRead.read_token]);

    expect(operations.getGoal(goalId)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(readCommitment(operations, commitmentId).item.goals).toEqual([]);
    expect(
      apply(
        operations,
        [{ op: 'update_commitment', id: commitmentId, data: { title: 'Renamed' } }],
        [commitmentBefore.read_token],
      ),
    ).toMatchObject({ applied: false, errors: [{ code: 'STALE_READ' }] });
  });

  it('requires fresh coverage of commitments linked to a deleted resource', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const coveredId = createResource(operations, 'Covered');
    createCommitment(operations, { main_resource_id: coveredId }, [
      readResource(operations, coveredId).read_token,
    ]);
    const coveredRead = readResource(operations, coveredId);

    succeed(operations, [{ op: 'delete_resource', id: coveredId }], [coveredRead.read_token]);
    expect(operations.getResource(coveredId)).toMatchObject({ error: { code: 'NOT_FOUND' } });

    const listedId = createResource(operations, 'Listed');
    const commitmentId = createCommitment(operations, { main_resource_id: listedId }, [
      readResource(operations, listedId).read_token,
    ]);
    const listed = listResources(operations);

    expect(
      apply(operations, [{ op: 'delete_resource', id: listedId }], [listed.read_token]),
    ).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'READ_REQUIRED' }],
    });
    expect(readCommitment(operations, commitmentId).item.resources).toEqual([
      { id: listedId, title: 'Listed', role: 'main' },
    ]);

    succeed(
      operations,
      [{ op: 'delete_resource', id: listedId }],
      [listed.read_token, readCommitment(operations, commitmentId).read_token],
    );
    expect(operations.getResource(listedId)).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('deletes a period and a resource, keeping the commitment and its other links', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const periodId = createPeriod(operations);
    const mainId = createResource(operations, 'Main');
    const supportingId = createResource(operations, 'Supporting');
    const commitmentId = createCommitment(
      operations,
      {
        period_ids: [periodId],
        main_resource_id: mainId,
        supporting_resource_ids: [supportingId],
      },
      tokens(
        readPeriod(operations, periodId),
        readResource(operations, mainId),
        readResource(operations, supportingId),
      ),
    );
    const periodRead = readPeriod(operations, periodId);
    const commitmentBefore = readCommitment(operations, commitmentId);

    succeed(operations, [{ op: 'delete_period', id: periodId }], [periodRead.read_token]);
    succeed(
      operations,
      [{ op: 'delete_resource', id: mainId }],
      [readResource(operations, mainId).read_token],
    );

    expect(operations.getPeriod(periodId)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(operations.getResource(mainId)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(readCommitment(operations, commitmentId).item).toMatchObject({
      periods: [],
      resources: [{ id: supportingId, title: 'Supporting', role: 'supporting' }],
    });
    expect(readResource(operations, supportingId).item.commitments).toEqual([
      { id: commitmentId, title: 'Study databases', state: 'planned', role: 'supporting' },
    ]);
    expect(
      apply(
        operations,
        [{ op: 'update_commitment', id: commitmentId, data: { title: 'Renamed' } }],
        [commitmentBefore.read_token],
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'STALE_READ', change_index: 0 }],
    });
  });

  it('deletes a topic branch with branch coverage and keeps its commitments', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const rootId = createTopic(operations, 'Databases');
    const childId = succeed(
      operations,
      [{ op: 'create_topic', data: { name: 'SQL', parent_id: rootId } }],
      [readTopic(operations, rootId).read_token],
    ).results[0].id as string;
    const grandchildId = succeed(
      operations,
      [{ op: 'create_topic', data: { name: 'Indexes', parent_id: childId } }],
      [readTopic(operations, childId).read_token],
    ).results[0].id as string;
    const commitmentId = createCommitment(
      operations,
      { topic_ids: [rootId, grandchildId] },
      tokens(readTopic(operations, rootId), readTopic(operations, grandchildId)),
    );
    const rootRead = readTopic(operations, rootId);
    const grandchildRead = readTopic(operations, grandchildId);
    const commitmentBefore = readCommitment(operations, commitmentId);

    expect(
      apply(operations, [{ op: 'delete_topic', id: rootId }], [rootRead.read_token]),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'READ_REQUIRED', change_index: 0 }],
    });

    succeed(operations, [{ op: 'delete_topic', id: rootId }], tokens(rootRead, grandchildRead));

    expect(operations.getTopic(rootId)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(operations.getTopic(childId)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(operations.getTopic(grandchildId)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(readCommitment(operations, commitmentId).item.topics).toEqual([]);
    expect(
      apply(
        operations,
        [{ op: 'update_commitment', id: commitmentId, data: { title: 'Renamed' } }],
        [commitmentBefore.read_token],
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'STALE_READ', change_index: 0 }],
    });
  });

  it('deletes a commitment and keeps every connected record', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const periodId = createPeriod(operations);
    const topicId = createTopic(operations);
    const resourceId = createResource(operations, 'Main');
    const commitmentId = createCommitment(
      operations,
      {
        goal_ids: [goalId],
        period_ids: [periodId],
        topic_ids: [topicId],
        main_resource_id: resourceId,
      },
      tokens(
        readGoal(operations, goalId),
        readPeriod(operations, periodId),
        readTopic(operations, topicId),
        readResource(operations, resourceId),
      ),
    );
    const reads = {
      goal: readGoal(operations, goalId),
      period: readPeriod(operations, periodId),
      topic: readTopic(operations, topicId),
      resource: readResource(operations, resourceId),
    };

    succeed(
      operations,
      [{ op: 'delete_commitment', id: commitmentId }],
      [readCommitment(operations, commitmentId).read_token],
    );

    expect(operations.getCommitment(commitmentId)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(readGoal(operations, goalId).item.commitments).toEqual([]);
    expect(readPeriod(operations, periodId).item.commitments).toEqual([]);
    expect(readTopic(operations, topicId).item.commitments).toEqual([]);
    expect(readResource(operations, resourceId).item.commitments).toEqual([]);

    for (const [op, id] of [
      ['update_goal', goalId],
      ['update_period', periodId],
      ['update_topic', topicId],
      ['update_resource', resourceId],
    ] as const) {
      const data =
        op === 'update_goal'
          ? { title: 'Renamed' }
          : op === 'update_period'
            ? { name: 'Renamed' }
            : op === 'update_topic'
              ? { name: 'Renamed' }
              : { title: 'Renamed' };
      const token =
        op === 'update_goal'
          ? reads.goal.read_token
          : op === 'update_period'
            ? reads.period.read_token
            : op === 'update_topic'
              ? reads.topic.read_token
              : reads.resource.read_token;
      expect(apply(operations, [{ op, id, data }], [token])).toMatchObject({
        applied: false,
        errors: [{ code: 'STALE_READ', change_index: 0 }],
      });
    }
  });

  it('rejects links to records deleted earlier in the same call', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const rootId = createTopic(operations, 'Databases');
    const childId = succeed(
      operations,
      [{ op: 'create_topic', data: { name: 'SQL', parent_id: rootId } }],
      [readTopic(operations, rootId).read_token],
    ).results[0].id as string;
    const commitmentId = createCommitment(operations);
    const commitmentRead = readCommitment(operations, commitmentId);
    const goalRead = readGoal(operations, goalId);
    const rootRead = readTopic(operations, rootId);
    const childRead = readTopic(operations, childId);

    expect(
      apply(
        operations,
        [
          { op: 'delete_goal', id: goalId },
          { op: 'update_commitment', id: commitmentId, data: { goal_ids: [goalId] } },
        ],
        [goalRead.read_token, commitmentRead.read_token],
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'NOT_FOUND', change_index: 1 }],
    });

    expect(
      apply(
        operations,
        [
          { op: 'delete_topic', id: rootId },
          { op: 'update_commitment', id: commitmentId, data: { topic_ids: [childId] } },
        ],
        [rootRead.read_token, childRead.read_token, commitmentRead.read_token],
      ),
    ).toMatchObject({
      applied: false,
      errors: [{ code: 'NOT_FOUND', change_index: 1 }],
    });
    expect(readCommitment(operations, commitmentId).item).toMatchObject({
      goals: [],
      topics: [],
    });
  });

  it('renames a commitment while an unrelated linked goal is deleted in the same call', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const goalId = createGoal(operations);
    const commitmentId = createCommitment(operations, { goal_ids: [goalId] }, [
      readGoal(operations, goalId).read_token,
    ]);
    const commitmentRead = readCommitment(operations, commitmentId);
    const goalRead = readGoal(operations, goalId);

    expect(
      apply(
        operations,
        [
          { op: 'delete_goal', id: goalId },
          { op: 'update_commitment', id: commitmentId, data: { title: 'Renamed' } },
        ],
        [goalRead.read_token, commitmentRead.read_token],
      ),
    ).toMatchObject({ applied: true });
    expect(readCommitment(operations, commitmentId).item).toMatchObject({
      title: 'Renamed',
      goals: [],
    });
  });

  it('saves nothing when any change in the call fails', () => {
    dataset = openTestDataset();
    const operations = dataset.operations;

    const result = apply(operations, [
      { op: 'create_goal', data: { ...goalData, title: 'Unsaved' } },
      { op: 'create_commitment', data: { ...commitmentData, main_resource_id: 'resource_9' } },
    ]);

    expect(result).toMatchObject({
      applied: false,
      errors: [{ code: 'NOT_FOUND', change_index: 1 }],
    });
    expect(ids(operations, 'goal')).toEqual([]);
    expect(ids(operations, 'commitment')).toEqual([]);
  });
});

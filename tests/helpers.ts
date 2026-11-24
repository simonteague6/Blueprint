import type { ApplyChangesRequest } from '../src/operations/operations.js';
import type { CommitmentId, ListCommitmentsRequest } from '../src/operations/commitments.js';
import type { GoalId, ListGoalsRequest } from '../src/operations/goals.js';
import type { ListPeriodsRequest, PeriodId } from '../src/operations/periods.js';
import type { ListResourcesRequest, ResourceId } from '../src/operations/resources.js';
import type { ListTopicsRequest, TopicId } from '../src/operations/topics.js';
import type { Operations } from '../src/operations/types.js';

/** The one envelope helper: every write test speaks the declared request shape. */
export function applyChanges(operations: Operations, request: ApplyChangesRequest) {
  return operations.applyChanges(request);
}

export function succeed(operations: Operations, request: ApplyChangesRequest) {
  const result = applyChanges(operations, request);
  if (!result.applied) throw new Error(JSON.stringify(result.errors));
  return result;
}

export function readGoal(operations: Operations, id: GoalId) {
  const result = operations.getGoal(id);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function readPeriod(operations: Operations, id: PeriodId) {
  const result = operations.getPeriod(id);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function readCommitment(operations: Operations, id: CommitmentId) {
  const result = operations.getCommitment(id);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function readTopic(operations: Operations, id: TopicId) {
  const result = operations.getTopic(id);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function readTopicOutline(operations: Operations) {
  const result = operations.getTopicOutline();
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function readResource(operations: Operations, id: ResourceId) {
  const result = operations.getResource(id);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function readOverview(operations: Operations) {
  const result = operations.getOverview({});
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function readCareerDirection(operations: Operations) {
  const result = operations.getCareerDirection();
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function listGoals(operations: Operations, request: ListGoalsRequest = {}) {
  const result = operations.listGoals(request);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function listPeriods(operations: Operations, request: ListPeriodsRequest = {}) {
  const result = operations.listPeriods(request);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function listCommitments(operations: Operations, request: ListCommitmentsRequest = {}) {
  const result = operations.listCommitments(request);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function listTopics(operations: Operations, request: ListTopicsRequest = {}) {
  const result = operations.listTopics(request);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function listResources(operations: Operations, request: ListResourcesRequest = {}) {
  const result = operations.listResources(request);
  if ('error' in result) throw new Error(result.error.message);
  return result;
}

export function ids(items: Array<{ id: string }>) {
  return items.map((item) => item.id);
}

export function tokens(...reads: Array<{ read_token: string }>) {
  return reads.map((read) => read.read_token);
}

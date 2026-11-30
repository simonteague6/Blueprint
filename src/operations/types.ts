import type { CommitmentId, ListCommitmentsRequest } from './commitments.js';
import type { GoalId, ListGoalsRequest } from './goals.js';
import type { ApplyChangesRequest } from './operations.js';
import type { OverviewRequest } from './overview.js';
import type { ListPeriodsRequest, PeriodId } from './periods.js';
import type { ListResourcesRequest, ResourceId } from './resources.js';
import type { ListTopicsRequest, TopicId } from './topics.js';

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'READ_REQUIRED',
  'STALE_READ',
  'CONFLICT',
  'INVALID_CURSOR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface OperationError {
  code: ErrorCode;
  message: string;
}

export type ReadResult<T> = { item: T; read_token: string } | { error: OperationError };

export interface WriteError extends OperationError {
  change_index: number | null;
}

export interface AppliedChange {
  change_index: number;
  ref?: string;
  id: string;
}

export type ApplyChangesResult =
  | { applied: true; results: AppliedChange[] }
  | { applied: false; errors: WriteError[] };

export interface CareerDirectionItem {
  id: 'career_direction';
  text: string | null;
}

export interface GoalFields {
  title: string;
  specific: string;
  measurable: string;
  achievable: string;
  relevant: string;
  target_timeframe: string;
}

export interface GoalSummary {
  id: string;
  title: string;
}

export interface GoalCommitmentReference {
  id: string;
  title: string;
  type: CommitmentType;
  course_code: string | null;
  state: CommitmentState;
}

export interface GoalItem extends GoalFields {
  id: string;
  commitments: GoalCommitmentReference[];
}

export const COMMITMENT_TYPES = [
  'university_course',
  'course',
  'certification',
  'reading',
  'video',
  'practice',
  'project',
] as const;

export type CommitmentType = (typeof COMMITMENT_TYPES)[number];

export const COMMITMENT_STATES = ['planned', 'active', 'paused', 'completed', 'dropped'] as const;

export type CommitmentState = (typeof COMMITMENT_STATES)[number];

export const COMMITMENT_WORKLOADS = ['light', 'medium', 'heavy'] as const;

export type CommitmentWorkload = (typeof COMMITMENT_WORKLOADS)[number];

export interface CommitmentFields {
  title: string;
  type: CommitmentType;
  state: CommitmentState;
  scope: string | null;
  resume_note: string | null;
  workload: CommitmentWorkload | null;
  started_date: string | null;
  finished_date: string | null;
  course_code: string | null;
  credits: number | null;
}

export interface CommitmentSummary {
  id: string;
  title: string;
  type: CommitmentType;
  state: CommitmentState;
}

export interface CommitmentItem extends CommitmentFields {
  id: string;
  goals: Array<{ id: string; title: string }>;
  periods: Array<{ id: string; name: string }>;
  topics: Array<{ id: string; name: string }>;
  resources: Array<{ id: string; title: string | null; role: 'main' | 'supporting' }>;
  notices: CommitmentNotice[];
}

export interface PeriodFields {
  name: string;
  start_date: string;
  end_date: string;
  university: boolean;
}

export interface PeriodSummary extends PeriodFields {
  id: string;
}

export interface PeriodCommitmentReference {
  id: string;
  title: string;
  type: CommitmentType;
  notice: NoticeType | null;
  /** Present only on university-course references; null means unrecorded, not zero. */
  credits?: number | null;
}

export type NoticeType = 'not_started' | 'ended_leftover';

export interface UniversityTotals {
  credits: number;
  missing: number;
}

export interface CommitmentNotice {
  type: NoticeType;
  period: { id: string; name: string };
}

export interface PeriodItem extends PeriodSummary {
  commitments: PeriodCommitmentReference[];
  university_totals?: UniversityTotals;
}

export type TopicProficiency = 'none' | 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface TopicSummary {
  id: string;
  name: string;
  path: string;
  proficiency: TopicProficiency | null;
  /** Whether this topic has at least one child, so the outline can tell branches from leaves. */
  has_children: boolean;
}

export interface TopicReference {
  id: string;
  name: string;
}

export interface TopicItem {
  id: string;
  name: string;
  proficiency: TopicProficiency | null;
  parent: TopicReference | null;
  children: TopicReference[];
  commitments: Array<{ id: string; title: string }>;
}

export interface TopicOutlineTopic {
  id: string;
  name: string;
  parent: TopicReference | null;
  proficiency: TopicProficiency | null;
  revision: number;
  commitments: Array<{ id: string; title: string }>;
}

export interface TopicOutlineItem {
  topics: TopicOutlineTopic[];
}

export interface ResourceEvaluation {
  review_date: string;
  verdict: string;
  prerequisites: string;
  overlap: string;
  cost_time: string;
  inspected: Array<{ label: string; url: string }>;
  not_inspected: string;
  revisit: string | null;
}

export interface ResourceSummary {
  id: string;
  title: string | null;
  url: string | null;
  saved_date: string;
  evaluated: boolean;
}

export interface ResourceItem {
  id: string;
  title: string | null;
  url: string | null;
  note: string | null;
  saved_date: string;
  latest_evaluation: ResourceEvaluation | null;
  commitments: Array<{
    id: string;
    title: string;
    state: CommitmentState;
    role: 'main' | 'supporting';
  }>;
}

export interface CommitmentCounts {
  planned: number;
  active: number;
  paused: number;
  completed: number;
  dropped: number;
}

export interface OverviewItem {
  career_direction: string | null;
  goals: {
    total: number;
    items: Array<{ id: string; title: string }>;
  };
  active_commitments: {
    total: number;
    items: CommitmentSummary[];
  };
  commitment_counts: CommitmentCounts;
  periods: {
    total: number;
    current: {
      total: number;
      items: Array<{ id: string; name: string }>;
    };
    notice_count: number;
  };
  knowledge: {
    total_topics: number;
    total_roots: number;
    roots: Array<{ id: string; name: string; proficiency: TopicProficiency | null }>;
  };
  resources: {
    total: number;
    evaluated: number;
  };
}

export type ListResult<T> =
  | { items: T[]; read_token: string; next_cursor: string | null }
  | { error: OperationError };

/** University period lists also carry one grand total over the whole filtered result set. */
export type PeriodListResult =
  | {
      items: PeriodSummary[];
      read_token: string;
      next_cursor: string | null;
      university_grand_total?: UniversityTotals;
    }
  | { error: OperationError };

/** The shared seam every read and write path uses. Later tickets extend this object. */
export interface Operations {
  getOverview(request?: OverviewRequest): ReadResult<OverviewItem>;
  getCareerDirection(): ReadResult<CareerDirectionItem>;
  listGoals(request?: ListGoalsRequest): ListResult<GoalSummary>;
  getGoal(id: GoalId): ReadResult<GoalItem>;
  listCommitments(request?: ListCommitmentsRequest): ListResult<CommitmentSummary>;
  getCommitment(id: CommitmentId): ReadResult<CommitmentItem>;
  listPeriods(request?: ListPeriodsRequest): PeriodListResult;
  getPeriod(id: PeriodId): ReadResult<PeriodItem>;
  listTopics(request?: ListTopicsRequest): ListResult<TopicSummary>;
  getTopicOutline(): ReadResult<TopicOutlineItem>;
  getTopic(id: TopicId): ReadResult<TopicItem>;
  listResources(request?: ListResourcesRequest): ListResult<ResourceSummary>;
  getResource(id: ResourceId): ReadResult<ResourceItem>;
  applyChanges(request: ApplyChangesRequest): ApplyChangesResult;
}

export function writeError(
  changeIndex: number | null,
  code: ErrorCode,
  message: string,
): WriteError {
  return { code, message, change_index: changeIndex };
}

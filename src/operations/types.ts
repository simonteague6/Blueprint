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

export interface GoalItem extends GoalFields {
  id: string;
  commitments: Array<{ id: string; title: string }>;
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
}

export type ListResult<T> =
  | { items: T[]; read_token: string; next_cursor: string | null }
  | { error: OperationError };

/** The shared seam every read and write path uses. Later tickets extend this object. */
export interface Operations {
  getCareerDirection(): ReadResult<CareerDirectionItem>;
  listGoals(request?: unknown): ListResult<GoalSummary>;
  getGoal(id: unknown): ReadResult<GoalItem>;
  listCommitments(request?: unknown): ListResult<CommitmentSummary>;
  getCommitment(id: unknown): ReadResult<CommitmentItem>;
  applyChanges(request: unknown): ApplyChangesResult;
}

export function writeError(
  changeIndex: number | null,
  code: ErrorCode,
  message: string,
): WriteError {
  return { code, message, change_index: changeIndex };
}

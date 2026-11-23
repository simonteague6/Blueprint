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
  type: string;
}

export interface PeriodItem extends PeriodSummary {
  commitments: PeriodCommitmentReference[];
}

export type TopicProficiency = 'none' | 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface TopicSummary {
  id: string;
  name: string;
  path: string;
  proficiency: TopicProficiency | null;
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
  commitments: Array<{ id: string; title: string; role: 'main' | 'supporting' }>;
}

export type ListResult<T> =
  | { items: T[]; read_token: string; next_cursor: string | null }
  | { error: OperationError };

/** The shared seam every read and write path uses. Later tickets extend this object. */
export interface Operations {
  getCareerDirection(): ReadResult<CareerDirectionItem>;
  listGoals(request?: unknown): ListResult<GoalSummary>;
  getGoal(id: unknown): ReadResult<GoalItem>;
  listPeriods(request?: unknown): ListResult<PeriodSummary>;
  getPeriod(id: unknown): ReadResult<PeriodItem>;
  listTopics(request?: unknown): ListResult<TopicSummary>;
  getTopic(id: unknown): ReadResult<TopicItem>;
  listResources(request?: unknown): ListResult<ResourceSummary>;
  getResource(id: unknown): ReadResult<ResourceItem>;
  applyChanges(request: unknown): ApplyChangesResult;
}

export function writeError(
  changeIndex: number | null,
  code: ErrorCode,
  message: string,
): WriteError {
  return { code, message, change_index: changeIndex };
}

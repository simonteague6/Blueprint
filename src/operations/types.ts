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

/** The shared seam every read and write path uses. Later tickets extend this object. */
export interface Operations {
  getCareerDirection(): ReadResult<CareerDirectionItem>;
  applyChanges(request: unknown): ApplyChangesResult;
}

export function validationError(message: string): OperationError {
  return { code: 'VALIDATION_ERROR', message };
}

export function writeError(
  changeIndex: number | null,
  code: ErrorCode,
  message: string,
): WriteError {
  return { code, message, change_index: changeIndex };
}

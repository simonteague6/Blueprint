import { z } from 'zod';
import { ERROR_CODES, type ErrorCode } from '../operations/types.js';

/** A delivered command error carrying one of the operations layer's existing codes. */
export class CommandError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CommandError';
  }
}

const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
  }),
});

/** Calls a backend endpoint, returning its validated success envelope. */
export async function requestBackend<Schema extends z.ZodType>(
  url: string,
  init: RequestInit,
  schema: Schema,
  command: string,
): Promise<z.infer<Schema>> {
  const response = await fetch(url, init);
  const body: unknown = await response.json().catch(() => null);

  const failure = ErrorEnvelopeSchema.safeParse(body);
  if (failure.success) {
    throw new CommandError(failure.data.error.code, failure.data.error.message);
  }

  const envelope = schema.safeParse(body);
  if (!envelope.success) {
    throw new Error(
      `The backend returned an unexpected ${command} response (HTTP ${response.status}).`,
    );
  }
  return envelope.data;
}

/** The caller's command line was wrong; stdout stays empty and the exit code is 2. */
export class UsageError extends Error {}

/** The backend could not be reached or does not match this CLI's version; exit code 1. */
export class RefusalError extends Error {}

/** The message of a thrown value, whether it is an Error or not. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

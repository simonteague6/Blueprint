/** The caller's command line was wrong; stdout stays empty and the exit code is 2. */
export class UsageError extends Error {}

/** The backend could not be reached or does not match this CLI's version; exit code 1. */
export class RefusalError extends Error {}

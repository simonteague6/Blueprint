/** Everything needed to reach one dataset's backend, or to start it when none runs. */
export interface BackendTarget {
  dataDir: string;
  /** Explicit port. When omitted, the default port falls back to a free one if taken. */
  port?: number;
  /** Interface to bind. Loopback only, except `0.0.0.0` for containers (enforced by the CLI). */
  host?: string;
}

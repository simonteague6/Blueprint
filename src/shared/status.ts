import { z } from 'zod';

export const StatusSchema = z.object({
  version: z.string(),
  dataDir: z.string(),
  dbPath: z.string(),
  /** Interface the backend is bound to; loopback unless explicitly overridden. */
  host: z.string(),
  /** Identity of this backend instance, matching backend.json. */
  instance: z.string(),
  pid: z.number().int().positive(),
  startedAt: z.string(),
});

export type Status = z.infer<typeof StatusSchema>;

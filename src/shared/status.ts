import { z } from 'zod';

export const StatusSchema = z.object({
  version: z.string(),
  dataDir: z.string(),
  dbPath: z.string(),
});

export type Status = z.infer<typeof StatusSchema>;

import { z } from 'zod';

/** The success envelope every verified snapshot reports. */
export const BackupEnvelopeSchema = z.object({
  file: z.string(),
  bytes: z.number().int().nonnegative(),
  dataset_id: z.string(),
  app_version: z.string(),
  schema_version: z.number().int().nonnegative(),
  verified: z.literal(true),
});

export type BackupEnvelope = z.infer<typeof BackupEnvelopeSchema>;

/** The success envelope a completed restore reports. */
export const RestoreEnvelopeSchema = BackupEnvelopeSchema.extend({
  pre_restore_file: z.string().nullable(),
});

export type RestoreEnvelope = z.infer<typeof RestoreEnvelopeSchema>;

export const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

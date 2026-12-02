import { z } from 'zod';
import type { ToolDefinition } from './types.js';

const READ_TOKENS_GUIDANCE =
  'Current covering tokens for existing content being changed, deleted, or linked. Shown summaries and linked references count; counts and unseen pages do not. Independent creation may use an empty array. A stale write saves nothing and requires rereading; errors provide no replacement tokens.';

const CHANGES_GUIDANCE =
  'Submit only learner-authorized changes; an explicit request authorizes its stated effects. Explain material or unexpected effects and ask before expanding scope. Changes apply in request order, all or none. Use ref to name a creation and {ref} in a later id position. For set_career_direction, data.text sets the singleton and null clears it; no target id is needed. A failed call saves nothing.';

const WRITE_RESULT_GUIDANCE =
  'A missing write response is uncertain, not a known failure: inspect current state before retrying, and report unresolved uncertainty instead of replaying.';

const changeShape = z
  .object({
    op: z.string().describe('Typed operation name, for example set_career_direction.'),
    id: z
      .unknown()
      .optional()
      .describe('Target record ID for updates and deletes; omit for creations and the singleton.'),
    ref: z
      .string()
      .optional()
      .describe('Request-local name for a creation, unique within this call.'),
    data: z
      .record(z.string(), z.unknown())
      .optional()
      .describe('Operation fields; omission preserves, null clears.'),
  })
  .loose();

const applyChangesSchema = z
  .object({
    read_tokens: z.array(z.string()).describe(READ_TOKENS_GUIDANCE),
    changes: z.array(changeShape).describe(CHANGES_GUIDANCE),
  })
  .loose()
  .describe(WRITE_RESULT_GUIDANCE);

export const writerTools: readonly ToolDefinition[] = [
  {
    name: 'apply_changes',
    title: 'Apply changes',
    description:
      'Save only learner-authorized changes, all or none. Pass current covering tokens for existing content; independent creation may use none. Omission preserves, null clears, arrays replace. Stale writes require rereading.',
    inputSchema: applyChangesSchema,
    readOnly: false,
    arguments: ['read_tokens', 'changes'],
    run: (args, backend) => backend.post('/api/apply', args),
  },
];

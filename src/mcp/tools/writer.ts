import { z } from 'zod';
import type { ToolDefinition } from './types.js';

const READ_TOKENS_GUIDANCE =
  'Current covering tokens for existing content being changed, deleted, or linked. Shown summaries and linked references count; counts and unseen pages do not. Independent creation may use an empty array. A stale write saves nothing and requires rereading; errors provide no replacement tokens.';

const OPERATIONS_GUIDANCE =
  'One typed operation: set_career_direction; create_goal, update_goal, delete_goal; create_commitment, update_commitment, delete_commitment; create_period, update_period, delete_period; create_resource, update_resource, delete_resource; create_topic, update_topic, delete_topic.';

const CHANGES_GUIDANCE =
  'Submit only learner-authorized changes; an explicit request authorizes its stated effects. Explain material or unexpected effects and ask before expanding scope. Changes apply in request order, all or none. ref is a request-local name for a creation; use {ref} in any later id position, including array elements. Deletion effects keep connected records: goal removes its commitment links; commitment removes its placements and goal, resource, and topic links; period removes its placements; resource removes its evaluation and links; topic removes its whole branch and ratings and needs current coverage of every topic in it. A failed call saves nothing.';

const DATA_GUIDANCE =
  "Operation fields. set_career_direction: text (null clears; needs current evidence). Goal create needs title, specific, measurable, achievable, relevant, target_timeframe; update takes any. Commitment create needs title and type; state defaults to planned; optional scope, resume_note, workload, started_date, finished_date, course_code, credits, goal_ids, period_ids, topic_ids, main_resource_id, supporting_resource_ids. Period create needs name, start_date, end_date; university defaults false. Resource create needs title or url; update may also set saved_date; latest_evaluation replaces the whole evaluation object, with required review_date (a local date such as 2026-11-21), verdict, prerequisites, overlap, cost_time, inspected [{label, url}] (at most five), not_inspected, and optional nullable revisit; null removes it. Topic create needs name; parent_id null moves to roots. Proficiency: Null means Unreported, not None. Ratings are self-reported and independent; related topics, project mentions, and study state do not establish proficiency. Save only authorized reports. Interpret common abbreviations and check relevant existing topics before creating duplicates; create topics only when useful for the learner's report or explicitly requested. Evaluations: keep a compact dated latest assessment, distinguish inspected from uninspected material, and state uncertainty truthfully. Refresh on request; an evaluation does not select or change a commitment. Omitted fields preserve; null clears optional values; id arrays replace the whole list. Enums are snake_case. Evaluation prose is single-line, at most 280 characters.";

const WRITE_RESULT_GUIDANCE =
  'A missing write response is uncertain, not a known failure: inspect current state before retrying, and report unresolved uncertainty instead of replaying.';

const changeShape = z
  .object({
    op: z.string().describe(OPERATIONS_GUIDANCE),
    id: z
      .unknown()
      .optional()
      .describe(
        'Permanent target ID for updates and deletes, or {ref} to a creation earlier in this call; omit for creations and the singleton.',
      ),
    ref: z
      .string()
      .optional()
      .describe(
        'Request-local name for a creation, unique within this call; reference it later as {ref} in any id position.',
      ),
    data: z.record(z.string(), z.unknown()).optional().describe(DATA_GUIDANCE),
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
      'Save only learner-authorized changes, all or none, passing current covering tokens for existing content; independent creation may use none. Omission preserves, null clears, arrays replace; stale writes require rereading.',
    inputSchema: applyChangesSchema,
    readOnly: false,
    run: (args, backend) => backend.post('/api/apply', args),
  },
];

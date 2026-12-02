import { z } from 'zod';
import type { BackendClient } from '../backend.js';
import {
  commitmentStateSchema,
  commitmentTypeSchema,
  listControls,
  recordId,
  RETURNED_CONTENT_GUIDANCE,
} from '../schemas.js';
import type { ToolDefinition } from './types.js';

const EVALUATION_GUIDANCE =
  'Keep a compact dated latest evaluation that distinguishes inspected from uninspected material and states uncertainty truthfully; refresh on request. An evaluation does not select or change a commitment, and reads expose no evaluation history.';

const listCommitmentsSchema = z
  .object({
    ...listControls,
    state: commitmentStateSchema.optional().describe('Only commitments in this state.'),
    type: commitmentTypeSchema.optional().describe('Only commitments of this type.'),
    goal_id: recordId('goal').optional().describe('Only commitments linked to this goal.'),
    period_id: recordId('period').optional().describe('Only commitments placed in this period.'),
    resource_id: recordId('resource')
      .optional()
      .describe('Only commitments linked to this resource.'),
    topic_id: recordId('topic').optional().describe('Only commitments linked to this topic.'),
  })
  .loose()
  .describe(RETURNED_CONTENT_GUIDANCE);

const getCommitmentSchema = z
  .object({ id: recordId('commitment') })
  .loose()
  .describe(RETURNED_CONTENT_GUIDANCE);

const listPeriodsSchema = z
  .object({
    ...listControls,
    current: z
      .boolean()
      .optional()
      .describe('true selects periods containing today; false selects the rest.'),
    university: z
      .boolean()
      .optional()
      .describe('true selects university periods; false selects the rest.'),
  })
  .loose()
  .describe(RETURNED_CONTENT_GUIDANCE);

const getPeriodSchema = z
  .object({ id: recordId('period') })
  .loose()
  .describe(RETURNED_CONTENT_GUIDANCE);

const listResourcesSchema = z
  .object({
    ...listControls,
    url: z.string().optional().describe('Exact stored URL, including captures with no title.'),
    evaluated: z
      .boolean()
      .optional()
      .describe(
        `true selects resources with a latest evaluation; false selects the rest. ${EVALUATION_GUIDANCE}`,
      ),
  })
  .loose()
  .describe(RETURNED_CONTENT_GUIDANCE);

const getResourceSchema = z
  .object({ id: recordId('resource') })
  .loose()
  .describe(`${RETURNED_CONTENT_GUIDANCE} ${EVALUATION_GUIDANCE}`);

const ID_FILTERS = [
  ['goal_id', 'goals'],
  ['period_id', 'periods'],
  ['resource_id', 'resources'],
  ['topic_id', 'topics'],
] as const;

/**
 * The operations layer validates filter ID shape but not existence, so a deleted
 * filter record would read as "no links". Only an otherwise empty page needs the
 * detail checks that turn that stale premise into NOT_FOUND.
 */
async function listCommitments(args: Record<string, unknown>, backend: BackendClient) {
  const result = await backend.get('/api/commitments', args);
  if ('error' in result || !Array.isArray(result.items) || result.items.length > 0) return result;

  for (const [field, collection] of ID_FILTERS) {
    const value = args[field];
    if (typeof value !== 'string') continue;
    const detail = await backend.get(`/api/${collection}/${encodeURIComponent(value)}`);
    if ('error' in detail) return detail;
  }
  return result;
}

export const collectionTools: readonly ToolDefinition[] = [
  {
    name: 'list_commitments',
    title: 'List commitments',
    description:
      'Find commitment summaries by title, state, type, or linked goal, period, resource, or topic. Results are paged; their read token covers shown records.',
    inputSchema: listCommitmentsSchema,
    readOnly: true,
    arguments: [
      'query',
      'limit',
      'cursor',
      'state',
      'type',
      'goal_id',
      'period_id',
      'resource_id',
      'topic_id',
    ],
    run: listCommitments,
  },
  {
    name: 'get_commitment',
    title: 'Get commitment',
    description:
      "Get a commitment's fields, dates, applicable university details, linked references, and read token. Linked resource references provide freshness evidence; resource details contain evaluations.",
    inputSchema: getCommitmentSchema,
    readOnly: true,
    arguments: ['id'],
    run: (args, backend) => backend.get(`/api/commitments/${encodeURIComponent(String(args.id))}`),
  },
  {
    name: 'list_periods',
    title: 'List periods',
    description:
      'Find period summaries by name, current dates, or university marking. Results are paged; their read token covers shown records.',
    inputSchema: listPeriodsSchema,
    readOnly: true,
    arguments: ['query', 'limit', 'cursor', 'current', 'university'],
    run: (args, backend) => backend.get('/api/periods', args),
  },
  {
    name: 'get_period',
    title: 'Get period',
    description:
      "Get a period's own fields, short linked-record references, and current read token. Period deletion removes placements, not commitments.",
    inputSchema: getPeriodSchema,
    readOnly: true,
    arguments: ['id'],
    run: (args, backend) => backend.get(`/api/periods/${encodeURIComponent(String(args.id))}`),
  },
  {
    name: 'list_resources',
    title: 'List resources',
    description:
      'Find resource summaries by title, exact stored URL, or evaluation presence. Results are paged; their read token covers shown records. Saving a resource does not create a commitment.',
    inputSchema: listResourcesSchema,
    readOnly: true,
    arguments: ['query', 'limit', 'cursor', 'url', 'evaluated'],
    run: (args, backend) => backend.get('/api/resources', args),
  },
  {
    name: 'get_resource',
    title: 'Get resource',
    description:
      "Get a resource's own fields, latest evaluation, short linked-record references, and current read token. There is no evaluation history.",
    inputSchema: getResourceSchema,
    readOnly: true,
    arguments: ['id'],
    run: (args, backend) => backend.get(`/api/resources/${encodeURIComponent(String(args.id))}`),
  },
];

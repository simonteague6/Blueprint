import { z } from 'zod';
import { RETURNED_CONTENT_GUIDANCE, listControls, recordId } from '../schemas.js';
import type { ToolDefinition } from './types.js';

const emptyReadSchema = z.object({}).loose().describe(RETURNED_CONTENT_GUIDANCE);

const listGoalsSchema = z
  .object({ ...listControls })
  .loose()
  .describe(RETURNED_CONTENT_GUIDANCE);

const getGoalSchema = z
  .object({ id: recordId('goal') })
  .loose()
  .describe(RETURNED_CONTENT_GUIDANCE);

export const orientationTools: readonly ToolDefinition[] = [
  {
    name: 'get_overview',
    title: 'Get overview',
    description:
      'Get bounded orientation across career direction, goals, active commitments, periods, knowledge, and resource counts. Its token covers shown records, including unset career direction, not records represented only by totals.',
    inputSchema: emptyReadSchema,
    readOnly: true,
    arguments: [],
    run: (_args, backend) => backend.get('/api/overview'),
  },
  {
    name: 'get_career_direction',
    title: 'Get career direction',
    description:
      "Get the learner's career-direction text, including when unset, and current read token. Career direction is one existing record; null means no text is saved.",
    inputSchema: emptyReadSchema,
    readOnly: true,
    arguments: [],
    run: (_args, backend) => backend.get('/api/career-direction'),
  },
  {
    name: 'list_goals',
    title: 'List goals',
    description:
      'Find goal summaries by title. Results are paged; their read token covers shown records, not unseen pages.',
    inputSchema: listGoalsSchema,
    readOnly: true,
    arguments: ['query', 'limit', 'cursor'],
    run: (args, backend) => backend.get('/api/goals', args),
  },
  {
    name: 'get_goal',
    title: 'Get goal',
    description: "Get a goal's own fields, short linked-record references, and current read token.",
    inputSchema: getGoalSchema,
    readOnly: true,
    arguments: ['id'],
    run: (args, backend) => backend.get(`/api/goals/${encodeURIComponent(String(args.id))}`),
  },
];

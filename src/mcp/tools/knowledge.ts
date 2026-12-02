import { z } from 'zod';
import { RETURNED_CONTENT_GUIDANCE, listControls, recordId } from '../schemas.js';
import type { ToolDefinition } from './types.js';

const TOPIC_READ_GUIDANCE = `${RETURNED_CONTENT_GUIDANCE} Proficiency: null means Unreported, not None; "none" is an explicit self-reported rating. Ratings are self-reported and independent: related topics, project mentions, and study state do not establish proficiency. Save only authorized reports.`;

const listTopicsSchema = z
  .object({
    ...listControls,
    parent_id: recordId('topic')
      .optional()
      .describe('List only the immediate children of this permanent topic ID.'),
    subtree_id: recordId('topic')
      .optional()
      .describe(
        'List this topic and all its descendants as one flat page. Do not combine with parent_id.',
      ),
  })
  .loose()
  .describe(TOPIC_READ_GUIDANCE);

const getTopicSchema = z
  .object({ id: recordId('topic') })
  .loose()
  .describe(TOPIC_READ_GUIDANCE);

export const knowledgeTools: readonly ToolDefinition[] = [
  {
    name: 'list_topics',
    title: 'List topics',
    description:
      'Find topic summaries: roots by default, immediate children by parent, whole branches by subtree, or names across the tree. Results include paths, proficiency, paging, and current read evidence.',
    inputSchema: listTopicsSchema,
    readOnly: true,
    arguments: ['query', 'limit', 'cursor', 'parent_id', 'subtree_id'],
    run: (args, backend) => backend.get('/api/topics', args),
  },
  {
    name: 'get_topic',
    title: 'Get topic',
    description:
      "Get a topic's name, proficiency, parent and immediate-child references, linked-record references, and current read token. Topic deletion removes the entire branch and ratings; branch coverage is required.",
    inputSchema: getTopicSchema,
    readOnly: true,
    arguments: ['id'],
    run: (args, backend) => backend.get(`/api/topics/${encodeURIComponent(String(args.id))}`),
  },
];

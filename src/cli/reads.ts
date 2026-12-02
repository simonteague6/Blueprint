import { UsageError } from './errors.js';
import type { CommandDefinition } from './commands.js';

/** Read commands: one noun-verb entry per read, all over the backend's HTTP API. */
export const readCommands: readonly CommandDefinition[] = [
  {
    path: ['career-direction', 'view'],
    summary: 'Show the career direction and its read token.',
    run: ({ backend }) => backend.get('/api/career-direction'),
  },
  {
    path: ['goal', 'list'],
    summary: 'List goal summaries.',
    options: {
      query: {
        type: 'string',
        value: '<text>',
        description: 'Plain-text title search.',
      },
      limit: {
        type: 'string',
        value: '<n>',
        description: 'Page size from 1 to 100; defaults to 50.',
      },
      cursor: {
        type: 'string',
        value: '<cursor>',
        description: 'Opaque cursor from the previous page.',
      },
    },
    run: ({ backend, options }) => backend.get('/api/goals', goalListRequest(options)),
  },
  {
    path: ['goal', 'view'],
    summary: 'Show one goal and its read token.',
    id: 'goal',
    run: ({ backend, positionals }) => backend.getById('goals', positionals[0]!),
  },
];

function goalListRequest(
  options: Record<string, string | boolean | undefined>,
): Record<string, string | number> {
  const request: Record<string, string | number> = {};
  if (typeof options.query === 'string') request.query = options.query;
  if (typeof options.limit === 'string') request.limit = pageLimit(options.limit);
  if (typeof options.cursor === 'string') request.cursor = options.cursor;
  return request;
}

function pageLimit(value: string): number {
  const limit = Number(value);
  if (!Number.isInteger(limit)) throw new UsageError('--limit must be a whole number.');
  return limit;
}

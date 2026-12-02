import { UsageError } from './errors.js';
import type { CommandDefinition, CommandOption } from './commands.js';

const query: CommandOption = {
  type: 'string',
  value: '<text>',
  description: 'Case-insensitive name or title search.',
};

const limit: CommandOption = {
  type: 'string',
  value: '<n>',
  description: 'Page size from 1 to 100; defaults to 50.',
};

const cursor: CommandOption = {
  type: 'string',
  value: '<cursor>',
  description: 'Opaque cursor from the previous page.',
};

/** Flags that mirror a boolean read argument; a bare flag means true. */
function booleanOption(description: string): CommandOption {
  return { type: 'string', value: '<true|false>', bare: 'true', description };
}

/** Read commands: one noun-verb entry per read, all over the backend's HTTP API. */
export const readCommands: readonly CommandDefinition[] = [
  {
    path: ['overview'],
    summary: 'Orient across the whole dataset in one bounded read.',
    run: ({ backend }) => backend.get('/api/overview'),
  },
  {
    path: ['career-direction', 'view'],
    summary: 'Show the career direction and its read token.',
    run: ({ backend }) => backend.get('/api/career-direction'),
  },
  {
    path: ['goal', 'list'],
    summary: 'List goal summaries.',
    options: { query, limit, cursor },
    run: ({ backend, options }) => backend.get('/api/goals', goalListRequest(options)),
  },
  {
    path: ['goal', 'view'],
    summary: 'Show one goal and its read token.',
    id: 'goal',
    run: ({ backend, positionals }) => backend.getById('goals', positionals[0]!),
  },
  {
    path: ['commitment', 'list'],
    summary: 'Find commitment summaries by title, state, type, or linked record.',
    options: {
      query,
      limit,
      cursor,
      state: { type: 'string', value: '<state>', description: 'Only commitments in this state.' },
      type: { type: 'string', value: '<type>', description: 'Only commitments of this type.' },
      'goal-id': {
        type: 'string',
        value: '<id>',
        description: 'Only commitments linked to this goal ID.',
      },
      'period-id': {
        type: 'string',
        value: '<id>',
        description: 'Only commitments placed in this period ID.',
      },
      'resource-id': {
        type: 'string',
        value: '<id>',
        description: 'Only commitments linked to this resource ID.',
      },
      'topic-id': {
        type: 'string',
        value: '<id>',
        description: 'Only commitments linked to this topic ID.',
      },
    },
    run: ({ backend, options }) => backend.get('/api/commitments', commitmentListRequest(options)),
  },
  {
    path: ['commitment', 'view'],
    summary: "Show one commitment's fields, links, notices, and read token.",
    id: 'commitment',
    run: ({ backend, positionals }) => backend.getById('commitments', positionals[0]!),
  },
  {
    path: ['period', 'list'],
    summary: 'Find period summaries by name, current dates, or university marking.',
    options: {
      query,
      limit,
      cursor,
      current: booleanOption('true selects periods containing today; false selects the rest.'),
      university: booleanOption('true selects university periods; false selects the rest.'),
    },
    run: ({ backend, options }) => backend.get('/api/periods', periodListRequest(options)),
  },
  {
    path: ['period', 'view'],
    summary: "Show one period's fields, commitments, totals, and read token.",
    id: 'period',
    run: ({ backend, positionals }) => backend.getById('periods', positionals[0]!),
  },
  {
    path: ['resource', 'list'],
    summary: 'Find resource summaries by title, exact URL, or evaluation presence.',
    options: {
      query,
      limit,
      cursor,
      url: {
        type: 'string',
        value: '<url>',
        description: 'Exact stored URL, including captures with no title.',
      },
      evaluated: booleanOption(
        'true selects resources with a latest evaluation; false selects the rest.',
      ),
    },
    run: ({ backend, options }) => backend.get('/api/resources', resourceListRequest(options)),
  },
  {
    path: ['resource', 'view'],
    summary: "Show one resource's fields, latest evaluation, links, and read token.",
    id: 'resource',
    run: ({ backend, positionals }) => backend.getById('resources', positionals[0]!),
  },
  {
    path: ['topic', 'list'],
    summary: 'Find topic summaries as roots, children, branches, or name matches.',
    options: {
      query,
      limit,
      cursor,
      'parent-id': {
        type: 'string',
        value: '<id>',
        description: 'List only the immediate children of this topic ID.',
      },
      'subtree-id': {
        type: 'string',
        value: '<id>',
        description: 'List this topic and all its descendants as one flat page.',
      },
    },
    run: ({ backend, options }) => backend.get('/api/topics', topicListRequest(options)),
  },
  {
    path: ['topic', 'view'],
    summary: "Show one topic's parent, children, links, and read token.",
    id: 'topic',
    run: ({ backend, positionals }) => backend.getById('topics', positionals[0]!),
  },
];

type CommandOptions = Record<string, string | boolean | undefined>;
type ReadArguments = Record<string, string | number | boolean>;

function goalListRequest(options: CommandOptions): ReadArguments {
  return listRequest(options, { query: 'query' });
}

function commitmentListRequest(options: CommandOptions): ReadArguments {
  return listRequest(options, {
    query: 'query',
    state: 'state',
    type: 'type',
    'goal-id': 'goal_id',
    'period-id': 'period_id',
    'resource-id': 'resource_id',
    'topic-id': 'topic_id',
  });
}

function periodListRequest(options: CommandOptions): ReadArguments {
  return listRequest(options, { query: 'query' }, { current: 'current', university: 'university' });
}

function resourceListRequest(options: CommandOptions): ReadArguments {
  return listRequest(options, { query: 'query', url: 'url' }, { evaluated: 'evaluated' });
}

function topicListRequest(options: CommandOptions): ReadArguments {
  return listRequest(options, {
    query: 'query',
    'parent-id': 'parent_id',
    'subtree-id': 'subtree_id',
  });
}

/** Turns flag names into the read arguments the backend's list routes take. */
function listRequest(
  options: CommandOptions,
  textFields: Record<string, string>,
  booleanFields: Record<string, string> = {},
): ReadArguments {
  const request: ReadArguments = {};
  for (const [flag, argument] of Object.entries(textFields)) {
    const value = options[flag];
    if (typeof value === 'string') request[argument] = value;
  }
  for (const [flag, argument] of Object.entries(booleanFields)) {
    const value = options[flag];
    if (typeof value === 'string') request[argument] = booleanValue(flag, value);
  }
  if (typeof options.limit === 'string') request.limit = pageLimit(options.limit);
  if (typeof options.cursor === 'string') request.cursor = options.cursor;
  return request;
}

function booleanValue(flag: string, value: string): boolean {
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new UsageError(`--${flag} must be true or false.`);
}

function pageLimit(value: string): number {
  const limit = Number(value);
  if (!Number.isInteger(limit)) throw new UsageError('--limit must be a whole number.');
  return limit;
}

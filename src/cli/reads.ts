import { commandHandler, type CommandOptions } from './commands.js';
import { UsageError } from './errors.js';

/** Domain read handlers, keyed by the CLI form in the surface source. */
export const readHandlers = {
  overview: commandHandler(({ backend }) => backend.get('/api/overview')),
  'career-direction view': commandHandler(({ backend }) => backend.get('/api/career-direction')),
  'goal list': commandHandler(({ backend, options }) =>
    backend.get('/api/goals', goalListRequest(options)),
  ),
  'goal view': commandHandler(({ backend, positionals }) =>
    backend.getById('goals', positionals[0]!),
  ),
  'commitment list': commandHandler(({ backend, options }) =>
    backend.get('/api/commitments', commitmentListRequest(options)),
  ),
  'commitment view': commandHandler(({ backend, positionals }) =>
    backend.getById('commitments', positionals[0]!),
  ),
  'period list': commandHandler(({ backend, options }) =>
    backend.get('/api/periods', periodListRequest(options)),
  ),
  'period view': commandHandler(({ backend, positionals }) =>
    backend.getById('periods', positionals[0]!),
  ),
  'resource list': commandHandler(({ backend, options }) =>
    backend.get('/api/resources', resourceListRequest(options)),
  ),
  'resource view': commandHandler(({ backend, positionals }) =>
    backend.getById('resources', positionals[0]!),
  ),
  'topic list': commandHandler(({ backend, options }) =>
    backend.get('/api/topics', topicListRequest(options)),
  ),
  'topic view': commandHandler(({ backend, positionals }) =>
    backend.getById('topics', positionals[0]!),
  ),
};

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

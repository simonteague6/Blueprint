import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { ListCommitmentsRequest } from '../operations/commitments.js';
import type { ListGoalsRequest } from '../operations/goals.js';
import { applyChangesRequest } from '../operations/operations.js';
import type { ListPeriodsRequest } from '../operations/periods.js';
import type { ListResourcesRequest } from '../operations/resources.js';
import type { ListTopicsRequest } from '../operations/topics.js';
import type { Operations } from '../operations/types.js';
import { uiDir } from '../paths.js';
import { StatusSchema, type Status } from '../shared/status.js';

function listTopicsRequest(url: URL): ListTopicsRequest {
  const request: ListTopicsRequest = {};
  const parentId = url.searchParams.get('parent_id');
  if (parentId !== null) request.parent_id = parentId;
  const subtreeId = url.searchParams.get('subtree_id');
  if (subtreeId !== null) request.subtree_id = subtreeId;
  const query = url.searchParams.get('query');
  if (query !== null) request.query = query;
  const limit = url.searchParams.get('limit');
  if (limit !== null) request.limit = Number(limit);
  const cursor = url.searchParams.get('cursor');
  if (cursor !== null) request.cursor = cursor;
  return request;
}

function listGoalsRequest(url: URL): ListGoalsRequest {
  const request: ListGoalsRequest = {};
  const query = url.searchParams.get('query');
  if (query !== null) request.query = query;
  const limit = url.searchParams.get('limit');
  if (limit !== null) request.limit = Number(limit);
  const cursor = url.searchParams.get('cursor');
  if (cursor !== null) request.cursor = cursor;
  return request;
}

function listCommitmentsRequest(url: URL): ListCommitmentsRequest {
  const request: ListCommitmentsRequest = {};
  const query = url.searchParams.get('query');
  if (query !== null) request.query = query;
  const state = url.searchParams.get('state');
  if (state !== null) request.state = state as ListCommitmentsRequest['state'];
  const type = url.searchParams.get('type');
  if (type !== null) request.type = type as ListCommitmentsRequest['type'];
  for (const field of ['goal_id', 'period_id', 'resource_id', 'topic_id'] as const) {
    const value = url.searchParams.get(field);
    if (value !== null) request[field] = value;
  }
  const limit = url.searchParams.get('limit');
  if (limit !== null) request.limit = Number(limit);
  const cursor = url.searchParams.get('cursor');
  if (cursor !== null) request.cursor = cursor;
  return request;
}

function listResourcesRequest(url: URL): ListResourcesRequest {
  const request: ListResourcesRequest = {};
  const query = url.searchParams.get('query');
  if (query !== null) request.query = query;
  const storedUrl = url.searchParams.get('url');
  if (storedUrl !== null) request.url = storedUrl;
  const evaluated = url.searchParams.get('evaluated');
  if (evaluated === 'true' || evaluated === 'false') request.evaluated = evaluated === 'true';
  const limit = url.searchParams.get('limit');
  if (limit !== null) request.limit = Number(limit);
  const cursor = url.searchParams.get('cursor');
  if (cursor !== null) request.cursor = cursor;
  return request;
}

function listPeriodsRequest(url: URL): ListPeriodsRequest {
  const request: ListPeriodsRequest = {};
  const query = url.searchParams.get('query');
  if (query !== null) request.query = query;
  for (const field of ['current', 'university'] as const) {
    const value = url.searchParams.get(field);
    if (value !== null) request[field] = value === 'true';
  }
  const limit = url.searchParams.get('limit');
  if (limit !== null) request.limit = Number(limit);
  const cursor = url.searchParams.get('cursor');
  if (cursor !== null) request.cursor = cursor;
  return request;
}

function badRequest(message: string) {
  return { error: { code: 'VALIDATION_ERROR', message } };
}

export function createApp(status: Status, operations: Operations): Hono {
  const app = new Hono();

  app.get('/api/status', (c) => c.json(StatusSchema.parse(status)));

  app.get('/api/overview', (c) => c.json(operations.getOverview({})));

  app.get('/api/career-direction', (c) => c.json(operations.getCareerDirection()));

  app.get('/api/goals', (c) => c.json(operations.listGoals(listGoalsRequest(new URL(c.req.url)))));

  app.get('/api/goals/:id', (c) => {
    const result = operations.getGoal(c.req.param('id'));
    if ('error' in result && result.error.code === 'NOT_FOUND') return c.json(result, 404);
    return c.json(result);
  });

  app.get('/api/commitments', (c) =>
    c.json(operations.listCommitments(listCommitmentsRequest(new URL(c.req.url)))),
  );

  app.get('/api/commitments/:id', (c) => {
    const result = operations.getCommitment(c.req.param('id'));
    if ('error' in result && result.error.code === 'NOT_FOUND') return c.json(result, 404);
    return c.json(result);
  });

  app.get('/api/resources', (c) => {
    const url = new URL(c.req.url);
    const evaluated = url.searchParams.get('evaluated');
    if (evaluated !== null && evaluated !== 'true' && evaluated !== 'false') {
      return c.json(badRequest('evaluated must be true or false.'));
    }
    return c.json(operations.listResources(listResourcesRequest(url)));
  });

  app.get('/api/resources/:id', (c) => {
    const result = operations.getResource(c.req.param('id'));
    if ('error' in result && result.error.code === 'NOT_FOUND') return c.json(result, 404);
    return c.json(result);
  });

  app.get('/api/periods', (c) =>
    c.json(operations.listPeriods(listPeriodsRequest(new URL(c.req.url)))),
  );

  app.get('/api/periods/:id', (c) => {
    const result = operations.getPeriod(c.req.param('id'));
    if ('error' in result && result.error.code === 'NOT_FOUND') return c.json(result, 404);
    return c.json(result);
  });

  app.get('/api/topics', (c) =>
    c.json(operations.listTopics(listTopicsRequest(new URL(c.req.url)))),
  );

  app.get('/api/topics/outline', (c) => c.json(operations.getTopicOutline()));

  app.get('/api/topics/:id', (c) => {
    const result = operations.getTopic(c.req.param('id'));
    if ('error' in result && result.error.code === 'NOT_FOUND') return c.json(result, 404);
    return c.json(result);
  });

  app.post('/api/apply', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(badRequest('The request body must be valid JSON.'), 400);
    }
    const parsed = applyChangesRequest.safeParse(body);
    if (!parsed.success) {
      return c.json(badRequest(parsed.error.issues[0]?.message ?? 'Invalid request body.'), 400);
    }
    return c.json(operations.applyChanges(parsed.data));
  });

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

  app.use('/*', serveStatic({ root: uiDir }));
  app.get('*', serveStatic({ root: uiDir, path: 'index.html' }));

  return app;
}

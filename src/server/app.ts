import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { statSync } from 'node:fs';
import path from 'node:path';
import type { Dataset } from '../db/database.js';
import type { ListCommitmentsRequest } from '../operations/commitments.js';
import type { ListGoalsRequest } from '../operations/goals.js';
import type { ApplyChangesRequest } from '../operations/operations.js';
import type { ListPeriodsRequest } from '../operations/periods.js';
import type { ListResourcesRequest } from '../operations/resources.js';
import type { ListTopicsRequest } from '../operations/topics.js';
import type { Operations } from '../operations/types.js';
import { uiDir } from '../paths.js';
import { StatusSchema, type Status } from '../shared/status.js';
import { version } from '../version.js';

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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createApp(
  status: Status,
  operations: Operations,
  dataset?: Pick<Dataset, 'snapshotTo' | 'verifyRestoreCandidate'>,
): Hono {
  const app = new Hono();

  app.get('/api/status', (c) => c.json(StatusSchema.parse(status)));

  app.post('/api/backup', async (c) => {
    if (!dataset) return c.json(badRequest('Backups are not available from this backend.'), 400);

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(badRequest('The request body must be valid JSON.'), 400);
    }
    const requested =
      typeof body === 'object' && body !== null && 'file' in body
        ? (body as { file?: unknown }).file
        : undefined;
    if (typeof requested !== 'string' || !path.isAbsolute(requested)) {
      return c.json(badRequest('The request body must name an absolute "file" path.'), 400);
    }

    try {
      const file = path.resolve(requested);
      const snapshot = await dataset.snapshotTo(file, c.req.raw.signal);
      return c.json({
        file,
        bytes: snapshot.bytes,
        dataset_id: snapshot.datasetId,
        app_version: version,
        schema_version: snapshot.schemaVersion,
        verified: true,
      });
    } catch (error) {
      return c.json(badRequest(errorMessage(error)), 400);
    }
  });

  app.post('/api/restore', async (c) => {
    if (!dataset) return c.json(badRequest('Restores are not available from this backend.'), 400);

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(badRequest('The request body must be valid JSON.'), 400);
    }
    const request =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const requested = request.file;
    const preRestore = request.pre_restore_file ?? null;
    if (typeof requested !== 'string' || !path.isAbsolute(requested)) {
      return c.json(badRequest('The request body must name an absolute "file" path.'), 400);
    }
    if (preRestore !== null && (typeof preRestore !== 'string' || !path.isAbsolute(preRestore))) {
      return c.json(
        badRequest('"pre_restore_file" must be an absolute path or null when the dataset is new.'),
        400,
      );
    }

    try {
      const file = path.resolve(requested);
      const candidate = dataset.verifyRestoreCandidate(file);
      let preRestoreFile: string | null = null;
      if (preRestore !== null) {
        preRestoreFile = path.resolve(preRestore);
        await dataset.snapshotTo(preRestoreFile, c.req.raw.signal);
      }
      return c.json({
        file,
        bytes: statSync(file).size,
        dataset_id: candidate.datasetId,
        app_version: version,
        schema_version: candidate.schemaVersion,
        verified: true,
        pre_restore_file: preRestoreFile,
      });
    } catch (error) {
      return c.json(badRequest(errorMessage(error)), 400);
    }
  });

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
    return c.json(operations.applyChanges(body as ApplyChangesRequest));
  });

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

  app.use('/*', serveStatic({ root: uiDir }));
  app.get('*', serveStatic({ root: uiDir, path: 'index.html' }));

  return app;
}

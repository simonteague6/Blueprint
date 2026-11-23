import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { uiDir } from '../paths.js';
import { StatusSchema, type Status } from '../shared/status.js';

export function createApp(status: Status): Hono {
  const app = new Hono();

  app.get('/api/status', (c) => c.json(StatusSchema.parse(status)));
  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

  app.use('/*', serveStatic({ root: uiDir }));
  app.get('*', serveStatic({ root: uiDir, path: 'index.html' }));

  return app;
}

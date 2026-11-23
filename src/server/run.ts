import { serve, type ServerType } from '@hono/node-server';
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { defaultDataDir } from '../data-dir.js';
import { openDatabase } from '../db/database.js';
import { version } from '../version.js';
import { createApp } from './app.js';

export const DEFAULT_PORT = 4321;

export interface RunServerOptions {
  dataDir?: string;
  port?: number;
}

/**
 * Owns the dataset and serves the SPA and local API until the process is stopped.
 * `blueprint serve` runs this in the foreground; ticket #41 will spawn `__serve` detached.
 */
export async function runServer(options: RunServerOptions = {}): Promise<void> {
  const dataDir = options.dataDir ? path.resolve(options.dataDir) : defaultDataDir();
  const dbPath = path.join(dataDir, 'blueprint.db');
  mkdirSync(dataDir, { recursive: true });

  const sqlite = openDatabase(dbPath);
  const app = createApp({ version, dataDir, dbPath });

  let server: ServerType;
  const address = await new Promise<AddressInfo>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server = serve(
      { fetch: app.fetch, hostname: '127.0.0.1', port: options.port ?? DEFAULT_PORT },
      resolve,
    );
    server.once('error', onError);
    server.once('listening', () => server.off('error', onError));
  });

  console.log(`Blueprint ${version} is running at http://127.0.0.1:${address.port}`);

  const shutdown = () => {
    server.close(() => {
      sqlite.close();
      process.exit(0);
    });
    if ('closeIdleConnections' in server) server.closeIdleConnections();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

import { serve, type ServerType } from '@hono/node-server';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { resolveDataDir } from '../data-dir.js';
import {
  inspectOwnership,
  removeOwnership,
  removeUnreadableOwnership,
  tryClaimOwnership,
  urlForPort,
  writeOwnership,
  type Ownership,
} from '../daemon/ownership.js';
import { openDatabase } from '../db/database.js';
import { type Status } from '../shared/status.js';
import { version } from '../version.js';
import { createApp } from './app.js';
import { DEFAULT_PORT } from './config.js';

export { DEFAULT_PORT };
export const DEFAULT_HOST = '127.0.0.1';
const CLAIM_TIMEOUT_MS = 15_000;

export interface RunServerOptions {
  dataDir?: string;
  /** Explicit port. When omitted, the default port falls back to a free one if taken. */
  port?: number;
  /** Interface to bind. Loopback only, except `0.0.0.0` for containers (enforced by the CLI). */
  host?: string;
}

/**
 * Owns the dataset and serves the SPA and local API until the process is stopped.
 * `serve --foreground` and the detached internal `__serve` both run this.
 *
 * If another live backend already owns the data dir, this process reuses it,
 * prints its URL, and returns without opening the database.
 */
export async function runServer(options: RunServerOptions = {}): Promise<void> {
  const dataDir = resolveDataDir(options.dataDir);
  const dbPath = path.join(dataDir, 'blueprint.db');
  const host = options.host ?? DEFAULT_HOST;
  mkdirSync(dataDir, { recursive: true });

  const ownership = await claimOwnership(dataDir);
  if (!ownership) return;

  let sqlite: ReturnType<typeof openDatabase> | undefined;
  let server: ServerType | undefined;
  try {
    const status: Status = {
      version,
      dataDir,
      dbPath,
      host,
      instance: ownership.instance,
      pid: process.pid,
      startedAt: ownership.startedAt,
    };
    sqlite = openDatabase(dbPath);
    const app = createApp(status);

    const listening = await listenWithFallback(app.fetch, options.port, host);
    server = listening.server;
    status.host = listening.address.address;
    // A stopped backend must refuse new requests quickly instead of holding idle sockets.
    if ('keepAliveTimeout' in server) server.keepAliveTimeout = 1_000;
    if ('headersTimeout' in server) server.headersTimeout = 2_000;

    ownership.port = listening.address.port;
    writeOwnership(dataDir, ownership);

    console.log(
      `Blueprint ${version} is running at ${urlForPort(listening.address.port)} (pid ${process.pid})`,
    );
  } catch (error) {
    if (server) server.close();
    sqlite?.close();
    removeOwnership(dataDir, ownership.instance);
    throw error;
  }

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    removeOwnership(dataDir, ownership.instance);
    server.close(() => {
      sqlite.close();
      process.exit(0);
    });
    if ('closeIdleConnections' in server) server.closeIdleConnections();
    if ('closeAllConnections' in server) server.closeAllConnections();
    // A stuck connection must not keep the process alive after an explicit stop.
    setTimeout(() => process.exit(0), 2_000).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

/** Claims the dataset's single-owner record, or returns null after reusing a live owner. */
async function claimOwnership(dataDir: string): Promise<Ownership | undefined> {
  const deadline = Date.now() + CLAIM_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const state = await inspectOwnership(dataDir);

    if (state.kind === 'running') {
      console.log(
        `Blueprint ${version} is already running at ${urlForPort(state.owner.port!)} (pid ${state.owner.pid})`,
      );
      return undefined;
    }

    if (state.kind === 'stale') {
      if (state.owner) removeOwnership(dataDir, state.owner.instance);
      else removeUnreadableOwnership(dataDir);
      continue;
    }

    if (state.kind === 'starting') {
      await sleep(100);
      continue;
    }

    const candidate: Ownership = {
      instance: randomUUID(),
      pid: process.pid,
      port: null,
      startedAt: new Date().toISOString(),
      version,
      dataDir,
      detached: process.env.BLUEPRINT_DETACHED === '1',
    };
    if (tryClaimOwnership(dataDir, candidate)) return candidate;
    await sleep(50);
  }

  throw new Error(`Another Blueprint process is starting for ${dataDir} but did not become ready.`);
}

interface Listening {
  server: ServerType;
  address: AddressInfo;
}

async function listenWithFallback(
  fetch: Parameters<typeof serve>[0]['fetch'],
  requestedPort: number | undefined,
  host: string,
): Promise<Listening> {
  const port = requestedPort ?? DEFAULT_PORT;
  try {
    return await listen(fetch, port, host);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EADDRINUSE') throw error;
    if (requestedPort !== undefined) {
      throw new Error(
        `Port ${port} is already in use. Choose a different --port or stop the process using it.`,
      );
    }
    // The default port may be taken by an unrelated process; any free port will do.
    console.error(`Default port ${DEFAULT_PORT} is in use; using a free port instead.`);
    return await listen(fetch, 0, host);
  }
}

function listen(
  fetch: Parameters<typeof serve>[0]['fetch'],
  port: number,
  hostname: string,
): Promise<Listening> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    const server = serve({ fetch, hostname, port }, (address) => {
      server.off('error', onError);
      resolve({ server, address });
    });
    server.once('error', onError);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

import { existsSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { startServe, type ServeProcess } from './harness.js';

const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  .version as string;

describe('blueprint serve', () => {
  let serve: ServeProcess | undefined;

  afterEach(async () => {
    await serve?.stop();
    if (serve) await rm(serve.dataDir, { recursive: true, force: true });
    serve = undefined;
  });

  it('creates the dataset and serves status and the built page over loopback', async () => {
    serve = await startServe();

    expect(new URL(serve.url).hostname).toBe('127.0.0.1');
    expect(serve.dbPath.startsWith(serve.dataDir + path.sep)).toBe(true);
    expect(existsSync(serve.dbPath)).toBe(true);

    const sqlite = new Database(serve.dbPath);
    const tables = sqlite
      .prepare("select name from sqlite_master where type = 'table'")
      .all() as Array<{ name: string }>;
    sqlite.close();
    expect(tables.map((table) => table.name)).toContain('app_meta');

    const statusResponse = await serve.fetch('/api/status');
    expect(statusResponse.status).toBe(200);
    const status = (await statusResponse.json()) as Record<string, unknown>;
    expect(status).toMatchObject({
      version: packageVersion,
      dataDir: serve.dataDir,
      dbPath: serve.dbPath,
    });
    expect(status.instance).toEqual(expect.any(String));
    expect(status.pid).toBeGreaterThan(0);
    expect(Date.parse(status.startedAt as string)).not.toBeNaN();
    expect(Number(new URL(serve.url).port)).toBeGreaterThan(0);

    const pageResponse = await serve.fetch('/');
    expect(pageResponse.status).toBe(200);
    const page = await pageResponse.text();
    expect(page).toContain('Blueprint');
    expect(page).toContain(packageVersion);

    const assetPath = page.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
    expect(assetPath).toBeDefined();
    const assetResponse = await serve.fetch(assetPath!);
    expect(assetResponse.status).toBe(200);
    expect(assetResponse.headers.get('content-type')).toContain('javascript');

    const clientRoute = await serve.fetch('/some/client/route');
    expect(clientRoute.status).toBe(200);
    expect(await clientRoute.text()).toContain('Blueprint');
  });
});

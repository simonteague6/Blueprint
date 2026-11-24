import { rm } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { startServe, type ServeProcess } from './harness.js';

describe('knowledge persistence over the served app', () => {
  let serve: ServeProcess | undefined;
  let dataDir: string | undefined;

  afterEach(async () => {
    await serve?.stop();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
    serve = undefined;
    dataDir = undefined;
  });

  it('keeps a topic added through the api after a restart', async () => {
    serve = await startServe();
    dataDir = serve.dataDir;

    const created = await serve.fetch('/api/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        read_tokens: [],
        changes: [{ op: 'create_topic', data: { name: 'Rust' } }],
      }),
    });
    expect(created.status).toBe(200);
    expect(await created.json()).toMatchObject({ applied: true });

    const listed = (await (await serve.fetch('/api/topics')).json()) as {
      items: Array<{ id: string; name: string }>;
    };
    expect(listed.items.map((item) => item.name)).toEqual(['Rust']);

    await serve.stop();
    serve = await startServe({ dataDir });

    const reloaded = (await (await serve.fetch('/api/topics')).json()) as {
      items: Array<{ id: string; name: string }>;
    };
    expect(reloaded.items.map((item) => item.name)).toEqual(['Rust']);
  });
});

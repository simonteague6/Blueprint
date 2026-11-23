import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli, waitFor } from './harness.js';
import { startMcp, type McpClient } from './mcp-client.js';

const fakeBackendPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'fake-backend.mjs',
);

const noDbImportsPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'no-db-imports.mjs',
);

interface BackendRecord {
  instance: string;
  pid: number;
  port: number | null;
  startedAt: string;
  version: string;
  dataDir: string;
}

function readBackend(dataDir: string): BackendRecord {
  return JSON.parse(readFileSync(path.join(dataDir, 'backend.json'), 'utf8')) as BackendRecord;
}

function contentText(frame: Awaited<ReturnType<McpClient['callTool']>>): string {
  const result = frame.result as { content: Array<{ type: string; text?: string }> };
  return result.content.map((item) => item.text ?? '').join('\n');
}

describe('blueprint mcp', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function temporaryDataDir(): Promise<string> {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-mcp-'));
    cleanups.push(async () => {
      await runCli(['stop', '--data-dir', dataDir]).catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true });
    });
    return dataDir;
  }

  async function adapter(dataDir: string, nodeArgs: string[] = []): Promise<McpClient> {
    const client = startMcp(dataDir, [], nodeArgs);
    cleanups.push(async () => {
      client.kill();
      await client.waitForExit(5_000).catch(() => undefined);
    });
    return client;
  }

  async function packageVersion(): Promise<string> {
    const result = await runCli(['--version'], { timeoutMs: 10_000 });
    return result.stdout.trim();
  }

  async function fakeBackend(
    dataDir: string,
    backendVersion: string,
  ): Promise<{ url: string; stop: () => Promise<void> }> {
    const child = spawn(process.execPath, [fakeBackendPath, dataDir, backendVersion], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      output += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      errors += chunk;
    });
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    const url = await waitFor(
      () => output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0],
      `fake backend did not report a URL:\n${output}${errors}`,
      10_000,
    );
    return {
      url,
      stop: async () => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        child.kill('SIGTERM');
        await exited;
      },
    };
  }

  it('completes the MCP handshake and proxies status to the backend it starts', async () => {
    const version = await packageVersion();
    const dataDir = await temporaryDataDir();
    const client = await adapter(dataDir);

    const init = await client.initialize();
    const initialized = init.result as {
      protocolVersion: string;
      serverInfo: { name: string; version: string };
      instructions: string;
    };
    expect(initialized.protocolVersion).toBe('2025-11-25');
    expect(initialized.serverInfo.version).toBe(version);
    expect(initialized.instructions).toContain('Blueprint');

    const tools = await client.listTools();
    const listed = tools.result as { tools: Array<{ name: string; description: string }> };
    expect(listed.tools.map((tool) => tool.name)).toContain('blueprint_status');

    const call = await client.callTool('blueprint_status');
    expect(call.error).toBeUndefined();
    const result = call.result as { isError?: boolean };
    expect(result.isError).not.toBe(true);
    const status = JSON.parse(contentText(call)) as {
      version: string;
      dataDir: string;
      pid: number;
      instance: string;
    };
    expect(status.dataDir).toBe(dataDir);
    expect(status.version).toBe(version);

    const backend = readBackend(dataDir);
    expect(status).toMatchObject({ pid: backend.pid, instance: backend.instance });
    expect(existsSync(path.join(dataDir, 'blueprint.db'))).toBe(true);

    // stdout is the protocol channel; diagnostics such as the backend URL go to stderr.
    expect(client.stdoutLines.length).toBeGreaterThan(0);
    for (const line of client.stdoutLines) {
      expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
    }
    expect(client.stderr).toContain('Blueprint MCP adapter');
  });

  it('ships an instructions opening that stands alone in a short client window', async () => {
    const dataDir = await temporaryDataDir();
    const client = await adapter(dataDir);

    const init = await client.initialize();
    const { instructions } = init.result as { instructions: string };

    // Codex keeps roughly the first 512 characters, so the opening must orient on its own.
    expect(instructions.length).toBeLessThanOrEqual(512);
    expect(instructions.trim()).toBe(instructions);
    expect(instructions).toContain('Blueprint');
    expect(instructions).toContain('local');
    expect(instructions).toMatch(/propose|agree|consent/i);
    expect(instructions).not.toMatch(/still being specified|TODO|placeholder/i);
  });

  it('registers an explicit-start prompt the learner can invoke', async () => {
    const dataDir = await temporaryDataDir();
    const client = await adapter(dataDir);
    await client.initialize();

    const listed = await client.listPrompts();
    const prompts = (listed.result as { prompts: Array<{ name: string; description: string }> })
      .prompts;
    const start = prompts.find((prompt) => prompt.name === 'start_session');
    expect(start).toBeDefined();
    expect(start?.description).toMatch(/session|start/i);

    const fetched = await client.getPrompt('start_session');
    expect(fetched.error).toBeUndefined();
    const messages = (
      fetched.result as { messages: Array<{ role: string; content: { text: string } }> }
    ).messages;
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]?.role).toBe('user');
    expect(messages[0]?.content.text).toContain('Blueprint');
    expect(messages[0]?.content.text).toContain('blueprint_status');
    expect(messages[0]?.content.text).toMatch(/ask|agree/i);
  });

  it('shares one backend between two adapters running at once', async () => {
    const dataDir = await temporaryDataDir();
    const first = await adapter(dataDir);
    const second = await adapter(dataDir);

    await Promise.all([first.initialize(), second.initialize()]);
    const [a, b] = await Promise.all([
      first.callTool('blueprint_status'),
      second.callTool('blueprint_status'),
    ]);
    const statusOf = (frame: typeof a) =>
      JSON.parse(contentText(frame)) as { pid: number; instance: string; dataDir: string };

    expect(statusOf(a)).toMatchObject(statusOf(b));
    expect(statusOf(a).dataDir).toBe(dataDir);

    const backend = readBackend(dataDir);
    expect(statusOf(a)).toMatchObject({ pid: backend.pid, instance: backend.instance });
  });

  it('exits when the client closes stdin and leaves the backend running', async () => {
    const dataDir = await temporaryDataDir();
    const client = await adapter(dataDir);
    await client.initialize();
    const call = await client.callTool('blueprint_status');
    expect((call.result as { isError?: boolean }).isError).not.toBe(true);

    const backend = readBackend(dataDir);
    expect(backend.port).not.toBeNull();
    const url = `http://127.0.0.1:${backend.port}`;

    client.closeStdin();
    const exit = await client.waitForExit(5_000);
    expect(exit).toEqual({ code: 0, signal: null });

    const response = await fetch(`${url}/api/status`, { signal: AbortSignal.timeout(5_000) });
    expect(response.status).toBe(200);
    expect((await response.json()) as { pid: number }).toMatchObject({ pid: backend.pid });
  });

  it('reports a clear, prompt error on the next call after the backend stops', async () => {
    const dataDir = await temporaryDataDir();
    const client = await adapter(dataDir);
    await client.initialize();
    await client.callTool('blueprint_status');

    const stopped = await runCli(['stop', '--data-dir', dataDir], { timeoutMs: 20_000 });
    expect(stopped.code, stopped.output).toBe(0);

    const startedAt = Date.now();
    const call = await client.callTool('blueprint_status', {}, 5_000);
    expect(Date.now() - startedAt).toBeLessThan(5_000);

    const result = call.result as { isError?: boolean };
    expect(result.isError).toBe(true);
    expect(contentText(call)).toContain('Blueprint has stopped');
    expect(contentText(call)).toContain('blueprint serve');

    expect(client.child.exitCode).toBeNull();
  });

  it('names both versions and how to fix a version-skewed backend', async () => {
    const version = await packageVersion();
    const dataDir = await temporaryDataDir();
    const fake = await fakeBackend(dataDir, '9.9.9');
    cleanups.push(async () => {
      await fake.stop();
    });

    const client = await adapter(dataDir);
    await client.initialize();
    await waitFor(
      () => (client.stderr.includes('version mismatch') ? true : undefined),
      `adapter did not report version skew:\n${client.stderr}`,
      5_000,
    );
    expect(client.stderr).toContain(version);
    expect(client.stderr).toContain('9.9.9');
    expect(client.stderr).toContain('blueprint stop');

    const call = await client.callTool('blueprint_status');
    const result = call.result as { isError?: boolean };
    expect(result.isError).toBe(true);
    expect(contentText(call)).toContain(version);
    expect(contentText(call)).toContain('9.9.9');
    expect(contentText(call)).toMatch(/blueprint stop|update/i);

    // The skewed backend keeps running; the adapter never replaces it silently.
    const response = await fetch(`${fake.url}/api/status`, {
      signal: AbortSignal.timeout(5_000),
    });
    expect(response.status).toBe(200);
    expect((await response.json()) as { version: string }).toMatchObject({ version: '9.9.9' });
  });

  it('lists the mcp command in the CLI help', async () => {
    const result = await runCli(['help'], { timeoutMs: 10_000 });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('mcp');
    expect(result.stdout).toContain('stdio MCP adapter');
  });

  it('keeps the backend database stack out of the adapter process', async () => {
    const dataDir = await temporaryDataDir();
    const client = await adapter(dataDir, ['--import', noDbImportsPath]);

    await client.initialize();
    const call = await client.callTool('blueprint_status');
    expect((call.result as { isError?: boolean }).isError).not.toBe(true);
    expect(client.stderr).not.toContain('FORBIDDEN IMPORT');
    expect(client.child.exitCode).toBeNull();
  });
});

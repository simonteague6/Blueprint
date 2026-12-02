import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cliPath } from './harness.js';

export interface JsonRpcFrame {
  jsonrpc: '2.0';
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface ToolCallOutcome {
  envelope: Record<string, unknown>;
  isError: boolean;
}

/** The text a tool result carried, joined across content blocks. */
export function toolText(frame: JsonRpcFrame): string {
  const result = frame.result as { content?: Array<{ type: string; text?: string }> } | undefined;
  return (result?.content ?? []).map((item) => item.text ?? '').join('\n');
}

/** A tool result's JSON envelope plus the transport-level error flag. */
export function toolEnvelope(frame: JsonRpcFrame): ToolCallOutcome {
  if (frame.error) throw new Error(`JSON-RPC error: ${frame.error.message}`);
  const text = toolText(frame);
  let envelope: unknown;
  try {
    envelope = JSON.parse(text);
  } catch {
    throw new Error(`Tool result was not a JSON envelope:\n${text}`);
  }
  if (typeof envelope !== 'object' || envelope === null || Array.isArray(envelope)) {
    throw new Error(`Tool result was not a JSON object:\n${text}`);
  }
  return {
    envelope: envelope as Record<string, unknown>,
    isError: (frame.result as { isError?: boolean }).isError === true,
  };
}

interface Pending {
  resolve: (frame: JsonRpcFrame) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * A scripted MCP client speaking newline-delimited JSON-RPC to a real
 * `blueprint mcp` process over stdio, exactly as an agent client would.
 */
export class McpClient {
  readonly child: ChildProcessWithoutNullStreams;
  readonly dataDir: string;
  /** Every line the adapter wrote to stdout, for log-hygiene assertions. */
  readonly stdoutLines: string[] = [];
  stderr = '';

  private buffer = '';
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  private exitResult?: { code: number | null; signal: NodeJS.Signals | null };

  constructor(dataDir: string, args: string[] = [], nodeArgs: string[] = []) {
    if (!existsSync(cliPath)) {
      throw new Error(`Missing ${cliPath}. Run "npm run build" before the process tests.`);
    }
    this.dataDir = dataDir;
    this.child = spawn(
      process.execPath,
      [...nodeArgs, cliPath, 'mcp', '--data-dir', dataDir, ...args],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );

    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk: string) => {
      this.stderr += chunk;
    });

    this.exited = new Promise((resolve) => {
      this.child.once('exit', (code, signal) => {
        this.exitResult = { code, signal };
        for (const request of this.pending.values()) {
          clearTimeout(request.timer);
          request.reject(
            new Error(
              `blueprint mcp exited (code ${code}, signal ${signal}) before replying.\n${this.stderr}`,
            ),
          );
        }
        this.pending.clear();
        resolve({ code, signal });
      });
    });
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      this.stdoutLines.push(line);

      let frame: JsonRpcFrame;
      try {
        frame = JSON.parse(line) as JsonRpcFrame;
      } catch {
        // A malformed frame cannot match a request; stdoutLines exposes it to tests.
        continue;
      }
      if (frame.id === undefined) continue;
      const request = this.pending.get(frame.id);
      if (!request) continue;
      this.pending.delete(frame.id);
      clearTimeout(request.timer);
      request.resolve(frame);
    }
  }

  request(method: string, params?: unknown, timeoutMs = 10_000): Promise<JsonRpcFrame> {
    const id = this.nextId++;
    const message = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new Error(
            `No reply to ${method} within ${timeoutMs}ms.\nstderr:\n${this.stderr}\nstdout:\n${this.stdoutLines.join('\n')}`,
          ),
        );
      }, timeoutMs);
      timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(message + '\n');
    });
  }

  notify(method: string, params?: unknown): void {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async initialize(): Promise<JsonRpcFrame> {
    const response = await this.request('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'blueprint-test-client', version: '0.0.0' },
    });
    this.notify('notifications/initialized');
    return response;
  }

  async listTools(): Promise<JsonRpcFrame> {
    return this.request('tools/list', {});
  }

  async listPrompts(): Promise<JsonRpcFrame> {
    return this.request('prompts/list', {});
  }

  async getPrompt(name: string, args: Record<string, string> = {}): Promise<JsonRpcFrame> {
    return this.request('prompts/get', { name, arguments: args });
  }

  async callTool(
    name: string,
    args: Record<string, unknown> = {},
    timeoutMs = 10_000,
  ): Promise<JsonRpcFrame> {
    return this.request('tools/call', { name, arguments: args }, timeoutMs);
  }

  closeStdin(): void {
    this.child.stdin.end();
  }

  waitForExit(timeoutMs = 5_000): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
    if (this.exitResult) return Promise.resolve(this.exitResult);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(
            `blueprint mcp did not exit within ${timeoutMs}ms.\nstderr:\n${this.stderr}\nstdout:\n${this.stdoutLines.join('\n')}`,
          ),
        );
      }, timeoutMs);
      timer.unref();
      void this.exited.then((result) => {
        clearTimeout(timer);
        resolve(result);
      });
    });
  }

  kill(): void {
    if (!this.exitResult) this.child.kill('SIGKILL');
  }
}

export function startMcp(dataDir: string, args: string[] = [], nodeArgs: string[] = []): McpClient {
  return new McpClient(dataDir, args, nodeArgs);
}

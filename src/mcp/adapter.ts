import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import { ensureBackend } from '../daemon/lifecycle.js';
import { StatusSchema, type Status } from '../shared/status.js';
import { version } from '../version.js';

const HTTP_TIMEOUT_MS = 2_000;

const INSTRUCTIONS = `Blueprint is a local learning tracker that preserves a learner's direction, commitments, and self-reported knowledge. This MCP server is a thin local adapter over the one backend that owns the dataset; nothing leaves this machine. Tool contracts and full agent guidance are still being specified.`;

const STOPPED_MESSAGE = 'Blueprint has stopped; run `blueprint serve` to restart it.';

export interface McpAdapterOptions {
  dataDir: string;
  /** Forwarded when this adapter has to start the backend. */
  port?: number;
  /** Forwarded when this adapter has to start the backend (containers bind 0.0.0.0). */
  host?: string;
}

/**
 * Serves Blueprint over MCP stdio, proxying to the shared backend on loopback.
 * Starts or reuses the backend, and exits when the client closes stdin.
 */
export async function runMcpAdapter(options: McpAdapterOptions): Promise<void> {
  let backendUrl: string | undefined;
  let startupFailure: string | undefined;

  try {
    backendUrl = await ensureBackend({
      dataDir: options.dataDir,
      port: options.port,
      host: options.host,
    });
    console.error(`Blueprint MCP adapter ${version}: using backend ${backendUrl}`);
  } catch (error) {
    startupFailure = `Blueprint could not start: ${messageOf(error)}`;
    console.error(startupFailure);
  }

  if (backendUrl) {
    try {
      const status = await fetchStatus(backendUrl);
      if (status.version !== version) console.error(versionMismatch(status.version));
    } catch (error) {
      // The handshake still succeeds; the next tool call reports the stoppage.
      console.error(`${STOPPED_MESSAGE} (${messageOf(error)})`);
    }
  }

  const server = new McpServer(
    { name: 'blueprint', version },
    { instructions: INSTRUCTIONS, capabilities: { tools: {} } },
  );

  server.registerTool(
    'blueprint_status',
    {
      title: 'Blueprint status',
      // Temporary probe that proves the adapter-to-backend seam; MCP tool contracts land with the MCP area.
      description:
        'Read-only status of the running Blueprint backend. Temporary tool for the platform adapter; the final tool surface is still being specified.',
      inputSchema: z.object({}),
    },
    async () => {
      if (!backendUrl) {
        return toolError(startupFailure ?? 'Blueprint is not available.');
      }
      try {
        const status = await fetchStatus(backendUrl);
        if (status.version !== version) return toolError(versionMismatch(status.version));
        return { content: [{ type: 'text' as const, text: JSON.stringify(status) }] };
      } catch (error) {
        console.error(`Blueprint backend request failed: ${messageOf(error)}`);
        return toolError(STOPPED_MESSAGE);
      }
    },
  );

  await server.connect(new StdioServerTransport());
}

function toolError(text: string) {
  return { content: [{ type: 'text' as const, text }], isError: true };
}

/** Bounded so a stopped or wedged backend can never hang the MCP session. */
async function fetchStatus(backendUrl: string): Promise<Status> {
  const response = await fetch(`${backendUrl}/api/status`, {
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`the backend returned HTTP ${response.status}`);
  return StatusSchema.parse(await response.json());
}

function versionMismatch(backendVersion: string): string {
  return (
    `Blueprint version mismatch: this MCP adapter is ${version}, but the running backend is ${backendVersion}. ` +
    'Run `blueprint stop` and start the adapter again, or update Blueprint so both use the same version.'
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { ensureBackend } from '../daemon/lifecycle.js';
import type { BackendTarget } from '../shared/backend-target.js';
import { StatusSchema } from '../shared/status.js';
import { version } from '../version.js';
import { createBackendClient, type BackendClient, type Envelope } from './backend.js';
import { PREAMBLE } from './preamble.js';
import { tools } from './tools/index.js';

const STOPPED_MESSAGE = 'Blueprint has stopped; run `blueprint serve` to restart it.';

export type McpAdapterOptions = BackendTarget;

/**
 * Serves Blueprint over MCP stdio, proxying to the shared backend on loopback.
 * Starts or reuses the backend, and exits when the client closes stdin.
 */
export async function runMcpAdapter(options: McpAdapterOptions): Promise<void> {
  let backend: BackendClient | undefined;
  let startupFailure: string | undefined;
  let versionSkew: string | undefined;

  try {
    const { url: backendUrl } = await ensureBackend(options);
    backend = createBackendClient(backendUrl);
    console.error(`Blueprint MCP adapter ${version}: using backend ${backendUrl}`);

    try {
      const status = StatusSchema.parse(await backend.get('/api/status'));
      if (status.version !== version) {
        versionSkew = versionMismatch(status.version);
        console.error(versionSkew);
      }
    } catch (error) {
      // The handshake still succeeds; the next tool call reports the stoppage.
      console.error(`${STOPPED_MESSAGE} (${messageOf(error)})`);
    }
  } catch (error) {
    startupFailure = `Blueprint could not start: ${messageOf(error)}`;
    console.error(startupFailure);
  }

  const server = new McpServer(
    { name: 'blueprint', version },
    { instructions: PREAMBLE, capabilities: { tools: {} } },
  );

  for (const definition of tools) {
    const allowed = Object.keys(definition.inputSchema.shape);
    server.registerTool(
      definition.name,
      {
        title: definition.title,
        description: definition.description,
        inputSchema: definition.inputSchema,
        ...(definition.readOnly ? { annotations: { readOnlyHint: true } } : {}),
      },
      async (args: Record<string, unknown>) => {
        if (!backend) return toolError(startupFailure ?? 'Blueprint is not available.');
        if (versionSkew) return toolError(versionSkew);

        const unknown = Object.keys(args).find((key) => !allowed.includes(key));
        if (unknown) {
          return toolResult({
            error: { code: 'VALIDATION_ERROR', message: `Unknown argument "${unknown}".` },
          });
        }

        try {
          return toolResult(await definition.run(args, backend));
        } catch (error) {
          console.error(`Blueprint backend request failed: ${messageOf(error)}`);
          return toolError(STOPPED_MESSAGE);
        }
      },
    );
  }

  await server.connect(new StdioServerTransport());
}

/** A backend envelope, marked as a tool error when it carries a failure. */
function toolResult(envelope: Envelope) {
  const failed = 'error' in envelope || envelope.applied === false;
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(envelope) }],
    ...(failed ? { isError: true } : {}),
  };
}

function toolError(text: string) {
  return { content: [{ type: 'text' as const, text }], isError: true };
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

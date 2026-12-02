import { readFile } from 'node:fs/promises';
import type { CommandDefinition, CommandOptions } from './commands.js';
import { UsageError } from './errors.js';

/** The one writer: the request is read before the backend connects and posted unchanged. */
export const applyCommands: readonly CommandDefinition[] = [
  {
    path: ['apply'],
    summary: 'Apply a batch of changes atomically from stdin or a file.',
    options: {
      file: {
        type: 'string',
        value: '<path>',
        description: 'Read the request from this file instead of stdin.',
      },
    },
    prepare: readRequest,
    run: ({ backend, input }) => backend.post('/api/apply', input),
  },
];

async function readRequest(options: CommandOptions): Promise<unknown> {
  const file = options.file;
  if (typeof file === 'string') {
    let body: string;
    try {
      body = await readFile(file, 'utf8');
    } catch (error) {
      throw new UsageError(`blueprint apply could not read "${file}": ${messageOf(error)}.`);
    }
    return parseRequest(body, `"${file}"`);
  }
  return parseRequest(await readStdin(), 'stdin');
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function parseRequest(body: string, source: string): unknown {
  if (body.trim() === '') {
    throw new UsageError(`blueprint apply needs a JSON request on ${source}.`);
  }
  try {
    return JSON.parse(body);
  } catch (error) {
    throw new UsageError(
      `blueprint apply could not parse the request from ${source}: ${messageOf(error)}.`,
    );
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

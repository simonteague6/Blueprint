import { parseArgs } from 'node:util';
import { ensureBackend } from '../daemon/lifecycle.js';
import { createBackendClient, type BackendClient, type Envelope } from '../mcp/backend.js';
import { parseRecordId, type IdKind } from '../operations/ids.js';
import type { BackendTarget } from '../shared/backend-target.js';
import { StatusSchema } from '../shared/status.js';
import { version } from '../version.js';
import { applyCommands } from './apply.js';
import { RefusalError, UsageError } from './errors.js';
import { readCommands } from './reads.js';

export interface CommandOption {
  type: 'string' | 'boolean';
  short?: string;
  /** Placeholder shown in usage, for example <text>. */
  value?: string;
  /** Value used when the flag is written without one, for example a bare boolean toggle. */
  bare?: string;
  description: string;
}

export type CommandOptions = Record<string, string | boolean | undefined>;

export interface CommandContext {
  backend: BackendClient;
  options: CommandOptions;
  positionals: string[];
  /** The request body a command prepared before connecting, such as apply's JSON. */
  input?: unknown;
}

export interface CommandDefinition {
  /** Noun and verb, for example ["goal", "list"]. */
  path: readonly string[];
  summary: string;
  options?: Record<string, CommandOption>;
  /** Record kind of the one positional permanent ID, when the command takes one. */
  id?: IdKind;
  /** Reads the request before the backend connects, so a usage error starts nothing. */
  prepare?(options: CommandOptions): Promise<unknown>;
  run(context: CommandContext): Promise<Envelope>;
}

/** Every domain command, one table so later reads add entries, not branches. */
const commands: readonly CommandDefinition[] = [...readCommands, ...applyCommands];

/** The longest matching command path in the leading words. */
export function findCommand(words: readonly string[]): CommandDefinition | undefined {
  return commands
    .filter((definition) => definition.path.every((word, index) => words[index] === word))
    .sort((left, right) => right.path.length - left.path.length)[0];
}

export function domainHelp(): string {
  return commands
    .map((definition) => `  ${commandLabel(definition).padEnd(30)}${definition.summary}`)
    .join('\n');
}

export function commandHelp(definition: CommandDefinition): string {
  const options = Object.entries(definition.options ?? {}).map(([name, option]) => {
    const label =
      option.type === 'boolean' ? `--${name}` : `--${name} ${option.value ?? '<value>'}`;
    return `  ${label.padEnd(22)}${option.description}`;
  });
  options.push(`  ${'-h, --help'.padEnd(22)}Show this help.`);

  return `${commandLabel(definition)}

${definition.summary}

${commandUsage(definition)}

Options:
${options.join('\n')}
`;
}

/** Runs a noun-verb command through the table and prints its envelope. */
export async function runDomainCommand(
  args: readonly string[],
  target: BackendTarget,
): Promise<number> {
  const definition = findCommand(args);
  if (!definition) {
    const noun = args[0];
    const verbs = commands
      .filter((command) => command.path[0] === noun && command.path.length > 1)
      .map(commandLabel);
    if (verbs.length > 0) {
      throw new UsageError(`"${noun}" needs a verb: ${verbs.join(', ')}.`);
    }
    throw new UsageError(`Unknown command "${args.slice(0, 2).join(' ')}".`);
  }

  const parsed = parseCommandArgs(definition, args.slice(definition.path.length));
  validatePositionals(definition, parsed.positionals);
  const input = await prepared(definition, parsed.values);

  const backend = await connect(target);
  let envelope: Envelope;
  try {
    envelope = await definition.run({
      backend,
      options: parsed.values,
      positionals: parsed.positionals,
      input,
    });
  } catch (error) {
    if (error instanceof UsageError) {
      throw new UsageError(`${error.message}\n\n${commandUsage(definition)}`);
    }
    throw new RefusalError(
      `Blueprint lost its backend: ${messageOf(error)}. Run "blueprint serve" to start it again.`,
    );
  }

  console.log(JSON.stringify(envelope));
  return 'error' in envelope || envelope.applied === false ? 1 : 0;
}

async function prepared(definition: CommandDefinition, options: CommandOptions): Promise<unknown> {
  try {
    return await definition.prepare?.(options);
  } catch (error) {
    if (error instanceof UsageError) {
      throw new UsageError(`${error.message}\n\n${commandUsage(definition)}`);
    }
    throw error;
  }
}

function parseCommandArgs(definition: CommandDefinition, args: readonly string[]) {
  const normalized = [...args];
  for (let index = 0; index < normalized.length; index++) {
    const token = normalized[index]!;
    if (!token.startsWith('--') || token.includes('=')) continue;
    const option = definition.options?.[token.slice(2)];
    if (option?.bare === undefined) continue;
    const next = normalized[index + 1];
    if (next === undefined || next.startsWith('-')) normalized[index] = `${token}=${option.bare}`;
  }

  try {
    return parseArgs({
      args: normalized,
      allowPositionals: true,
      strict: true,
      options: definition.options ?? {},
    });
  } catch (error) {
    throw new UsageError(`${messageOf(error)}\n\n${commandUsage(definition)}`);
  }
}

function validatePositionals(definition: CommandDefinition, positionals: readonly string[]): void {
  if (!definition.id) {
    if (positionals.length > 0) {
      throw new UsageError(`${commandLabel(definition)} takes no positional arguments.`);
    }
    return;
  }

  if (positionals.length === 0) {
    throw new UsageError(
      `${commandLabel(definition)} needs a ${definition.id} ID, for example ${definition.id}_1.`,
    );
  }
  if (positionals.length > 1) {
    throw new UsageError(`${commandLabel(definition)} takes one ${definition.id} ID.`);
  }
  if (parseRecordId(definition.id, positionals[0]!) === undefined) {
    throw new UsageError(
      `"${positionals[0]}" is not a ${definition.id} ID. Run "blueprint ${definition.id} list" to find the ID.`,
    );
  }
}

/** Ensures the shared backend and refuses a version-skewed one before any read. */
async function connect(target: BackendTarget): Promise<BackendClient> {
  try {
    const url = await ensureBackend(target);
    const backend = createBackendClient(url);
    const status = StatusSchema.parse(await backend.get('/api/status'));
    if (status.version !== version) throw new RefusalError(versionMismatch(status.version));
    return backend;
  } catch (error) {
    if (error instanceof RefusalError) throw error;
    throw new RefusalError(
      `Blueprint could not start or reach its backend: ${messageOf(error)}. Run "blueprint serve" to start it, then try again.`,
    );
  }
}

export function versionMismatch(backendVersion: string): string {
  return (
    `Blueprint version mismatch: this CLI is ${version}, but the running backend is ${backendVersion}. ` +
    'Run "blueprint stop" so a matching backend starts, or update Blueprint so both use the same version.'
  );
}

function commandLabel(definition: CommandDefinition): string {
  return `blueprint ${definition.path.join(' ')}`;
}

function commandUsage(definition: CommandDefinition): string {
  const parts = [commandLabel(definition)];
  if (definition.id) parts.push(`<${definition.id}-id>`);
  for (const [name, option] of Object.entries(definition.options ?? {})) {
    parts.push(
      option.type === 'boolean' ? `[--${name}]` : `[--${name} ${option.value ?? '<value>'}]`,
    );
  }
  return `Usage: ${parts.join(' ')}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import { commandUsageText } from '../src/generated/help.js';
import { runCli } from './harness.js';

const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  .version as string;

interface HelpCase {
  path: string[];
  summary: string;
  flags: string[];
  constraints: string[];
}

const DOMAIN_COMMANDS: HelpCase[] = [
  {
    path: ['overview'],
    summary: 'Orient across the whole dataset in one bounded read.',
    flags: [],
    constraints: ['token covers'],
  },
  {
    path: ['career-direction', 'view'],
    summary: 'Show the career direction and its read token.',
    flags: [],
    constraints: ['existing record', 'null'],
  },
  {
    path: ['goal', 'list'],
    summary: 'List goal summaries.',
    flags: ['--query', '--limit', '--cursor'],
    constraints: ['50', '100'],
  },
  {
    path: ['goal', 'view'],
    summary: 'Show one goal and its read token.',
    flags: [],
    constraints: ['permanent goal ID', 'goal list'],
  },
  {
    path: ['commitment', 'list'],
    summary: 'Find commitment summaries by title, state, type, or linked record.',
    flags: [
      '--query',
      '--limit',
      '--cursor',
      '--state',
      '--type',
      '--goal-id',
      '--period-id',
      '--resource-id',
      '--topic-id',
    ],
    constraints: ['--state', '--type'],
  },
  {
    path: ['commitment', 'view'],
    summary: "Show one commitment's fields, links, notices, and read token.",
    flags: [],
    constraints: ['permanent commitment ID'],
  },
  {
    path: ['period', 'list'],
    summary: 'Find period summaries by name, current dates, or university marking.',
    flags: ['--query', '--limit', '--cursor', '--current', '--university'],
    constraints: ['containing today'],
  },
  {
    path: ['period', 'view'],
    summary: "Show one period's fields, commitments, totals, and read token.",
    flags: [],
    constraints: ['placements, not commitments'],
  },
  {
    path: ['resource', 'list'],
    summary: 'Find resource summaries by title, exact URL, or evaluation presence.',
    flags: ['--query', '--limit', '--cursor', '--url', '--evaluated'],
    constraints: ['exact stored URL', 'latest evaluation'],
  },
  {
    path: ['resource', 'view'],
    summary: "Show one resource's fields, latest evaluation, links, and read token.",
    flags: [],
    constraints: ['latest evaluation', 'not history'],
  },
  {
    path: ['topic', 'list'],
    summary: 'Find topic summaries as roots, children, branches, or name matches.',
    flags: ['--query', '--limit', '--cursor', '--parent-id', '--subtree-id'],
    constraints: ['--parent-id', '--subtree-id'],
  },
  {
    path: ['topic', 'view'],
    summary: "Show one topic's parent, children, links, and read token.",
    flags: [],
    constraints: ['whole branch'],
  },
  {
    path: ['apply'],
    summary: 'Apply a batch of changes atomically from stdin or a file.',
    flags: ['--file'],
    constraints: ['stdin', 'all or none', 'read tokens'],
  },
];

const LIFECYCLE_COMMANDS: HelpCase[] = [
  {
    path: ['serve'],
    summary: 'Start Blueprint in the background and print its URL.',
    flags: ['--data-dir', '--port', '--host', '--foreground'],
    constraints: ['blueprint stop'],
  },
  {
    path: ['mcp'],
    summary: 'Run the stdio MCP adapter that agent clients register.',
    flags: ['--data-dir', '--port', '--host'],
    constraints: ['MCP stdio'],
  },
  {
    path: ['stop'],
    summary: "Stop this data directory's backend.",
    flags: ['--data-dir'],
    constraints: ['no backend is running'],
  },
  {
    path: ['backup'],
    summary: 'Take a verified live snapshot of the dataset.',
    flags: ['--data-dir', '--file'],
    constraints: ['backups/backup-', 'running backend is left running'],
  },
  {
    path: ['restore'],
    summary: 'Replace the dataset with a verified backup and stop the backend.',
    flags: ['--data-dir'],
    constraints: ['refused file leaves the dataset untouched', 'new'],
  },
];

const ALL_COMMANDS = [...DOMAIN_COMMANDS, ...LIFECYCLE_COMMANDS];

describe('generated CLI help', () => {
  it('lists every command in the binary with a lean description', async () => {
    const result = await runCli(['--help'], { timeoutMs: 10_000 });

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain(`Blueprint ${packageVersion}`);
    for (const command of ALL_COMMANDS) {
      expect(result.stdout, command.path.join(' ')).toContain(
        `blueprint ${command.path.join(' ')}`,
      );
      expect(result.stdout, command.summary).toContain(command.summary);
    }
    for (const flag of [
      '--data-dir',
      '--port',
      '--host',
      '--foreground',
      '--help',
      '--version',
      '--skill',
    ]) {
      expect(result.stdout).toContain(flag);
    }
  });

  it('prints a generated help entry for every command with its flags and constraints', async () => {
    for (const command of ALL_COMMANDS) {
      const result = await runCli([...command.path, '--help'], { timeoutMs: 10_000 });

      expect(result.code, command.path.join(' ')).toBe(0);
      expect(result.stderr, command.path.join(' ')).toBe('');
      expect(result.stdout).toContain(`blueprint ${command.path.join(' ')}`);
      expect(result.stdout).toContain(command.summary);
      expect(result.stdout).toContain('Usage:');
      for (const flag of [...command.flags, '--help']) {
        expect(result.stdout, `${command.path.join(' ')} ${flag}`).toContain(flag);
      }
      for (const constraint of command.constraints) {
        expect(result.stdout, `${command.path.join(' ')} ${constraint}`).toContain(constraint);
      }
    }
  });

  it('prints the generated usage line on a command usage error', async () => {
    const result = await runCli(['goal', 'list', '--wat'], { timeoutMs: 10_000 });

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(commandUsageText['goal list']);
  });

  it('has no machine-readable help tree', async () => {
    const result = await runCli(['--help', '--json'], { timeoutMs: 10_000 });

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(() => JSON.parse(result.stdout)).toThrow();
    expect(result.stdout).toContain('blueprint apply');
  });
});

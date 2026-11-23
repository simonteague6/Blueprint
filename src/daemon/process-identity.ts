import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { packageRoot } from '../paths.js';

const execFileAsync = promisify(execFile);
const cliEntry = path.join(packageRoot, 'dist', 'cli.js');

/**
 * True only when the live process still looks like this install's Blueprint backend.
 * Checked before signalling a recorded PID whose URL no longer answers, because the
 * PID may have been recycled by an unrelated process.
 *
 * Windows has no built-in command-line lookup, so an unresponsive PID is never
 * signalled there; callers remove the stale record and report the process left alone.
 */
export async function isBlueprintProcess(pid: number, dataDir: string): Promise<boolean> {
  if (process.platform === 'win32') return false;
  const commandLine = await readCommandLine(pid);
  return (
    commandLine !== undefined &&
    commandLine.includes(cliEntry) &&
    commandLine.includes(path.resolve(dataDir))
  );
}

async function readCommandLine(pid: number): Promise<string | undefined> {
  if (process.platform === 'linux') {
    try {
      const raw = await readFile(`/proc/${pid}/cmdline`, 'utf8');
      const commandLine = raw.split('\0').filter(Boolean).join(' ');
      if (commandLine) return commandLine;
    } catch {
      // /proc may be unavailable in a sandbox; fall back to ps.
    }
  }
  try {
    const { stdout } = await execFileAsync('ps', ['-p', String(pid), '-o', 'command=']);
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

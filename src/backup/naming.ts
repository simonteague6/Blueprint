import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

/** Local time as YYYYMMDD-HHMMSS, zero-padded so names sort by time. */
export function localTimestamp(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${date}-${time}`;
}

/** The first free path for a timestamp name, suffixing -2, -3 on same-second collisions. */
export function uniqueBackupPath(
  directory: string,
  prefix: 'backup' | 'pre-restore',
  now = new Date(),
): string {
  mkdirSync(directory, { recursive: true });
  const base = `${prefix}-${localTimestamp(now)}`;
  let candidate = path.join(directory, `${base}.db`);
  for (let counter = 2; existsSync(candidate); counter += 1) {
    candidate = path.join(directory, `${base}-${counter}.db`);
  }
  return candidate;
}

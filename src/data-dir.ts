import { homedir } from 'node:os';
import path from 'node:path';

/** Resolves a `--data-dir` override, or the OS default when none is given. */
export function resolveDataDir(override?: string): string {
  return override ? path.resolve(override) : defaultDataDir();
}

export interface DataDirOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  home?: string;
}

export function defaultDataDir(options: DataDirOptions = {}): string {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const p = platform === 'win32' ? path.win32 : path.posix;

  if (platform === 'darwin') {
    return p.join(home, 'Library', 'Application Support', 'Blueprint');
  }

  if (platform === 'win32') {
    const appData = env.APPDATA || p.join(home, 'AppData', 'Roaming');
    return p.join(appData, 'Blueprint');
  }

  return p.join(env.XDG_DATA_HOME || p.join(home, '.local', 'share'), 'blueprint');
}

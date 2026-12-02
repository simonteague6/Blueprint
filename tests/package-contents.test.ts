import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vite-plus/test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function packedFiles(): string[] {
  const json = execSync('npm pack --dry-run --json --ignore-scripts', {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const [manifest] = JSON.parse(json) as { files: { path: string }[] }[];
  return manifest.files.map((file) => file.path);
}

describe('package contents', () => {
  let files: string[];

  beforeAll(() => {
    files = packedFiles();
  });

  it('ships everything an installed package needs at runtime', () => {
    expect(files).toContain('package.json');
    expect(files).toContain('dist/cli.js');
    expect(files).toContain('dist/generated/agent-manual.js');
    expect(files).toContain('dist/ui/index.html');
    expect(files.some((file) => file.startsWith('dist/ui/assets/'))).toBe(true);
    expect(files.some((file) => /^drizzle\/.*\.sql$/.test(file))).toBe(true);
    expect(files).toContain('drizzle/meta/_journal.json');
  });

  it('leaves source, tests, and dependencies out of the tarball', () => {
    expect(files.some((file) => file.startsWith('src/'))).toBe(false);
    expect(files.some((file) => file.startsWith('tests/'))).toBe(false);
    expect(files.some((file) => file.startsWith('node_modules/'))).toBe(false);
  });
});

#!/usr/bin/env node
// Optional container smoke test. Not part of "npm test" because it builds and runs an image.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = `blueprint-smoke-${process.pid}`;
const hostPort = await freePort();
const env = { ...process.env, BLUEPRINT_HOST_PORT: String(hostPort) };

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    timeout: options.timeout ?? 120_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(
      `${command} ${args.join(' ')} failed with exit ${result.status}\n${result.stderr ?? ''}`,
    );
  }
  return {
    status: result.status,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
  };
}

function compose(args, options = {}) {
  return run('docker', ['compose', '-p', project, ...args], options);
}

async function waitForStatus() {
  const deadline = Date.now() + 30_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${hostPort}/api/status`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok) return await response.json();
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`The container did not answer GET /api/status: ${lastError}`);
}

let volume;
try {
  console.log(`Building and starting ${project} on 127.0.0.1:${hostPort} ...`);
  compose(['up', '--build', '--detach', '--wait'], { timeout: 900_000 });

  const status = await waitForStatus();
  assert.equal(
    status.host,
    '0.0.0.0',
    'the backend should bind all interfaces inside the container',
  );
  assert.equal(status.dataDir, '/data');
  assert.equal(status.dbPath, '/data/blueprint.db');

  const page = await (await fetch(`http://127.0.0.1:${hostPort}/`)).text();
  assert.ok(page.includes('Blueprint'), 'the SPA should be served');
  assert.ok(page.includes(status.version), 'the SPA should report the package version');

  const published = compose(['port', 'blueprint', '4321'], { capture: true }).stdout;
  assert.match(
    published,
    /^127\.0\.0\.1:\d+$/m,
    `expected a loopback-only published port, got ${published}`,
  );

  const container = compose(['ps', '-q', 'blueprint'], { capture: true }).stdout.split('\n')[0];
  assert.match(container, /^[0-9a-f]{12,}$/);
  const image = run('docker', ['inspect', '--format', '{{.Image}}', container], {
    capture: true,
  }).stdout;
  volume = run(
    'docker',
    [
      'inspect',
      '--format',
      '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}',
      container,
    ],
    { capture: true },
  ).stdout;
  assert.ok(volume, 'the data directory should be an explicitly mounted volume');

  const dbSize = compose(
    [
      'exec',
      '-T',
      'blueprint',
      'node',
      '--input-type=module',
      '-e',
      "import { statSync } from 'node:fs'; const stat = statSync('/data/blueprint.db'); if (!stat.isFile() || stat.size === 0) process.exit(1); console.log(stat.size);",
    ],
    { capture: true },
  ).stdout;
  assert.ok(Number(dbSize) > 0, 'blueprint.db should exist in the mounted data directory');

  const stopped = compose(['stop', 'blueprint'], { capture: true });
  assert.equal(stopped.status, 0, 'docker compose stop should succeed');
  const exitCode = run('docker', ['inspect', '--format', '{{.State.ExitCode}}', container], {
    capture: true,
  }).stdout;
  assert.equal(exitCode, '0', 'the backend should shut down cleanly on SIGTERM');

  // Removing the container must not remove the dataset.
  compose(['down'], { capture: true });
  run(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      'none',
      '--mount',
      `type=volume,source=${volume},target=/data`,
      image,
      'node',
      '--input-type=module',
      '-e',
      "import { statSync } from 'node:fs'; const stat = statSync('/data/blueprint.db'); if (!stat.isFile()) process.exit(1); console.log(stat.size);",
    ],
    { capture: true },
  );

  const bytes = Number(
    run('docker', ['image', 'inspect', '--format', '{{.Size}}', image], { capture: true }).stdout,
  );
  console.log(`Image size: ${(bytes / 1024 / 1024).toFixed(0)} MB`);
  console.log('Docker smoke test passed.');
} finally {
  compose(['down', '--volumes', '--remove-orphans'], { capture: true, allowFailure: true });
  if (volume) run('docker', ['volume', 'rm', '--force', volume], { capture: true });
}

const leftoverContainers = run(
  'docker',
  ['ps', '--all', '--quiet', '--filter', `label=com.docker.compose.project=${project}`],
  { capture: true },
).stdout;
const leftoverVolumes = run(
  'docker',
  ['volume', 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${project}`],
  { capture: true },
).stdout;
assert.equal(leftoverContainers, '', 'the smoke test should leave no containers behind');
assert.equal(leftoverVolumes, '', 'the smoke test should leave no volumes behind');

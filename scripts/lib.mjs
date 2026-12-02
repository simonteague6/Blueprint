#!/usr/bin/env node
/**
 * Shared plumbing for scripts/seed.mjs and scripts/shoot.mjs: starting the
 * built backend, seeding it through its real /api/apply seam, and stopping it.
 * Requires `npm run build` first; these scripts never touch the database
 * file directly, because the backend is the only process that opens SQLite.
 */
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildSeedChanges, SEED_MARKER } from './seed-data.mjs';

const CLI = path.resolve(import.meta.dirname, '../dist/cli.js');
const URL_PATTERN = /http:\/\/127\.0\.0\.1:\d+/;

/** Starts `blueprint serve` (reusing a live owner when one exists) and waits for its URL. */
export async function startBackend(dataDir = undefined) {
  const args = ['serve'];
  if (dataDir !== undefined) args.push('--data-dir', dataDir);
  const child = spawn(process.execPath, [CLI, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));

  const url = await new Promise((resolve, reject) => {
    const found = () => {
      const match = URL_PATTERN.exec(output);
      if (match) {
        clearTimeout(timeout);
        resolve(match[0]);
      }
    };
    const interval = setInterval(found, 50);
    const timeout = setTimeout(() => {
      clearInterval(interval);
      reject(new Error(`blueprint serve never printed a URL:\n${output}`));
    }, 30_000);
    child.on('exit', () => {
      clearInterval(interval);
      found();
      reject(new Error(`blueprint serve exited early:\n${output}`));
    });
  });

  return {
    url,
    /** Stops this data directory's backend; safe to skip for one the user already had running. */
    async stop() {
      if (dataDir === undefined) return;
      await runCli(['stop', '--data-dir', dataDir]);
    },
  };
}

export async function runCli(args) {
  const child = spawn(process.execPath, [CLI, ...args], { stdio: 'ignore' });
  await new Promise((resolve) => child.on('exit', resolve));
}

/** True when the seed marker period is already present, so a rerun can no-op. */
export async function isSeeded(url) {
  const response = await fetch(new URL('/api/periods', url));
  if (!response.ok) return false;
  const body = await response.json();
  return (body.items ?? []).some((period) => period.name === SEED_MARKER);
}

/** Seeds one backend through /api/apply: the career-direction read first, then the atomic batch. */
export async function seedBackend(url) {
  if (await isSeeded(url)) return { skipped: true };

  const directionResponse = await fetch(new URL('/api/career-direction', url));
  if (!directionResponse.ok) {
    throw new Error(`Reading the career direction failed (HTTP ${directionResponse.status}).`);
  }
  const direction = await directionResponse.json();
  const readTokens = direction.read_token === undefined ? [] : [direction.read_token];

  const response = await fetch(new URL('/api/apply', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ read_tokens: readTokens, changes: buildSeedChanges() }),
  });
  const body = await response.json().catch(() => null);
  if (body === null || typeof body !== 'object' || !('applied' in body)) {
    throw new Error(`The server refused the seed batch (HTTP ${response.status}).`);
  }
  if (!body.applied) {
    const detail = body.errors
      .map((error) => `  change ${error.change_index} [${error.code}]: ${error.message}`)
      .join('\n');
    throw new Error(`The seed batch was refused:\n${detail}`);
  }
  return { skipped: false };
}

/** A throwaway data directory for screenshot runs; the caller stops its backend. */
export async function freshDataDir() {
  return mkdtemp(path.join(os.tmpdir(), 'blueprint-shoot-'));
}

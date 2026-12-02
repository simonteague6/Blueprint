#!/usr/bin/env node
/**
 * Seeds a Blueprint backend with demo data through its real /api/apply seam.
 *
 *   npm run seed                    seed the default dataset (starts the
 *                                   backend if it is not already running,
 *                                   reuses it if it is, and never stops it)
 *   npm run seed -- --data-dir DIR  seed another dataset
 *   npm run seed -- --url URL       seed an already-running backend directly
 *
 * The batch is atomic and idempotent: reruns skip when the marker period
 * exists. Requires `npm run build` first.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { seedBackend, startBackend } from './lib.mjs';

const CLI = path.resolve(import.meta.dirname, '../dist/cli.js');
if (!existsSync(CLI)) {
  console.error('dist/cli.js is missing. Run `npm run build` first.');
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    'data-dir': { type: 'string' },
  },
});

try {
  if (values.url !== undefined) {
    const outcome = await seedBackend(values.url);
    console.log(outcome.skipped ? 'Already seeded.' : `Seeded ${values.url}.`);
  } else {
    const backend = await startBackend(values['data-dir']);
    const outcome = await seedBackend(backend.url);
    console.log(
      outcome.skipped
        ? `Already seeded. The app is at ${backend.url}`
        : `Seeded. The app is at ${backend.url}`,
    );
  }
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}

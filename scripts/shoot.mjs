#!/usr/bin/env node
/**
 * Screenshots every app screen against a throwaway seeded backend, so a PR
 * can carry real visuals without hand-rolling a browser session:
 *
 *   npm run shoot                       writes /tmp/opencode/blueprint-shoot/*.png
 *   npm run shoot -- --out DIR          writes elsewhere
 *
 * Builds the app, starts the built backend on a temp data directory, seeds
 * it, photographs the five routes, stops the backend, and prints the paths.
 */
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { freshDataDir, seedBackend, startBackend } from './lib.mjs';

const ROUTES = [
  ['home', '/'],
  ['roadmap', '/roadmap'],
  ['resources', '/resources'],
  ['knowledge', '/knowledge'],
  ['goals', '/goals'],
];

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: '/tmp/opencode/blueprint-shoot' },
  },
});

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit' });
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`)),
    );
  });
}

await run('npm', ['run', 'build']);

const outDir = path.resolve(values.out);
await mkdir(outDir, { recursive: true });

const dataDir = await freshDataDir();
const backend = await startBackend(dataDir);
try {
  const outcome = await seedBackend(backend.url);
  if (outcome.skipped) throw new Error('the throwaway dataset was somehow already seeded');

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const shots = [];
    for (const [name, route] of ROUTES) {
      await page.goto(new URL(route, backend.url).href, { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      const file = path.join(outDir, `${name}.png`);
      await page.screenshot({ path: file, fullPage: false });
      shots.push(file);
    }
    console.log(shots.join('\n'));
  } finally {
    await browser.close();
  }
} finally {
  await backend.stop();
}

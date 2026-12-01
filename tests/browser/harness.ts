import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import type { Operations } from '../../src/operations/types.js';
import { openTestDataset, startServe, type ServeProcess } from '../harness.js';

export interface BrowserApp {
  /** Loopback URL of the real backend serving the built UI. */
  readonly url: string;
  readonly page: Page;
  stop(): Promise<void>;
}

/**
 * Builds the app's real seam: a temp dataset seeded through operations, served by the
 * real backend, opened in a real browser. Later UI tickets reuse this helper.
 * Node-side Playwright: browser-mode tests run inside the page, not against a served app.
 */
export async function startBrowserApp(
  seed?: (operations: Operations) => void,
): Promise<BrowserApp> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-browser-'));
  let server: ServeProcess | undefined;
  let browser: Browser | undefined;

  try {
    const dataset = openTestDataset({ dir });
    try {
      seed?.(dataset.operations);
    } finally {
      dataset.close();
    }

    server = await startServe({ dataDir: dir });
    browser = await chromium.launch();
    const page = await browser.newPage();

    let stopped = false;
    return {
      url: server.url,
      page,
      stop: async () => {
        if (stopped) return;
        stopped = true;
        try {
          await browser?.close();
        } finally {
          try {
            await server?.stop();
          } finally {
            await rm(dir, { recursive: true, force: true });
          }
        }
      },
    };
  } catch (error) {
    await browser?.close().catch(() => undefined);
    await server?.stop().catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

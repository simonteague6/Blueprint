import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../../src/operations/types.js';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

function seed(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      {
        op: 'create_resource',
        ref: 'ddia',
        data: {
          title: 'Designing Data-Intensive Applications',
          url: 'https://dataintensive.net',
          note: 'Reference for the storage chapters.',
        },
      },
      {
        op: 'create_commitment',
        ref: 'read',
        data: {
          title: 'Read DDIA',
          type: 'reading',
          state: 'active',
          main_resource_id: { ref: 'ddia' },
        },
      },
    ],
  });
}

let app: BrowserApp;

beforeAll(async () => {
  app = await startBrowserApp(seed);
});

afterAll(async () => {
  await app?.stop();
});

describe('resource commitments', () => {
  it('opens the shared drawer from a commitment reference', async () => {
    await app.page.goto(`${app.url}/resources`, { waitUntil: 'load' });
    const references = app.page.locator('.resource-commitments .resource-commitment-link');
    await references.first().waitFor();
    expect(await references.count()).toBe(1);

    await references.first().click();
    const dialog = app.page.getByRole('dialog');
    await dialog.waitFor();
    expect(await dialog.locator('h2').textContent()).toBe('Read DDIA');
  });
});

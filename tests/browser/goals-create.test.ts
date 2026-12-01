import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../../src/operations/types.js';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

function seed(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      {
        op: 'create_goal',
        data: {
          title: 'Ship a system',
          specific: 'Design one learning tool.',
          measurable: 'One tool used weekly.',
          achievable: 'Two evenings a week.',
          relevant: 'Practice for the work I want.',
          target_timeframe: 'This term',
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
  await app.stop();
});

describe('creating a commitment from a goal', () => {
  it('opens the shared drawer with the goal already selected', async () => {
    await app.page.goto(`${app.url}/goals`, { waitUntil: 'networkidle' });
    await app.page.getByRole('button', { name: 'New commitment for this goal' }).click();

    const drawer = app.page.getByRole('dialog', { name: 'New commitment' });
    await drawer.waitFor();
    expect(await drawer.getByRole('checkbox', { name: 'Ship a system' }).isChecked()).toBe(true);
    expect(await drawer.getByLabel('Title').inputValue()).toBe('');
  });
});

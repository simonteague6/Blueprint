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
        op: 'create_resource',
        ref: 'notes',
        data: { title: 'Study notes', note: 'Check the storage examples.' },
      },
      {
        op: 'create_commitment',
        ref: 'read',
        data: {
          title: 'Read DDIA',
          type: 'reading',
          state: 'active',
          main_resource_id: { ref: 'ddia' },
          supporting_resource_ids: [{ ref: 'notes' }],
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
  it('opens the main URL from Home and follows a supporting resource to its saved detail', async () => {
    await app.page.goto(`${app.url}/`);
    const main = app.page.getByRole('link', { name: /Main resource: Designing/ });
    expect(await main.getAttribute('href')).toBe('https://dataintensive.net');
    expect(await main.getAttribute('target')).toBe('_blank');
    await app.page.locator('.focus-card').click();
    const panel = app.page.getByRole('dialog');
    expect(
      await panel.getByRole('link', { name: /Main resource: Designing/ }).getAttribute('href'),
    ).toBe('https://dataintensive.net');
    await panel.getByRole('link', { name: 'Supporting resource: Study notes' }).click();
    await app.page.getByRole('article', { name: 'Study notes' }).waitFor();
    await app.page.getByRole('searchbox', { name: 'Search resources' }).fill('dataintensive.net');
    await app.page.getByRole('article', { name: /Designing Data/ }).waitFor();
    expect(await app.page.locator('.resource-row').count()).toBe(1);
  });

  it('saves a resume note and reflects it on Home after reload', async () => {
    await app.page.goto(`${app.url}/`);
    await app.page.locator('.focus-card').click();
    const panel = app.page.getByRole('dialog');
    await panel.getByRole('button', { name: 'Edit Read DDIA' }).click();
    await panel.getByLabel('Resume note').fill('Continue at chapter four');
    await panel.getByRole('button', { name: 'Save' }).click();
    await panel.getByText('Continue at chapter four').waitFor();
    await app.page.reload();
    expect(await app.page.locator('.focus-resume').textContent()).toBe('Continue at chapter four');
  });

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

import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

let app: BrowserApp;

beforeAll(async () => {
  app = await startBrowserApp((operations) => {
    const goal = {
      specific: 'Learn to model data',
      measurable: 'Complete two diagrams',
      achievable: 'Two afternoons',
      relevant: 'Prepare for the project',
      target_timeframe: 'This month',
    };
    succeed(operations, {
      read_tokens: [],
      changes: [
        { op: 'create_goal', data: { ...goal, title: 'First goal' } },
        { op: 'create_goal', ref: 'goal', data: { ...goal, title: 'Model a library' } },
        {
          op: 'create_period',
          ref: 'term',
          data: { name: 'Earlier term', start_date: '2020-01-01', end_date: '2020-03-01' },
        },
        { op: 'create_topic', ref: 'root', data: { name: 'Databases' } },
        { op: 'create_topic', ref: 'child', data: { name: 'Indexes', parent_id: { ref: 'root' } } },
        {
          op: 'create_commitment',
          data: {
            title: 'Study B-trees',
            type: 'reading',
            state: 'active',
            topic_ids: [{ ref: 'child' }],
            goal_ids: [{ ref: 'goal' }],
            period_ids: [{ ref: 'term' }],
          },
        },
      ],
    });
    succeed(operations, {
      read_tokens: [],
      changes: Array.from({ length: 24 }, (_, i) => ({
        op: 'create_resource' as const,
        data: { title: `Book ${i}`, note: 'Chapter notes. '.repeat(16) },
      })),
    });
  });
});

afterAll(async () => {
  await app?.stop();
});

describe('workspace navigation', () => {
  it('opens linked records from a commitment and returns via the topic and goal references', async () => {
    const { page, url } = app;
    await page.goto(url);
    await page.locator('.focus-card').click();
    const detail = page.getByRole('dialog');
    await detail.getByRole('link', { name: 'Indexes' }).click();
    await page.getByRole('heading', { name: 'Indexes' }).waitFor();
    expect(await page.locator('.outline [aria-current]').textContent()).toBe('Indexes');
    await page.getByRole('button', { name: 'Study B-trees' }).click();
    await detail.getByRole('link', { name: 'Model a library' }).click();
    await page.getByRole('button', { name: /Model a library/, expanded: true }).waitFor();
    await page.getByRole('button', { name: /Study B-trees/ }).click();
    await detail.getByRole('link', { name: 'Earlier term' }).click();
    await page.locator('.col.focused .col-name', { hasText: 'Earlier term' }).waitFor();
  });

  it('scrolls the resource list independently and preserves its position through creation and cancellation', async () => {
    const { page, url } = app;
    await page.setViewportSize({ width: 1120, height: 580 });
    await page.goto(`${url}/resources`);
    const list = page.locator('.resource-list');
    await list.hover();
    await page.mouse.wheel(0, 450);
    await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    const before = await list.boundingBox();
    const scroll = await list.evaluate((node) => node.scrollTop);
    const add = page.getByRole('button', { name: 'Add resource' });
    await add.click();
    await page.getByRole('dialog', { name: 'Add resource' }).waitFor();
    expect(
      await page.getByLabel('Title').evaluate((input) => input === document.activeElement),
    ).toBe(true);
    expect(await list.boundingBox()).toEqual(before);
    await page.keyboard.press('Escape');
    expect(await add.evaluate((button) => button === document.activeElement)).toBe(true);
    expect(await list.evaluate((node) => node.scrollTop)).toBe(scroll);
    await page.mouse.move(4, 4);
    await page.mouse.wheel(0, 800);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(580);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  it('keeps the outline fixed while switching topics and opens a newly added child in place', async () => {
    const { page, url } = app;
    await page.goto(`${url}/knowledge`);
    await page.getByRole('heading', { name: 'Databases' }).waitFor();
    const browser = page.locator('.library-browser');
    const before = await browser.boundingBox();
    await page.getByRole('button', { name: 'View subtopic Indexes' }).click();
    await page.getByRole('heading', { name: 'Indexes' }).waitFor();
    expect(await browser.boundingBox()).toEqual(before);
    await page.getByRole('button', { name: 'Add topic' }).click();
    const editor = page.getByRole('dialog');
    await editor.getByLabel('Name').fill('Transactions');
    await editor.getByLabel('Parent topic').selectOption({ label: 'Databases' });
    await editor.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('heading', { name: 'Transactions' }).waitFor();
    expect(await page.locator('.outline ul [aria-current]').textContent()).toBe('Transactions');
  });

  it('keeps graph nodes usable alongside the topic inspector on a landscape phone', async () => {
    const { page, url } = app;
    await page.setViewportSize({ width: 568, height: 320 });
    await page.goto(`${url}/knowledge`);
    await page.getByRole('heading', { name: 'Databases' }).waitFor();
    await page.getByRole('button', { name: 'Graph' }).click();
    const node = (name: string) =>
      page.getByRole('button', { name: new RegExp(`^${name}:`) }).locator('.graph-hit');
    await node('Databases').click();
    await page.getByRole('heading', { name: 'Databases' }).waitFor();
    await node('Indexes').click();
    await page.getByRole('heading', { name: 'Indexes' }).waitFor();
    await page.getByRole('button', { name: 'Add subtopic' }).click();
    await page.getByRole('dialog', { name: 'Add subtopic' }).waitFor();
    await page.keyboard.press('Escape');
    expect(await page.getByRole('dialog').count()).toBe(0);
    expect(await page.getByRole('heading', { name: 'Indexes' }).isVisible()).toBe(true);
  });
});

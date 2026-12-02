import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../../src/operations/types.js';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

const goalData = (title: string) => ({
  title,
  specific: 'Specific outcome.',
  measurable: 'Measured by tests.',
  achievable: 'One month of work.',
  relevant: 'It unblocks the app.',
  target_timeframe: 'By next month.',
});

function seed(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      {
        op: 'create_period',
        ref: 'fall',
        data: { name: 'Fall 2026', start_date: '2026-08-24', end_date: '2026-12-11' },
      },
      {
        op: 'create_goal',
        ref: 'build',
        data: goalData('Ship Blueprint'),
      },
      {
        op: 'create_goal',
        ref: 'read',
        data: goalData('Read widely'),
      },
      {
        op: 'create_commitment',
        ref: 'data',
        data: {
          title: 'Data Structures',
          type: 'university_course',
          state: 'active',
          workload: 'medium',
          course_code: 'CS 2124',
          resume_note: 'Finish the graph assignment',
          period_ids: [{ ref: 'fall' }],
          goal_ids: [{ ref: 'build' }],
        },
      },
      {
        op: 'create_commitment',
        ref: 'reading',
        data: {
          title: 'Read SICP',
          type: 'reading',
          state: 'active',
          goal_ids: [{ ref: 'read' }],
        },
      },
      {
        op: 'create_commitment',
        ref: 'blueprint',
        data: {
          title: 'Build Blueprint',
          type: 'project',
          state: 'active',
          workload: 'heavy',
          resume_note: 'Wire the drawer',
          period_ids: [{ ref: 'fall' }],
        },
      },
      {
        op: 'create_commitment',
        data: { title: 'Finished Course', type: 'course', state: 'completed' },
      },
      {
        op: 'create_commitment',
        data: { title: 'Paused Course', type: 'course', state: 'paused' },
      },
      {
        op: 'create_commitment',
        data: { title: 'Planned Course', type: 'course', state: 'planned' },
      },
      {
        op: 'create_commitment',
        data: { title: 'Dropped Course', type: 'course', state: 'dropped' },
      },
    ],
  });
}

let app: BrowserApp;
let emptyApp: BrowserApp;

beforeAll(async () => {
  app = await startBrowserApp(seed);
  emptyApp = await startBrowserApp();
});

afterAll(async () => {
  await app?.stop();
  await emptyApp?.stop();
});

async function openHome() {
  await app.page.goto(`${app.url}/`, { waitUntil: 'load' });
  await app.page.locator('main section.home').waitFor();
  await app.page.locator('.focus-list .focus-title').first().waitFor();
}

function card(title: string) {
  return app.page.locator('.focus-card', { hasText: title });
}

function drawer() {
  return app.page.getByRole('dialog');
}

async function openDrawerFromCard(title: string) {
  await card(title).click();
  await drawer().waitFor();
}

async function pressState(label: string) {
  const button = drawer()
    .getByRole('group', { name: 'State' })
    .getByRole('button', { name: label });
  await button.click();
  await app.page.waitForFunction((stateLabel) => {
    const dialog = document.querySelector('[role="dialog"]');
    const group = dialog?.querySelector('[role="group"][aria-label="State"]');
    const target = [...(group?.querySelectorAll('button') ?? [])].find(
      (candidate) => candidate.textContent === stateLabel,
    );
    return target?.getAttribute('aria-pressed') === 'true';
  }, label);
}

describe('Current Focus', () => {
  it('lists only active commitments in the read order', async () => {
    await openHome();

    expect(await app.page.locator('.focus-list .focus-title').allTextContents()).toEqual([
      'Data Structures',
      'Read SICP',
      'Build Blueprint',
    ]);
    for (const title of ['Finished Course', 'Paused Course', 'Planned Course', 'Dropped Course']) {
      expect(await app.page.getByText(title).count()).toBe(0);
    }
  });

  it('shows a quiet type marker, resume note, and aligned badges', async () => {
    await openHome();

    const data = card('Data Structures');
    expect(await data.locator('.focus-type').textContent()).toBe('CS 2124');
    expect(await data.locator('.focus-resume').textContent()).toBe('Finish the graph assignment');
    expect(await data.locator('.focus-badges > *').allTextContents()).toEqual([
      'Fall 2026',
      'Medium',
      'Ship Blueprint',
    ]);

    const reading = card('Read SICP');
    expect(await reading.locator('.focus-type').textContent()).toBe('Reading');
    expect(await reading.locator('.focus-resume').count()).toBe(0);
    expect(await reading.locator('.focus-badges > *').allTextContents()).toEqual([
      'No period decided',
      '',
      'Read widely',
    ]);

    const blueprint = card('Build Blueprint');
    expect(await blueprint.locator('.focus-badges > *').allTextContents()).toEqual([
      'Fall 2026',
      'Heavy',
      '',
    ]);

    const columns = await app.page
      .locator('.focus-badges')
      .evaluateAll((rows) => rows.map((row) => getComputedStyle(row).gridTemplateColumns));
    expect(new Set(columns).size).toBe(1);
  });

  it('opens the compact drawer with no form or footer', async () => {
    await openHome();
    await openDrawerFromCard('Data Structures');

    const panel = drawer();
    expect(await panel.getAttribute('aria-label')).toBe('Data Structures detail');
    expect(await panel.getByRole('heading', { name: 'Data Structures' }).count()).toBe(1);
    expect(await panel.getByRole('button', { name: 'Close Data Structures' }).count()).toBe(1);
    expect(
      await panel.getByRole('group', { name: 'State' }).getByRole('button').allTextContents(),
    ).toEqual(['Planned', 'Active', 'Paused', 'Completed', 'Dropped']);
    expect(await panel.locator('form, input, select, textarea').count()).toBe(0);
    expect(await panel.getByRole('button', { name: 'Edit Data Structures' }).count()).toBe(1);
    expect(await panel.getByRole('button', { name: /Save|Cancel|Delete/ }).count()).toBe(0);

    const box = await panel.boundingBox();
    const viewport = app.page.viewportSize();
    expect(box).not.toBeNull();
    expect(box?.x).toBe(0 + 1280 - (box?.width ?? 0));
    expect(box?.y).toBe(0);
    expect(box?.height).toBe(viewport?.height);
  });

  it('opens a bottom sheet at the narrow breakpoint', async () => {
    await openHome();
    await app.page.setViewportSize({ width: 600, height: 800 });
    try {
      await openDrawerFromCard('Read SICP');
      const box = await drawer().boundingBox();
      expect(box?.x).toBe(0);
      expect(box?.width).toBe(600);
      expect(box?.y).toBeGreaterThan(0);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(800);
    } finally {
      await app.page.keyboard.press('Escape');
      await app.page.setViewportSize({ width: 1280, height: 720 });
    }
  });

  it('applies all five states immediately and updates the column live', async () => {
    await openHome();
    await openDrawerFromCard('Data Structures');

    await pressState('Paused');
    await card('Data Structures').waitFor({ state: 'detached' });

    await pressState('Active');
    await card('Data Structures').waitFor();

    await pressState('Planned');
    await card('Data Structures').waitFor({ state: 'detached' });

    await pressState('Active');
    await card('Data Structures').waitFor();

    await pressState('Completed');
    await card('Data Structures').waitFor({ state: 'detached' });

    await pressState('Active');
    await card('Data Structures').waitFor();

    await pressState('Dropped');
    await card('Data Structures').waitFor({ state: 'detached' });

    await pressState('Active');
    await card('Data Structures').waitFor();

    await drawer().getByRole('button', { name: 'Close Data Structures' }).click();
    await drawer().waitFor({ state: 'detached' });
    expect(await panelTitleCount()).toBe(1);
  });

  it('closes on Escape and returns focus to the invoking card', async () => {
    await openHome();
    await openDrawerFromCard('Read SICP');
    expect(await app.page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe(
      'Close Read SICP',
    );

    await app.page.keyboard.press('Escape');
    await drawer().waitFor({ state: 'detached' });

    const focused = await app.page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      return {
        className: element?.className ?? '',
        text: element?.textContent ?? '',
      };
    });
    expect(focused.className).toContain('focus-card');
    expect(focused.text).toContain('Read SICP');
  });

  it('shows the empty-dataset line only for a fully empty dataset', async () => {
    await emptyApp.page.goto(`${emptyApp.url}/`, { waitUntil: 'load' });
    const line = emptyApp.page.getByText('New here? Ask your agent to help set this up.');
    await line.waitFor();
    expect(await line.count()).toBe(1);
    expect(await emptyApp.page.locator('.focus-card').count()).toBe(0);

    await openHome();
    expect(await app.page.getByText('New here? Ask your agent to help set this up.').count()).toBe(
      0,
    );
  });

  it('opens the same drawer from a goal commitment row', async () => {
    await app.page.goto(`${app.url}/goals`, { waitUntil: 'load' });
    const row = app.page.getByRole('button', { name: /Data Structures/ });
    await row.waitFor();
    await row.click();

    await drawer().waitFor();
    expect(await drawer().getAttribute('aria-label')).toBe('Data Structures detail');
    await drawer().getByRole('button', { name: 'Close Data Structures' }).click();
    await drawer().waitFor({ state: 'detached' });

    const focused = await app.page.evaluate(() => document.activeElement?.textContent ?? '');
    expect(focused).toContain('Data Structures');
  });

  it('uses no em dash in visible UI text', async () => {
    await openHome();
    await openDrawerFromCard('Build Blueprint');
    expect(await app.page.locator('body').innerText()).not.toContain('—');
    await app.page.keyboard.press('Escape');

    await app.page.goto(`${app.url}/goals`, { waitUntil: 'load' });
    await app.page.getByRole('button', { name: /Data Structures/ }).waitFor();
    expect(await app.page.locator('body').innerText()).not.toContain('—');
  });
});

async function panelTitleCount() {
  return app.page.locator('.focus-card', { hasText: 'Data Structures' }).count();
}

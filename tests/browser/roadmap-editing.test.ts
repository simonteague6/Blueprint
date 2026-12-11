import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../../src/operations/types.js';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

/** A local calendar date offset from the test machine's today, as YYYY-MM-DD. */
function day(offset: number): string {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function seed(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      {
        op: 'create_period',
        ref: 'ended',
        data: { name: 'Ended One', start_date: day(-60), end_date: day(-50) },
      },
      {
        op: 'create_period',
        ref: 'current',
        data: { name: 'Semester One', start_date: day(-10), end_date: day(10) },
      },
      {
        op: 'create_period',
        ref: 'edit',
        data: { name: 'Editable Period', start_date: day(-8), end_date: day(8) },
      },
      {
        op: 'create_period',
        ref: 'future',
        data: { name: 'Future One', start_date: day(20), end_date: day(30) },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Planned Current',
          type: 'reading',
          state: 'planned',
          period_ids: [{ ref: 'current' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Drop Current',
          type: 'reading',
          state: 'planned',
          period_ids: [{ ref: 'current' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Periods Current',
          type: 'reading',
          state: 'planned',
          period_ids: [{ ref: 'current' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Move Current',
          type: 'reading',
          state: 'planned',
          period_ids: [{ ref: 'current' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Leave Planned',
          type: 'reading',
          state: 'planned',
          period_ids: [{ ref: 'current' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Complete Ended',
          type: 'practice',
          state: 'paused',
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Planned Ended',
          type: 'practice',
          state: 'planned',
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Active Ended',
          type: 'practice',
          state: 'active',
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Paused Ended',
          type: 'practice',
          state: 'paused',
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Drop Ended',
          type: 'practice',
          state: 'paused',
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Move Ended',
          type: 'practice',
          state: 'planned',
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Completed Ended',
          type: 'practice',
          state: 'completed',
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Dropped Ended',
          type: 'practice',
          state: 'dropped',
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Planned Future',
          type: 'reading',
          state: 'planned',
          period_ids: [{ ref: 'future' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Placed Here',
          type: 'reading',
          state: 'active',
          period_ids: [{ ref: 'edit' }],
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

async function openRoadmap() {
  await app.page.goto(`${app.url}/roadmap`, { waitUntil: 'load' });
  await app.page.locator('.roadmap .board').waitFor();
}

function column(name: string) {
  return app.page.locator(`.col[aria-label="${name}"]`);
}

function card(title: string, periodName?: string) {
  const scope = periodName === undefined ? app.page : column(periodName);
  return scope.locator('.rcard', { hasText: title });
}

function noticeText(title: string, periodName?: string) {
  return card(title, periodName).locator('.notice-text');
}

function notice(title: string, periodName?: string) {
  return card(title, periodName).locator('.notice');
}

function drawer() {
  return app.page.getByRole('dialog');
}

async function expandEnded() {
  const stub = app.page.locator('.ended-stub', { hasText: 'Ended One' });
  if ((await stub.count()) > 0) {
    await stub.click();
    await app.page.getByRole('button', { name: 'Collapse Ended One' }).waitFor();
  }
}

async function openPlacementEditor(title: string, periodName?: string) {
  await notice(title, periodName).getByRole('button', { name: 'Periods' }).click();
  const form = drawer().getByRole('form', { name: 'Edit commitment' });
  await form.waitFor();
  return form;
}

describe('Roadmap notices', () => {
  it('shows the settled notice wording for current and ended periods', async () => {
    await openRoadmap();

    expect(await noticeText('Planned Current', 'Semester One').textContent()).toBe('Not started');
    expect(await card('Planned Current', 'Semester One').locator('.notice').innerText()).toContain(
      'Start',
    );
    expect(await card('Planned Current', 'Semester One').locator('.notice').innerText()).toContain(
      'Periods',
    );
    expect(await card('Planned Current', 'Semester One').locator('.notice').innerText()).toContain(
      'Drop',
    );

    await expandEnded();
    for (const title of ['Planned Ended', 'Active Ended', 'Paused Ended']) {
      expect(await noticeText(title, 'Ended One').textContent()).toBe(
        'Unfinished · Ended One ended',
      );
    }
    expect(
      await notice('Active Ended', 'Ended One').getByRole('button', { name: 'Start' }).count(),
    ).toBe(0);
    expect(
      await notice('Planned Ended', 'Ended One').getByRole('button', { name: 'Start' }).count(),
    ).toBe(1);

    expect(await card('Planned Future', 'Future One').locator('.notice').count()).toBe(0);
    expect(await card('Completed Ended').locator('.notice').count()).toBe(0);
    expect(await card('Dropped Ended').locator('.notice').count()).toBe(0);
  });

  it('Start clears a not-started notice and keeps the card', async () => {
    await openRoadmap();
    const planned = card('Planned Current', 'Semester One');

    await planned.locator('.notice').getByRole('button', { name: 'Start' }).click();
    await planned.locator('.state').filter({ hasText: 'Active' }).waitFor();
    await planned.locator('.notice').waitFor({ state: 'detached' });
    expect(await card('Planned Current', 'Semester One').count()).toBe(1);
  });

  it('Start sets an ended leftover to active and leaves the leftover in place', async () => {
    await openRoadmap();
    await expandEnded();
    const planned = card('Planned Ended', 'Ended One');

    await planned.locator('.notice').getByRole('button', { name: 'Start' }).click();
    await planned.locator('.state').filter({ hasText: 'Active' }).waitFor();
    expect(await noticeText('Planned Ended', 'Ended One').textContent()).toBe(
      'Unfinished · Ended One ended',
    );
    expect(await planned.locator('.notice').getByRole('button', { name: 'Start' }).count()).toBe(0);
  });

  it('Drop updates the current card and clears its not-started notice', async () => {
    await openRoadmap();

    await notice('Drop Current', 'Semester One').getByRole('button', { name: 'Drop' }).click();
    await card('Drop Current').locator('.state', { hasText: 'Dropped' }).waitFor();
    expect(await notice('Drop Current', 'Semester One').count()).toBe(0);
  });

  it('Drop clears the leftover notice in an expanded ended period', async () => {
    await openRoadmap();
    await expandEnded();

    await notice('Drop Ended', 'Ended One').getByRole('button', { name: 'Drop' }).click();
    await card('Drop Ended').locator('.state', { hasText: 'Dropped' }).waitFor();
    expect(await notice('Drop Ended', 'Ended One').count()).toBe(0);
  });

  it('Periods opens the drawer directly in placement editing', async () => {
    await openRoadmap();

    const form = await openPlacementEditor('Periods Current', 'Semester One');
    expect(await form.getByLabel('Semester One').isChecked()).toBe(true);
    expect(await drawer().getByRole('heading', { name: 'Periods Current' }).count()).toBe(1);

    await form.getByRole('button', { name: 'Cancel' }).click();
    await form.waitFor({ state: 'detached' });
    expect(await drawer().locator('.drawer-facts').count()).toBe(1);

    await drawer().getByRole('button', { name: 'Close Periods Current' }).click();
    await drawer().waitFor({ state: 'detached' });
  });

  it('moving the placement clears a not-started notice', async () => {
    await openRoadmap();

    const form = await openPlacementEditor('Move Current', 'Semester One');
    await form.getByLabel('Semester One').uncheck();
    await form.getByLabel('Future One').check();
    await form.getByRole('button', { name: 'Save' }).click();
    await form.waitFor({ state: 'detached' });
    await drawer().getByRole('button', { name: 'Close Move Current' }).click();

    await card('Move Current', 'Future One').waitFor();
    expect(await card('Move Current', 'Future One').locator('.notice').count()).toBe(0);
    expect(await card('Move Current').count()).toBe(1);
  });

  it('moving an ended leftover to a current period clears the leftover', async () => {
    await openRoadmap();
    await expandEnded();

    const form = await openPlacementEditor('Move Ended', 'Ended One');
    await form.getByLabel('Ended One').uncheck();
    await form.getByLabel('Semester One').check();
    await form.getByRole('button', { name: 'Save' }).click();
    await form.waitFor({ state: 'detached' });
    await drawer().getByRole('button', { name: 'Close Move Ended' }).click();

    const moved = card('Move Ended', 'Semester One');
    await moved.waitFor();
    expect(await moved.locator('.notice-text').textContent()).toBe('Not started');
    expect(await card('Move Ended').innerText()).not.toContain('Unfinished');
  });

  it('clears a not-started notice when the drawer leaves planned', async () => {
    await openRoadmap();
    const planned = card('Leave Planned', 'Semester One');

    await planned.locator('.rcard-open').click();
    await drawer().waitFor();
    await drawer()
      .getByRole('group', { name: 'State' })
      .getByRole('button', { name: 'Paused' })
      .click();

    await planned.locator('.notice').waitFor({ state: 'detached' });
    expect(await planned.locator('.state').textContent()).toBe('Paused');
    await drawer().getByRole('button', { name: 'Close Leave Planned' }).click();
  });

  it('clears an ended leftover when the drawer marks it completed', async () => {
    await openRoadmap();
    await expandEnded();
    const ended = card('Complete Ended', 'Ended One');

    await ended.locator('.rcard-open').click();
    await drawer().waitFor();
    await drawer()
      .getByRole('group', { name: 'State' })
      .getByRole('button', { name: 'Completed' })
      .click();

    await ended.locator('.state', { hasText: 'Completed' }).waitFor();
    expect(await ended.locator('.notice').count()).toBe(0);
    await drawer().getByRole('button', { name: 'Close Complete Ended' }).click();
  });

  it('does not clear notices from reloading or view state', async () => {
    await openRoadmap();
    const toggle = app.page.getByRole('checkbox', { name: 'Hide university courses' });

    await toggle.check();
    expect(await noticeText('Periods Current', 'Semester One').textContent()).toBe('Not started');
    await toggle.uncheck();

    await app.page.reload({ waitUntil: 'load' });
    await app.page.locator('.roadmap .board').waitFor();
    expect(await noticeText('Periods Current', 'Semester One').textContent()).toBe('Not started');
  });
});

describe('Roadmap period editing', () => {
  it('edits a period from its heading, saves, and keeps its placements', async () => {
    await openRoadmap();

    await column('Editable Period').locator('.col-name').click();
    const editor = app.page.getByRole('form', { name: 'Edit period' });
    await editor.waitFor();

    await editor.getByLabel('Name').fill('Edited Period');
    await editor.getByLabel('Start date').fill(day(-6));
    await editor.getByLabel('End date').fill(day(6));
    await editor.getByLabel('University period').check();
    await editor.getByRole('button', { name: 'Save' }).click();
    await editor.waitFor({ state: 'detached' });

    await column('Edited Period').waitFor();
    expect(await card('Placed Here', 'Edited Period').count()).toBe(1);
    expect(await column('Editable Period').count()).toBe(0);

    await column('Edited Period').locator('.col-name').click();
    const reopened = app.page.getByRole('form', { name: 'Edit period' });
    expect(await reopened.getByLabel('Name').inputValue()).toBe('Edited Period');
    expect(await reopened.getByLabel('Start date').inputValue()).toBe(day(-6));
    expect(await reopened.getByLabel('End date').inputValue()).toBe(day(6));
    expect(await reopened.getByLabel('University period').isChecked()).toBe(true);
    await reopened.getByRole('button', { name: 'Cancel' }).click();
    await reopened.waitFor({ state: 'detached' });
  });

  it('discards period edits on Cancel and on close', async () => {
    await openRoadmap();

    await column('Edited Period').locator('.col-name').click();
    let editor = app.page.getByRole('form', { name: 'Edit period' });
    await editor.getByLabel('Name').fill('Discard Name');
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await editor.waitFor({ state: 'detached' });
    expect(await column('Edited Period').count()).toBe(1);

    await column('Edited Period').locator('.col-name').click();
    editor = app.page.getByRole('form', { name: 'Edit period' });
    await editor.getByLabel('Name').fill('Closed Name');
    await editor.getByRole('button', { name: 'Close' }).click();
    await editor.waitFor({ state: 'detached' });
    expect(await column('Edited Period').count()).toBe(1);
    expect(await card('Placed Here', 'Edited Period').count()).toBe(1);
  });

  it('creates a period from the toolbar with the normal validation', async () => {
    await openRoadmap();

    await app.page.getByRole('button', { name: '+ New period' }).click();
    let editor = app.page.getByRole('form', { name: 'New period' });
    await editor.getByRole('button', { name: 'Save' }).click();
    await editor.getByText('Name is required.').waitFor();
    expect(await editor.getByText('Start date is required.').count()).toBe(1);
    expect(await editor.getByText('End date is required.').count()).toBe(1);

    await editor.getByLabel('Name').fill('New Block');
    await editor.getByLabel('Start date').fill(day(-2));
    await editor.getByLabel('End date').fill(day(2));
    await editor.getByLabel('University period').check();
    await editor.getByRole('button', { name: 'Save' }).click();
    await editor.waitFor({ state: 'detached' });

    await column('New Block').waitFor();

    await app.page.getByRole('button', { name: '+ New period' }).click();
    editor = app.page.getByRole('form', { name: 'New period' });
    await editor.getByLabel('Name').fill('New Block');
    await editor.getByLabel('Start date').fill(day(40));
    await editor.getByLabel('End date').fill(day(45));
    await editor.getByRole('button', { name: 'Save' }).click();
    await editor.getByText('A period named "New Block" already exists.').waitFor();
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await editor.waitFor({ state: 'detached' });
  });
});

describe('Roadmap commitment creation', () => {
  it('creates a commitment through the shared drawer form', async () => {
    await openRoadmap();

    await app.page.getByRole('button', { name: '+ New commitment' }).click();
    const form = drawer().getByRole('form', { name: 'New commitment' });
    await form.waitFor();

    await form.getByRole('button', { name: 'Save' }).click();
    await form.getByText('Title is required.').waitFor();
    expect(await form.getByText('Type is required.').count()).toBe(1);

    await form.getByLabel('Title').fill('Fresh Commitment');
    await form.getByLabel('Type').selectOption('reading');
    await form.getByLabel('Semester One').check();
    await form.getByRole('button', { name: 'Save' }).click();

    await form.waitFor({ state: 'detached' });
    expect(await drawer().getByRole('heading', { name: 'Fresh Commitment' }).count()).toBe(1);
    expect(await drawer().locator('.drawer-facts').count()).toBe(1);

    await drawer().getByRole('button', { name: 'Close Fresh Commitment' }).click();
    await drawer().waitFor({ state: 'detached' });
    await card('Fresh Commitment', 'Semester One').waitFor();
  });

  it('discards a new commitment on Cancel and on Escape', async () => {
    await openRoadmap();

    await app.page.getByRole('button', { name: '+ New commitment' }).click();
    let form = drawer().getByRole('form', { name: 'New commitment' });
    await form.getByLabel('Title').fill('Cancel New');
    await form.getByRole('button', { name: 'Cancel' }).click();
    await drawer().waitFor({ state: 'detached' });
    expect(await app.page.getByText('Cancel New').count()).toBe(0);

    await app.page.getByRole('button', { name: '+ New commitment' }).click();
    form = drawer().getByRole('form', { name: 'New commitment' });
    await form.getByLabel('Title').fill('Escape New');
    await app.page.keyboard.press('Escape');
    await drawer().waitFor({ state: 'detached' });
    expect(await app.page.getByText('Escape New').count()).toBe(0);
  });
});

describe('Roadmap copy', () => {
  it('uses no em dash in visible UI text', async () => {
    await openRoadmap();
    await expandEnded();
    expect(await app.page.locator('body').innerText()).not.toContain('—');

    await app.page.getByRole('button', { name: '+ New period' }).click();
    await app.page.getByRole('form', { name: 'New period' }).waitFor();
    expect(await app.page.locator('body').innerText()).not.toContain('—');
    await app.page
      .getByRole('form', { name: 'New period' })
      .getByRole('button', { name: 'Cancel' })
      .click();

    await app.page.getByRole('button', { name: '+ New commitment' }).click();
    await drawer().getByRole('form', { name: 'New commitment' }).waitFor();
    expect(await app.page.locator('body').innerText()).not.toContain('—');
  });
});

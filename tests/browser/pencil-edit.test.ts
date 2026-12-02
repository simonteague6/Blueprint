import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../../src/operations/types.js';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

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
        op: 'create_period',
        ref: 'spring',
        data: { name: 'Spring 2027', start_date: '2027-01-11', end_date: '2027-05-07' },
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
          credits: 300,
          period_ids: [{ ref: 'fall' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Cancel Draft',
          type: 'university_course',
          state: 'active',
          workload: 'light',
          course_code: 'CS 1010',
          credits: 200,
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Escape Draft',
          type: 'university_course',
          state: 'active',
          course_code: 'CS 2020',
          credits: 300,
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'State Draft',
          type: 'university_course',
          state: 'active',
          course_code: 'CS 3030',
          credits: 300,
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Stale Course',
          type: 'university_course',
          state: 'active',
          workload: 'light',
          course_code: 'CS 4040',
          credits: 300,
          period_ids: [{ ref: 'fall' }],
        },
      },
      {
        op: 'create_commitment',
        data: { title: 'Read SICP', type: 'reading', state: 'active' },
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

async function openHome() {
  await app.page.goto(`${app.url}/`, { waitUntil: 'load' });
  await app.page.locator('main section.home').waitFor();
}

function card(title: string) {
  return app.page.locator('.focus-card', { hasText: title });
}

function drawer() {
  return app.page.getByRole('dialog');
}

function editor() {
  return drawer().getByRole('form', { name: 'Edit commitment' });
}

async function openDrawer(title: string) {
  await card(title).click();
  await drawer().waitFor();
}

async function openEditor(title: string) {
  await openDrawer(title);
  await drawer()
    .getByRole('button', { name: `Edit ${title}` })
    .click();
  await editor().waitFor();
}

async function waitForActiveLabel(label: string) {
  await app.page.waitForFunction(
    (wanted) => document.activeElement?.getAttribute('aria-label') === wanted,
    label,
  );
}

async function waitForCardType(title: string, marker: string) {
  await app.page.waitForFunction(
    ({ title, marker }) => {
      const candidate = [...document.querySelectorAll('.focus-card')].find((element) =>
        element.textContent?.includes(title),
      );
      return candidate?.querySelector('.focus-type')?.textContent === marker;
    },
    { title, marker },
  );
}

async function waitForCardBadges(title: string, badges: string[]) {
  await app.page.waitForFunction(
    ({ title, badges }) => {
      const candidate = [...document.querySelectorAll('.focus-card')].find((element) =>
        element.textContent?.includes(title),
      );
      const cells = [...(candidate?.querySelectorAll('.focus-badges > *') ?? [])].map(
        (element) => element.textContent,
      );
      return JSON.stringify(cells) === JSON.stringify(badges);
    },
    { title, badges },
  );
}

async function pressState(label: string) {
  await drawer().getByRole('group', { name: 'State' }).getByRole('button', { name: label }).click();
  await app.page.waitForFunction((stateLabel) => {
    const dialog = document.querySelector('[role="dialog"]');
    const group = dialog?.querySelector('[role="group"][aria-label="State"]');
    const target = [...(group?.querySelectorAll('button') ?? [])].find(
      (candidate) => candidate.textContent === stateLabel,
    );
    return target?.getAttribute('aria-pressed') === 'true';
  }, label);
}

describe('commitment pencil editing', () => {
  it('opens edit with Save and Cancel and saves a university course without reload', async () => {
    await openHome();
    await openEditor('Data Structures');

    expect(await editor().getByRole('button', { name: 'Save' }).count()).toBe(1);
    expect(await editor().getByRole('button', { name: 'Cancel' }).count()).toBe(1);
    expect(await app.page.evaluate(() => document.activeElement?.closest('form') !== null)).toBe(
      true,
    );

    await editor().getByLabel('Course code').fill('CS 3000');
    await editor().getByLabel('Credits').fill('4');
    await editor().getByLabel('Workload').selectOption('heavy');
    await editor().getByLabel('Spring 2027').check();
    await editor().getByLabel('Fall 2026').uncheck();
    await editor().getByRole('button', { name: 'Save' }).click();

    await editor().waitFor({ state: 'detached' });
    expect(await drawer().locator('.drawer-type').textContent()).toBe('CS 3000');
    expect(await drawer().locator('.drawer-facts dd').allTextContents()).toEqual([
      'Heavy',
      '4',
      'Spring 2027',
    ]);

    await waitForCardType('Data Structures', 'CS 3000');
    await waitForCardBadges('Data Structures', ['Spring 2027', 'Heavy', '']);

    await drawer().getByRole('button', { name: 'Close Data Structures' }).click();
  });

  it('edits workload and placements on a non-university commitment', async () => {
    await openHome();
    await openEditor('Read SICP');

    expect(await editor().getByLabel('Course code').count()).toBe(0);
    expect(await editor().getByLabel('Credits').count()).toBe(0);

    await editor().getByLabel('Workload').selectOption('light');
    await editor().getByLabel('Fall 2026').check();
    await editor().getByRole('button', { name: 'Save' }).click();

    await editor().waitFor({ state: 'detached' });
    expect(await drawer().locator('.drawer-facts dd').allTextContents()).toEqual([
      'Light',
      'Fall 2026',
    ]);
    await waitForCardBadges('Read SICP', ['Fall 2026', 'Light', '']);

    await drawer().getByRole('button', { name: 'Close Read SICP' }).click();
  });

  it('discards a cancelled draft and reopens the saved values', async () => {
    await openHome();
    await openEditor('Cancel Draft');

    await editor().getByLabel('Course code').fill('ZZ 999');
    await editor().getByLabel('Credits').fill('9');
    await editor().getByRole('button', { name: 'Cancel' }).click();

    await editor().waitFor({ state: 'detached' });
    expect(await drawer().locator('.drawer-type').textContent()).toBe('CS 1010');
    expect(await drawer().locator('.drawer-facts dd').allTextContents()).toEqual([
      'Light',
      '2',
      'No period decided',
    ]);
    await waitForActiveLabel('Edit Cancel Draft');

    await drawer().getByRole('button', { name: 'Edit Cancel Draft' }).click();
    await editor().waitFor();
    expect(await editor().getByLabel('Course code').inputValue()).toBe('CS 1010');
    expect(await editor().getByLabel('Credits').inputValue()).toBe('2');
    expect(await editor().getByLabel('Workload').inputValue()).toBe('light');

    await drawer().getByRole('button', { name: 'Close Cancel Draft' }).click();
  });

  it('Escape discards the form but keeps the drawer, then closes the drawer', async () => {
    await openHome();
    await openEditor('Escape Draft');

    await editor().getByLabel('Course code').fill('ESC 999');
    await app.page.keyboard.press('Escape');
    await editor().waitFor({ state: 'detached' });
    expect(await drawer().isVisible()).toBe(true);
    expect(await drawer().locator('.drawer-type').textContent()).toBe('CS 2020');
    await waitForActiveLabel('Edit Escape Draft');

    await app.page.keyboard.press('Escape');
    await drawer().waitFor({ state: 'detached' });
    await app.page.waitForFunction(() => document.activeElement?.classList.contains('focus-card'));
    expect(await app.page.evaluate(() => document.activeElement?.textContent ?? '')).toContain(
      'Escape Draft',
    );
  });

  it('applies a state change immediately and leaves the draft alone', async () => {
    await openHome();
    await openEditor('State Draft');

    await editor().getByLabel('Course code').fill('DRAFT 1');
    await pressState('Paused');
    await card('State Draft').waitFor({ state: 'detached' });
    expect(await editor().getByLabel('Course code').inputValue()).toBe('DRAFT 1');

    await pressState('Active');
    await card('State Draft').waitFor();
    expect(await editor().getByLabel('Course code').inputValue()).toBe('DRAFT 1');

    await editor().getByRole('button', { name: 'Cancel' }).click();
    await editor().waitFor({ state: 'detached' });
    await drawer().getByRole('button', { name: 'Close State Draft' }).click();
  });

  it('reloads a stale save from the saved record and says it changed elsewhere', async () => {
    await openHome();
    await openEditor('Stale Course');

    await editor().getByLabel('Course code').fill('DRAFT 9');
    const applied = await app.page.evaluate(async (title) => {
      const list = await (await fetch('/api/commitments?state=active')).json();
      const record = list.items.find((item: { title: string }) => item.title === title);
      const read = await (await fetch(`/api/commitments/${record.id}`)).json();
      const response = await fetch('/api/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          read_tokens: [read.read_token],
          changes: [
            {
              op: 'update_commitment',
              id: record.id,
              data: { course_code: 'CS 9090', workload: 'heavy' },
            },
          ],
        }),
      });
      return (await response.json()).applied;
    }, 'Stale Course');
    expect(applied).toBe(true);

    await editor().getByRole('button', { name: 'Save' }).click();

    const notice = drawer().getByText('Changed elsewhere. Showing the saved record.');
    await notice.waitFor();
    expect(await editor().isVisible()).toBe(true);
    expect(await editor().getByLabel('Course code').inputValue()).toBe('CS 9090');
    expect(await editor().getByLabel('Workload').inputValue()).toBe('heavy');
    expect(await app.page.locator('body').innerText()).not.toContain('—');

    await editor().getByRole('button', { name: 'Cancel' }).click();
    await editor().waitFor({ state: 'detached' });
    expect(await drawer().locator('.drawer-type').textContent()).toBe('CS 9090');
    expect(await drawer().locator('.drawer-facts dd').allTextContents()).toEqual([
      'Heavy',
      '3',
      'Fall 2026',
    ]);
    await waitForCardType('Stale Course', 'CS 9090');

    await drawer().getByRole('button', { name: 'Close Stale Course' }).click();
  });
});

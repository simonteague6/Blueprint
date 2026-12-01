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
        ref: 'autumn',
        data: {
          name: 'Autumn Semester',
          start_date: day(-10),
          end_date: day(10),
          university: true,
        },
      },
      {
        op: 'create_period',
        ref: 'spring',
        data: {
          name: 'Spring Semester',
          start_date: day(20),
          end_date: day(80),
          university: true,
        },
      },
      {
        op: 'create_period',
        ref: 'thesis',
        data: {
          name: 'Thesis Semester',
          start_date: day(100),
          end_date: day(140),
          university: true,
        },
      },
      {
        op: 'create_period',
        ref: 'emptyFuture',
        data: {
          name: 'Empty Future',
          start_date: day(200),
          end_date: day(240),
          university: true,
        },
      },
      {
        op: 'create_period',
        ref: 'ended',
        data: {
          name: 'Past Semester',
          start_date: day(-100),
          end_date: day(-90),
          university: true,
        },
      },
      {
        op: 'create_period',
        ref: 'unmarked',
        data: {
          name: 'Unmarked Period',
          start_date: day(-5),
          end_date: day(5),
          university: false,
        },
      },
      {
        op: 'create_period',
        ref: 'droppedOnly',
        data: {
          name: 'Dropped Only',
          start_date: day(-2),
          end_date: day(2),
          university: true,
        },
      },
      {
        op: 'create_period',
        ref: 'nonCourse',
        data: {
          name: 'Non Course Period',
          start_date: day(-3),
          end_date: day(3),
          university: true,
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Algebra',
          type: 'university_course',
          state: 'active',
          course_code: 'MATH 101',
          credits: 300,
          period_ids: [{ ref: 'autumn' }, { ref: 'spring' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'History',
          type: 'university_course',
          state: 'completed',
          course_code: 'HIST 201',
          credits: null,
          period_ids: [{ ref: 'autumn' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Dropped Course',
          type: 'university_course',
          state: 'dropped',
          course_code: 'DROP 100',
          credits: 500,
          period_ids: [{ ref: 'autumn' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Biology',
          type: 'university_course',
          state: 'planned',
          credits: 400,
          period_ids: [{ ref: 'spring' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Thesis',
          type: 'university_course',
          state: 'planned',
          course_code: 'THES 900',
          credits: 900,
          period_ids: [{ ref: 'thesis' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Legacy Course',
          type: 'university_course',
          state: 'completed',
          course_code: 'OLD 100',
          credits: 0,
          period_ids: [{ ref: 'ended' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Ghost Course',
          type: 'university_course',
          state: 'dropped',
          course_code: 'GHOST 1',
          credits: 300,
          period_ids: [{ ref: 'droppedOnly' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Unmarked Course',
          type: 'university_course',
          state: 'active',
          course_code: 'UNM 101',
          credits: 500,
          period_ids: [{ ref: 'unmarked' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Reading Thing',
          type: 'reading',
          state: 'active',
          period_ids: [{ ref: 'nonCourse' }],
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

async function openProjection() {
  await app.page.getByRole('tab', { name: 'University projection' }).click();
  await app.page.locator('.proj-grid').waitFor();
}

function projectionColumn(name: string) {
  return app.page.locator(`.proj-col[aria-label="${name}"]`);
}

function projectionRow(period: string, title: string) {
  return projectionColumn(period).locator('.proj-row', { hasText: title });
}

async function text(locator: { innerText(): Promise<string> }) {
  return (await locator.innerText()).replace(/\s+/g, ' ').trim();
}

describe('Roadmap university projection', () => {
  it('lists only marked, not-ended periods holding a non-dropped university course', async () => {
    await openRoadmap();
    await openProjection();

    expect(
      await app.page
        .locator('.proj-col')
        .evaluateAll((columns) => columns.map((column) => column.getAttribute('aria-label'))),
    ).toEqual(['Autumn Semester', 'Spring Semester', 'Thesis Semester']);

    for (const absent of [
      'Empty Future',
      'Past Semester',
      'Unmarked Period',
      'Dropped Only',
      'Non Course Period',
    ]) {
      expect(await app.page.getByText(absent).count()).toBe(0);
    }
  });

  it('keeps completed courses and drops dropped courses', async () => {
    await openRoadmap();
    await openProjection();

    expect(await projectionRow('Autumn Semester', 'History').count()).toBe(1);
    expect(await projectionRow('Autumn Semester', 'Dropped Course').count()).toBe(0);
    expect(await app.page.getByText('Ghost Course').count()).toBe(0);
    expect(await app.page.getByText('Dropped Only').count()).toBe(0);
  });

  it('counts a shared placement in each period and once in the grand total', async () => {
    await openRoadmap();
    await openProjection();

    expect(await app.page.locator('.proj-row', { hasText: 'Algebra' }).count()).toBe(2);
    expect(await text(projectionColumn('Autumn Semester').locator('.dates'))).toBe('3 credits');
    expect(await text(projectionColumn('Spring Semester').locator('.dates'))).toBe('7 credits');
    expect(await text(projectionColumn('Thesis Semester').locator('.dates'))).toBe('9 credits');
    expect(await text(app.page.locator('.proj-total'))).toBe('16 credits across 3 periods');
  });

  it('flags unknown credits instead of treating them as zero', async () => {
    await openRoadmap();
    await openProjection();

    expect(await text(projectionRow('Autumn Semester', 'History').locator('.cr'))).toBe('Unknown');
    expect(await text(projectionColumn('Autumn Semester').locator('.col-head .proj-unknown'))).toBe(
      '1 credit unknown',
    );
    expect(await text(projectionColumn('Autumn Semester').locator('.dates'))).toBe('3 credits');
    expect(await text(app.page.locator('.proj-summary'))).toContain('1 credit unknown');
    expect(await text(app.page.locator('.proj-total'))).not.toContain('0 credits');
  });

  it('falls back to a plain marker when a course has no code', async () => {
    await openRoadmap();
    await openProjection();

    expect(await text(projectionRow('Spring Semester', 'Biology').locator('.code'))).toBe(
      'No code',
    );
    expect(await text(projectionRow('Autumn Semester', 'Algebra').locator('.code'))).toBe(
      'MATH 101',
    );
  });

  it('is a view state of /roadmap with no extra tab and no saved change', async () => {
    await openRoadmap();
    const before = app.page.url();
    const tabs = await app.page
      .getByRole('navigation', { name: 'Main' })
      .locator('a')
      .allTextContents();

    await openProjection();

    expect(app.page.url()).toBe(before);
    expect(new URL(app.page.url()).pathname).toBe('/roadmap');
    expect(
      await app.page.getByRole('navigation', { name: 'Main' }).locator('a').allTextContents(),
    ).toEqual(tabs);
    expect(await app.page.locator('nav a[aria-current="page"]').textContent()).toBe('Roadmap');
    expect(await app.page.getByRole('checkbox', { name: 'Hide university courses' }).count()).toBe(
      0,
    );

    await app.page.getByRole('tab', { name: 'Periods' }).click();
    await app.page.locator('.board').waitFor();
    expect(await app.page.getByRole('checkbox', { name: 'Hide university courses' }).count()).toBe(
      1,
    );
    expect(await app.page.locator('.rcard', { hasText: 'Algebra' }).count()).toBe(2);
  });

  it('opens the shared drawer from a course row', async () => {
    await openRoadmap();
    await openProjection();

    await projectionRow('Autumn Semester', 'History').click();
    const drawer = app.page.getByRole('dialog');
    await drawer.waitFor();
    expect(await drawer.getAttribute('aria-label')).toBe('History detail');

    await app.page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'detached' });
  });

  it('uses no em dash in visible UI text', async () => {
    await openRoadmap();
    await openProjection();

    expect(await app.page.locator('body').innerText()).not.toContain('—');
  });
});

describe('Empty university projection', () => {
  let emptyApp: BrowserApp;

  beforeAll(async () => {
    emptyApp = await startBrowserApp((operations) => {
      succeed(operations, {
        read_tokens: [],
        changes: [
          {
            op: 'create_period',
            data: {
              name: 'Empty Marked',
              start_date: day(-5),
              end_date: day(5),
              university: true,
            },
          },
          {
            op: 'create_period',
            ref: 'unmarked',
            data: {
              name: 'Unmarked Period',
              start_date: day(-2),
              end_date: day(2),
              university: false,
            },
          },
          {
            op: 'create_commitment',
            data: {
              title: 'Unmarked Course',
              type: 'university_course',
              state: 'active',
              credits: 300,
              period_ids: [{ ref: 'unmarked' }],
            },
          },
        ],
      });
    });
  });

  afterAll(async () => {
    await emptyApp?.stop();
  });

  it('shows one plain line without an explainer', async () => {
    await emptyApp.page.goto(`${emptyApp.url}/roadmap`, { waitUntil: 'load' });
    await emptyApp.page.getByRole('tab', { name: 'University projection' }).click();

    const empty = emptyApp.page.locator('.empty-window');
    await empty.waitFor();
    expect(await text(empty)).toBe('No university courses in marked periods');
    expect(await emptyApp.page.locator('.projection').count()).toBe(0);
  });
});

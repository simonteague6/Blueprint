import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../../src/operations/types.js';
import { formatShortDate } from '../../src/ui/periods/dates.js';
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

const shortDay = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** The condensed range the Home header shows, matching its repeated-part rule. */
function compactRange(start: string, end: string): string {
  const dayOf = (iso: string) => shortDay.format(new Date(`${iso}T00:00:00Z`));
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  if (start === end) return `${dayOf(start)}, ${startYear}`;
  if (startYear !== endYear) {
    return `${dayOf(start)}, ${startYear} – ${dayOf(end)}, ${endYear}`;
  }
  if (start.slice(5, 7) === end.slice(5, 7)) {
    return `${dayOf(start)}–${Number(end.slice(8, 10))}, ${endYear}`;
  }
  return `${dayOf(start)} – ${dayOf(end)}, ${endYear}`;
}

function seed(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      {
        op: 'create_period',
        ref: 'endedLeftover',
        data: { name: 'Old Semester', start_date: day(-60), end_date: day(-40) },
      },
      {
        op: 'create_period',
        ref: 'endedEmpty',
        data: { name: 'Old Break', start_date: day(-90), end_date: day(-80) },
      },
      {
        op: 'create_period',
        ref: 'currentMain',
        data: { name: 'Semester One', start_date: day(-10), end_date: day(10) },
      },
      {
        op: 'create_period',
        ref: 'currentOverlap',
        data: { name: 'Overlap Sprint', start_date: day(-5), end_date: day(5) },
      },
      {
        op: 'create_period',
        ref: 'futureSoon',
        data: { name: 'Future Soon', start_date: day(3), end_date: day(8) },
      },
      {
        op: 'create_period',
        ref: 'futureLater',
        data: { name: 'Future Later', start_date: day(50), end_date: day(60) },
      },
      {
        op: 'create_period',
        ref: 'futureThird',
        data: { name: 'Future Third', start_date: day(120), end_date: day(130) },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Old Paper',
          type: 'reading',
          state: 'active',
          period_ids: [{ ref: 'endedLeftover' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Old Notes',
          type: 'practice',
          state: 'paused',
          period_ids: [{ ref: 'endedLeftover' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Current Work',
          type: 'project',
          state: 'active',
          period_ids: [{ ref: 'currentMain' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Overlap Work',
          type: 'project',
          state: 'active',
          period_ids: [{ ref: 'currentOverlap' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Planned Current',
          type: 'course',
          state: 'planned',
          period_ids: [{ ref: 'currentMain' }],
        },
      },
      {
        op: 'create_commitment',
        data: { title: 'Loose Work', type: 'project', state: 'active' },
      },
    ],
  });
}

function seedOneCurrent(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      {
        op: 'create_period',
        ref: 'only',
        data: { name: 'Only Semester', start_date: day(-3), end_date: day(0) },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Solo Work',
          type: 'project',
          state: 'active',
          period_ids: [{ ref: 'only' }],
        },
      },
    ],
  });
}

function seedNoCurrent(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      {
        op: 'create_period',
        ref: 'next',
        data: { name: 'Next Term', start_date: day(5), end_date: day(15) },
      },
      {
        op: 'create_commitment',
        data: { title: 'Waiting Work', type: 'project', state: 'active' },
      },
    ],
  });
}

function seedNoPeriods(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      { op: 'create_commitment', data: { title: 'Loose Work', type: 'project', state: 'active' } },
    ],
  });
}

let app: BrowserApp;
let oneCurrentApp: BrowserApp;
let noCurrentApp: BrowserApp;
let noPeriodsApp: BrowserApp;

beforeAll(async () => {
  app = await startBrowserApp(seed);
  oneCurrentApp = await startBrowserApp(seedOneCurrent);
  noCurrentApp = await startBrowserApp(seedNoCurrent);
  noPeriodsApp = await startBrowserApp(seedNoPeriods);
});

afterAll(async () => {
  await app?.stop();
  await oneCurrentApp?.stop();
  await noCurrentApp?.stop();
  await noPeriodsApp?.stop();
});

async function openHome(target: BrowserApp = app) {
  await target.page.goto(`${target.url}/`, { waitUntil: 'load' });
  await target.page.locator('.period').waitFor();
}

function periodBlock(name: string) {
  return app.page.locator('.period-heads .period-title', { hasText: name });
}

function noticeCount(locator: ReturnType<typeof app.page.locator>) {
  return locator.locator('.notice-count');
}

function drawer() {
  return app.page.getByRole('dialog');
}

async function setDrawerState(label: string) {
  await drawer().getByRole('group', { name: 'State' }).getByRole('button', { name: label }).click();
}

describe('Home period header', () => {
  it('names every current period, the first prominent and the rest also current', async () => {
    await openHome();

    const headings = app.page.locator('.period-heads .period-title');
    expect(await headings.count()).toBe(2);

    const first = headings.nth(0);
    expect(await first.locator('h1').textContent()).toBe('Semester One');
    expect(await first.locator('h2').count()).toBe(0);
    expect(await first.locator('.also-current').count()).toBe(0);

    const second = headings.nth(1);
    expect(await second.locator('h1').count()).toBe(0);
    expect(await second.locator('h2').textContent()).toBe('Overlap Sprint');
    expect(await second.locator('.also-current').textContent()).toBe('also current');
  });

  it('shows each current period its own dates and days left', async () => {
    await openHome();

    expect(await periodBlock('Semester One').locator('.dates').textContent()).toBe(
      compactRange(day(-10), day(10)),
    );
    expect(await periodBlock('Semester One').locator('.left').innerText()).toContain(
      '10 days left',
    );
    expect(await periodBlock('Overlap Sprint').locator('.left').innerText()).toContain(
      '5 days left',
    );
  });

  it('shows one current period without an also-current mark', async () => {
    await openHome(oneCurrentApp);

    const headers = oneCurrentApp.page.locator('.period-heads .period-title');
    expect(await headers.count()).toBe(1);
    expect(await headers.locator('h1').textContent()).toBe('Only Semester');
    expect(await headers.locator('h2').count()).toBe(0);
    expect(await headers.locator('.also-current').count()).toBe(0);
    expect(await headers.locator('.dates').textContent()).toBe(compactRange(day(-3), day(0)));
    expect(await headers.locator('.left').innerText()).toContain('Ends today');
  });

  it('puts notice counts only where a period has notices', async () => {
    await openHome();

    expect(await noticeCount(periodBlock('Semester One')).innerText()).toBe('1 notice');
    expect(await noticeCount(periodBlock('Overlap Sprint')).count()).toBe(0);

    const endedNotes = app.page.locator('.period .notes');
    expect(await endedNotes.locator('.notice-count').innerText()).toBe('2 notices');
    expect(await app.page.locator('.notice-count').count()).toBe(2);
  });

  it('labels the next future periods by proximity and leaves later periods out', async () => {
    await openHome();
    expect(await app.page.locator('.next-periods li').count()).toBe(0);

    await app.page.locator('.timeline-toggle').click();
    const next = app.page.locator('.next-periods li');
    expect(await next.count()).toBe(2);
    expect(await next.nth(0).innerText()).toContain('Future Soon');
    expect(await next.nth(0).innerText()).toContain('in 3 days');
    expect(await next.nth(1).innerText()).toContain('Future Later');
    expect(await next.nth(1).innerText()).toContain('in 7 wk');
    expect(await app.page.getByText('Future Third').count()).toBe(0);
  });

  it('draws a today marker, overlap lanes, and ended leftovers on the strip', async () => {
    await openHome();
    await app.page.locator('.timeline-toggle').click();

    const strip = app.page.locator('.period .roadmap-timeline');
    await strip.waitFor();
    expect(await strip.locator('.today').count()).toBe(1);
    expect((await strip.locator('.today').boundingBox())?.height ?? 0).toBeGreaterThan(0);

    const lanes = strip.locator('.lane');
    expect(await lanes.count()).toBeGreaterThanOrEqual(2);
    const texts = await lanes.allTextContents();
    const semesterLane = texts.findIndex((text) => text.includes('Semester One'));
    const overlapLane = texts.findIndex((text) => text.includes('Overlap'));
    expect(semesterLane).not.toBe(-1);
    expect(overlapLane).not.toBe(-1);
    expect(semesterLane).not.toBe(overlapLane);

    expect(await strip.locator('.bar[title^="Old Semester"]').count()).toBe(1);
    expect(await strip.locator('.bar[title^="Old Break"]').count()).toBe(0);
    expect(await strip.locator('.bar').count()).toBe(5);
  });

  it('opens Roadmap focused on the period a notice count names, expanding its stub', async () => {
    await openHome();

    const link = app.page.locator('.period .notes .notice-count');
    const href = await link.getAttribute('href');
    expect(href).toMatch(/^\/roadmap\?period=/);
    const periodId = new URL(href ?? '', app.url).searchParams.get('period');

    await link.click();
    await app.page.waitForURL('**/roadmap?period=*');
    const column = app.page.locator(`.col[data-period-id="${periodId}"]`);
    await column.waitFor();

    expect(await app.page.locator('.ended-stub', { hasText: 'Old Semester' }).count()).toBe(0);
    expect((await column.getAttribute('class'))?.split(' ')).toContain('focused');
    expect(
      await app.page.evaluate(() => document.activeElement?.getAttribute('data-period-id')),
    ).toBe(periodId);
  });

  it('recomputes notice counts after an operations write without stored state', async () => {
    await openHome();
    expect(await noticeCount(periodBlock('Semester One')).innerText()).toBe('1 notice');

    await app.page.getByRole('link', { name: 'Roadmap' }).click();
    await app.page.locator('.roadmap .board').waitFor();
    await app.page.locator('.rcard', { hasText: 'Planned Current' }).locator('.rcard-open').click();
    await drawer().waitFor();
    await setDrawerState('Active');
    await drawer().getByRole('button', { name: 'Close Planned Current' }).click();
    await drawer().waitFor({ state: 'detached' });

    await app.page.getByRole('link', { name: 'Home' }).click();
    await app.page.locator('.period').waitFor();
    expect(await noticeCount(periodBlock('Semester One')).count()).toBe(0);

    await app.page.getByRole('link', { name: 'Roadmap' }).click();
    await app.page.locator('.roadmap .board').waitFor();
    await app.page.locator('.rcard', { hasText: 'Planned Current' }).locator('.rcard-open').click();
    await drawer().waitFor();
    await setDrawerState('Planned');
    await drawer().getByRole('button', { name: 'Close Planned Current' }).click();
    await drawer().waitFor({ state: 'detached' });

    await app.page.getByRole('link', { name: 'Home' }).click();
    await app.page.locator('.period').waitFor();
    expect(await noticeCount(periodBlock('Semester One')).innerText()).toBe('1 notice');
  });

  it('keeps the active column active-only and in read order below the header', async () => {
    await openHome();

    expect(await app.page.locator('.focus-list .focus-title').allTextContents()).toEqual([
      'Old Paper',
      'Current Work',
      'Overlap Work',
      'Loose Work',
    ]);
    expect(await app.page.getByText('Planned Current').count()).toBe(0);
    expect(await app.page.getByText('Old Notes').count()).toBe(0);
  });

  it('says No current period with today and the quiet line when periods exist', async () => {
    await openHome(noCurrentApp);

    const header = noCurrentApp.page.locator('.period');
    expect(await header.locator('h1').textContent()).toBe('No current period');
    expect(await header.locator('.dates').textContent()).toBe(formatShortDate(day(0)));
    expect(await header.locator('.period-empty').textContent()).toBe(
      'Active commitments still show below.',
    );
    expect(
      await noCurrentApp.page.locator('.focus-card', { hasText: 'Waiting Work' }).count(),
    ).toBe(1);
  });

  it('says No periods with today and the quiet line when none are defined', async () => {
    await openHome(noPeriodsApp);

    const header = noPeriodsApp.page.locator('.period');
    expect(await header.locator('h1').textContent()).toBe('No periods');
    expect(await header.locator('.dates').textContent()).toBe(formatShortDate(day(0)));
    expect(await header.locator('.period-empty').textContent()).toBe(
      'Active commitments still show below.',
    );
    expect(await header.locator('.roadmap-timeline').count()).toBe(0);
    expect(await noPeriodsApp.page.locator('.focus-card', { hasText: 'Loose Work' }).count()).toBe(
      1,
    );
  });

  it('uses no em dash in visible UI text', async () => {
    await openHome();
    expect(await app.page.locator('body').innerText()).not.toContain('—');
  });
});

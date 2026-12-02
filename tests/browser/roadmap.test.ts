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
        ref: 'endedEmpty',
        data: { name: 'Ended Empty', start_date: day(-80), end_date: day(-70) },
      },
      {
        op: 'create_period',
        ref: 'endedOne',
        data: { name: 'Ended One', start_date: day(-60), end_date: day(-50) },
      },
      {
        op: 'create_period',
        ref: 'endedTwo',
        data: { name: 'Ended Two', start_date: day(-45), end_date: day(-35) },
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
        ref: 'futureOne',
        data: { name: 'Future One', start_date: day(20), end_date: day(30) },
      },
      {
        op: 'create_period',
        ref: 'futureTwo',
        data: { name: 'Future Two', start_date: day(40), end_date: day(50) },
      },
      {
        op: 'create_period',
        ref: 'futureThree',
        data: { name: 'Future Three', start_date: day(60), end_date: day(70) },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Old Paper',
          type: 'reading',
          state: 'active',
          period_ids: [{ ref: 'endedOne' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Old Lab',
          type: 'practice',
          state: 'paused',
          period_ids: [{ ref: 'endedTwo' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Shared Reading',
          type: 'reading',
          state: 'active',
          workload: 'medium',
          period_ids: [{ ref: 'currentMain' }, { ref: 'currentOverlap' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'University Course',
          type: 'university_course',
          state: 'active',
          workload: 'heavy',
          course_code: 'CS 101',
          credits: 300,
          period_ids: [{ ref: 'currentMain' }],
        },
      },
      {
        op: 'create_commitment',
        data: { title: 'Undecided Project', type: 'project', state: 'active' },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Planned Future',
          type: 'course',
          state: 'planned',
          period_ids: [{ ref: 'futureOne' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Paused Paper',
          type: 'practice',
          state: 'paused',
          period_ids: [{ ref: 'futureTwo' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Finished Course',
          type: 'course',
          state: 'completed',
          period_ids: [{ ref: 'currentMain' }],
        },
      },
      {
        op: 'create_commitment',
        data: {
          title: 'Dropped Project',
          type: 'project',
          state: 'dropped',
          period_ids: [{ ref: 'currentMain' }],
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

function headings() {
  return app.page.locator('.board .col-head h2').allTextContents();
}

function stub(name: string) {
  return app.page.locator('.ended-stub', { hasText: name });
}

function card(title: string) {
  return app.page.locator('.rcard', { hasText: title });
}

function drawer() {
  return app.page.getByRole('dialog');
}

function luminance(color: string): number {
  const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

describe('Roadmap periods', () => {
  it('shows current and the next two future periods in date order', async () => {
    await openRoadmap();

    expect(await headings()).toEqual([
      'Semester One',
      'Overlap Sprint',
      'Future One',
      'Future Two',
    ]);
    expect(await app.page.getByText('Future Three').count()).toBe(0);
    expect(await app.page.getByRole('heading', { name: 'Semester One' }).isVisible()).toBe(true);
  });

  it('puts overlapping periods in separate strip lanes and side-by-side columns', async () => {
    await openRoadmap();

    const lanes = app.page.locator('.roadmap-timeline .lane');
    expect(await lanes.count()).toBe(2);
    const texts = await lanes.allTextContents();
    const semesterLane = texts.findIndex((text) => text.includes('Semester One'));
    const overlapLane = texts.findIndex((text) => text.includes('Overlap'));
    expect(semesterLane).not.toBe(-1);
    expect(overlapLane).not.toBe(-1);
    expect(semesterLane).not.toBe(overlapLane);

    expect(await app.page.locator('.roadmap-timeline .bar').count()).toBe(6);
    expect(await app.page.locator('.roadmap-timeline .bar[title^="Ended One"]').count()).toBe(1);
    expect(await app.page.locator('.roadmap-timeline .bar[title^="Future Three"]').count()).toBe(0);

    const today = app.page.locator('.roadmap-timeline .today');
    expect(await today.count()).toBe(1);
    const marker = await today.boundingBox();
    expect(marker?.height ?? 0).toBeGreaterThan(0);

    const semester = await app.page.locator('.col[aria-label="Semester One"]').boundingBox();
    const overlap = await app.page.locator('.col[aria-label="Overlap Sprint"]').boundingBox();
    expect(semester?.x).not.toBe(overlap?.x);
    expect(Math.abs((semester?.y ?? 0) - (overlap?.y ?? 0))).toBeLessThanOrEqual(2);
  });

  it('lifts the current period columns above the faded rest', async () => {
    await openRoadmap();

    const surfaces = await app.page.evaluate(() => {
      const read = (selector: string) => {
        const element = document.querySelector(selector);
        return element === null ? null : getComputedStyle(element).backgroundColor;
      };
      return {
        current: read('.col.current'),
        future: read('.col.future'),
        currentMarks: document.querySelectorAll('.col.current .current-mark').length,
      };
    });

    expect(surfaces.currentMarks).toBe(2);
    expect(surfaces.current).not.toBeNull();
    expect(surfaces.future).not.toBeNull();
    expect(surfaces.current).not.toBe(surfaces.future);
    expect(luminance(surfaces.current ?? '')).toBeGreaterThan(luminance(surfaces.future ?? ''));
  });

  it('expands and collapses each ended leftover stub on its own', async () => {
    await openRoadmap();

    expect(await stub('Ended One').getAttribute('aria-expanded')).toBe('false');
    expect(await stub('Ended One').innerText()).toContain('1 notice');
    expect(await stub('Ended Two').innerText()).toContain('1 notice');

    await stub('Ended One').click();
    await app.page.getByRole('button', { name: 'Collapse Ended One' }).waitFor();
    expect(await stub('Ended Two').getAttribute('aria-expanded')).toBe('false');
    expect(await card('Old Paper').count()).toBe(1);

    await app.page.getByRole('button', { name: 'Collapse Ended One' }).click();
    await stub('Ended One').waitFor();
    expect(await card('Old Paper').count()).toBe(0);

    await stub('Ended Two').focus();
    await app.page.keyboard.press('Enter');
    await app.page.getByRole('button', { name: 'Collapse Ended Two' }).waitFor();
    expect(await stub('Ended One').getAttribute('aria-expanded')).toBe('false');
    expect(await card('Old Lab').count()).toBe(1);

    await app.page.getByRole('button', { name: 'Collapse Ended Two' }).focus();
    await app.page.keyboard.press('Enter');
    await stub('Ended Two').waitFor();
    expect(await card('Old Lab').count()).toBe(0);
  });

  it('never shows an ended period without leftovers', async () => {
    await openRoadmap();

    expect(await app.page.getByText('Ended Empty').count()).toBe(0);
    expect(await app.page.locator('.ended-stub', { hasText: 'Ended Empty' }).count()).toBe(0);
  });

  it('shows every state as a card with its markers', async () => {
    await openRoadmap();

    const university = card('University Course');
    expect(await university.locator('.rcard-title').textContent()).toBe('University Course');
    expect(await university.locator('.type').textContent()).toBe('CS 101');
    expect(await university.locator('.state').textContent()).toBe('Active');
    expect(await university.locator('.workload').textContent()).toBe('Heavy');

    const shared = card('Shared Reading').first();
    expect(await shared.locator('.type').textContent()).toBe('Reading');
    expect(await shared.locator('.state').textContent()).toBe('Active');
    expect(await shared.locator('.workload').textContent()).toBe('Medium');

    const planned = card('Planned Future');
    expect(await planned.locator('.state').textContent()).toBe('Planned');
    expect(await planned.locator('.workload').count()).toBe(0);

    expect(await card('Paused Paper').locator('.state').textContent()).toBe('Paused');
    expect(await card('Finished Course').locator('.state').textContent()).toBe('Completed');
    expect(await card('Dropped Project').locator('.state').textContent()).toBe('Dropped');
  });

  it('renders one card per placement, highlights every appearance, and names the other period', async () => {
    await openRoadmap();

    const shared = card('Shared Reading');
    expect(await shared.count()).toBe(2);
    const also = await shared.locator('.same').allTextContents();
    expect(also.sort()).toEqual(
      ['Same commitment · also in Overlap Sprint', 'Same commitment · also in Semester One'].sort(),
    );

    await shared.first().locator('.rcard-open').focus();
    await app.page.keyboard.press('Enter');
    await drawer().waitFor();
    expect(await drawer().getAttribute('aria-label')).toBe('Shared Reading detail');
    expect(await app.page.locator('.rcard.selected', { hasText: 'Shared Reading' }).count()).toBe(
      2,
    );

    await app.page.keyboard.press('Escape');
    await drawer().waitFor({ state: 'detached' });
  });

  it('lists unplaced commitments in the No period decided row with a count', async () => {
    await openRoadmap();

    const row = app.page.locator('.undecided-row');
    await row.waitFor();
    expect(await row.locator('h2').innerText()).toContain('No period decided');
    expect(await row.locator('h2 .num').textContent()).toBe('1');
    expect(await row.locator('.rcard').count()).toBe(1);
    expect(await row.locator('.rcard').innerText()).toContain('Undecided Project');
  });

  it('hides university courses as a view-only toggle and leaves the columns in place', async () => {
    await openRoadmap();

    expect(await card('University Course').count()).toBe(1);
    const before = await headings();

    const toggle = app.page.getByRole('checkbox', { name: 'Hide university courses' });
    expect(await toggle.isChecked()).toBe(false);
    await toggle.check();

    await card('University Course').waitFor({ state: 'detached' });
    expect(await headings()).toEqual(before);
    expect(await card('Shared Reading').count()).toBe(2);
    expect(await toggle.isChecked()).toBe(true);

    await app.page.reload({ waitUntil: 'load' });
    await app.page.locator('.roadmap .board').waitFor();
    await card('University Course').waitFor();
    expect(
      await app.page.getByRole('checkbox', { name: 'Hide university courses' }).isChecked(),
    ).toBe(false);
  });

  it('reruns its reads after a drawer write without a reload', async () => {
    await openRoadmap();

    await card('Shared Reading').first().locator('.rcard-open').click();
    await drawer().waitFor();
    await drawer()
      .getByRole('group', { name: 'State' })
      .getByRole('button', { name: 'Completed' })
      .click();

    await app.page.waitForFunction(
      () =>
        ![...document.querySelectorAll('.rcard')].some((el) =>
          el.textContent?.includes('Shared Reading'),
        ),
    );

    await drawer()
      .getByRole('group', { name: 'State' })
      .getByRole('button', { name: 'Active' })
      .click();
    // The post-write read rerun briefly blanks the board, so poll for the
    // settled count instead of sampling once.
    await expect.poll(() => card('Shared Reading').count()).toBe(2);

    await drawer().getByRole('button', { name: 'Close Shared Reading' }).click();
    await drawer().waitFor({ state: 'detached' });
  });

  it('uses no em dash in visible UI text', async () => {
    await openRoadmap();

    await stub('Ended One').click();
    await app.page.getByRole('button', { name: 'Collapse Ended One' }).waitFor();
    await card('University Course').locator('.rcard-open').click();
    await drawer().waitFor();

    expect(await app.page.locator('body').innerText()).not.toContain('—');
  });
});

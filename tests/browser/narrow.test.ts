import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../../src/operations/types.js';
import { localToday } from '../../src/shared/today.js';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

function day(offset: number): string {
  const date = new Date(`${localToday()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function seed(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      {
        op: 'create_period',
        ref: 'autumn',
        data: { name: 'Autumn Term', start_date: day(-10), end_date: day(20) },
      },
      {
        op: 'create_period',
        ref: 'sprint',
        data: { name: 'Thesis Sprint', start_date: day(-5), end_date: day(10) },
      },
      {
        op: 'create_period',
        ref: 'spring',
        data: { name: 'Spring Term', start_date: day(30), end_date: day(60) },
      },
      {
        op: 'create_commitment',
        ref: 'data',
        data: {
          title: 'Data Structures',
          type: 'university_course',
          state: 'active',
          workload: 'heavy',
          course_code: 'CS 2124',
          period_ids: [{ ref: 'autumn' }],
        },
      },
      {
        op: 'create_commitment',
        ref: 'reading',
        data: {
          title: 'Read SICP',
          type: 'reading',
          state: 'active',
          workload: 'light',
        },
      },
    ],
  });
}

let app: BrowserApp;

beforeAll(async () => {
  app = await startBrowserApp(seed);
  await app.page.setViewportSize({ width: 720, height: 900 });
});

afterAll(async () => {
  await app?.stop();
});

async function open(path: string) {
  await app.page.goto(`${app.url}${path}`, { waitUntil: 'load' });
  await app.page.locator('main section').first().waitFor();
}

async function sidewaysScroll() {
  return app.page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
  }));
}

describe('narrow viewport', () => {
  it('stacks Home and Roadmap without sideways page scroll', async () => {
    await open('/');
    await app.page.locator('.home').waitFor();
    await app.page.locator('.period-title .dates').first().waitFor();
    const home = await sidewaysScroll();
    expect(home.page).toBeLessThanOrEqual(home.viewport);

    const homeLayout = await app.page.evaluate(() => {
      const title = document.querySelector('.period-title h1')?.getBoundingClientRect();
      const dates = document.querySelector('.period-title .dates')?.getBoundingClientRect();
      const badges = document.querySelector('.focus-badges');
      return {
        datesBelowTitle: title !== undefined && dates !== undefined && dates.top > title.bottom - 4,
        badgeTracks:
          badges === null
            ? 0
            : getComputedStyle(badges).gridTemplateColumns.split(' ').filter(Boolean).length,
      };
    });
    expect(homeLayout.datesBelowTitle).toBe(true);
    expect(homeLayout.badgeTracks).toBe(2);

    await open('/roadmap');
    await app.page.locator('.board').waitFor();
    const roadmap = await sidewaysScroll();
    expect(roadmap.page).toBeLessThanOrEqual(roadmap.viewport);

    const tracks = await app.page.locator('.board').evaluate((board) => {
      return getComputedStyle(board).gridTemplateColumns.split(' ').filter(Boolean);
    });
    expect(tracks).toHaveLength(1);

    const columns = await app.page.locator('.board .col').evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width };
      }),
    );
    expect(columns.length).toBeGreaterThan(1);
    for (const column of columns) {
      expect(column.x).toBeCloseTo(columns[0].x, 0);
      expect(column.width).toBeGreaterThan(600);
    }
    expect(columns[1].y).toBeGreaterThan(columns[0].y);
  });

  it('opens the commitment drawer as a bottom sheet', async () => {
    await open('/roadmap');
    await app.page.locator('.board').waitFor();
    await app.page.locator('.rcard-open').first().click();

    const dialog = app.page.getByRole('dialog');
    await dialog.waitFor();
    const sheet = await dialog.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return {
        x: rect.x,
        width: rect.width,
        top: rect.top,
        bottom: rect.bottom,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        radiusTop: style.borderTopLeftRadius,
        radiusBottom: style.borderBottomLeftRadius,
      };
    });

    expect(sheet.x).toBe(0);
    expect(sheet.width).toBe(sheet.viewportWidth);
    expect(sheet.bottom).toBe(sheet.viewportHeight);
    expect(sheet.top).toBeGreaterThan(0);
    expect(sheet.radiusTop).toBe('12px');
    expect(sheet.radiusBottom).toBe('0px');
  });
});

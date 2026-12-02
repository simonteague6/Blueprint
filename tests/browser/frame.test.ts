import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

const ROUTES = [
  ['/', 'Home'],
  ['/roadmap', 'Roadmap'],
  ['/resources', 'Resources'],
  ['/knowledge', 'Knowledge'],
  ['/goals', 'Goals'],
] as const;

let app: BrowserApp;

beforeAll(async () => {
  app = await startBrowserApp((operations) => {
    succeed(operations, {
      read_tokens: [],
      changes: [
        {
          op: 'create_goal',
          data: {
            title: 'Seeded goal',
            specific: 'Ship the frame.',
            measurable: 'Five routes answer.',
            achievable: 'Two evenings.',
            relevant: 'Every later screen needs it.',
            target_timeframe: 'By Friday.',
          },
        },
      ],
    });
  });
});

afterAll(async () => {
  await app?.stop();
});

async function open(path: string) {
  await app.page.goto(`${app.url}${path}`, { waitUntil: 'load' });
  await app.page.locator('nav[aria-label="Main"]').waitFor();
  await app.page.locator('main section').first().waitFor();
}

async function titleWhenReady(expected: string) {
  await app.page.waitForFunction((wanted) => document.title === wanted, expected);
  return app.page.title();
}

describe('served app frame', () => {
  it('offers five tabs over five titled routes', async () => {
    for (const [path, label] of ROUTES) {
      await open(path);

      expect(await titleWhenReady(`${label} · Blueprint`)).toBe(`${label} · Blueprint`);
      expect(
        await app.page.getByRole('navigation', { name: 'Main' }).locator('a').allTextContents(),
      ).toEqual(['Home', 'Roadmap', 'Resources', 'Knowledge', 'Goals']);
      expect(await app.page.locator('nav a[aria-current="page"]').textContent()).toBe(label);
      expect(await app.page.locator('main section').first().getAttribute('aria-label')).toBe(label);
      expect(await app.page.locator('nav a[aria-current="page"]').count()).toBe(1);
    }
  });

  it('reaches routes by keyboard with visible focus that stays on the tab', async () => {
    await open('/');
    await app.page.keyboard.press('Tab');

    expect(await activeText()).toBe('Home');
    await app.page.keyboard.press('Tab');
    expect(await activeText()).toBe('Roadmap');

    const focus = await app.page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      const style = getComputedStyle(element);
      return {
        style: style.outlineStyle,
        width: style.outlineWidth,
        color: style.outlineColor,
      };
    });
    expect(focus).toEqual({ style: 'solid', width: '2px', color: 'rgb(124, 196, 255)' });

    await app.page.keyboard.press('Enter');
    await app.page.waitForURL((url) => url.pathname === '/roadmap');
    expect(await titleWhenReady('Roadmap · Blueprint')).toBe('Roadmap · Blueprint');
    expect(await activeText()).toBe('Roadmap');
  });

  it('keeps the main tabs in one place across routes', async () => {
    let first: { x: number; y: number; width: number; height: number } | undefined;

    for (const [path] of ROUTES) {
      await open(path);
      const box = await app.page.getByRole('navigation', { name: 'Main' }).boundingBox();
      if (box === null) throw new Error(`Main navigation has no box on ${path}`);
      if (first === undefined) {
        first = box;
        continue;
      }
      expect(box.x).toBeCloseTo(first.x, 0);
      expect(box.y).toBeCloseTo(first.y, 0);
      expect(box.width).toBeCloseTo(first.width, 0);
      expect(box.height).toBeCloseTo(first.height, 0);
    }
  });

  it('wears one dark blueprint token set and no theme switcher', async () => {
    await open('/');

    const theme = await app.page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      const names = [
        '--ground',
        '--surface',
        '--raised',
        '--border',
        '--border-strong',
        '--rule',
        '--text',
        '--muted',
        '--accent',
        '--radius-card',
        '--radius-control',
        '--gap',
        '--pad',
        '--fs-title',
        '--fs-section',
        '--fs-body',
        '--fs-small',
      ];
      const probe = document.createElement('div');
      document.body.append(probe);
      const colour = (name: string) => {
        probe.style.backgroundColor = `var(${name})`;
        return getComputedStyle(probe).backgroundColor;
      };
      const paints = {
        gridMinor: colour('--grid-minor'),
        gridMajor: colour('--grid-major'),
        hatch: colour('--hatch'),
        elapsedFill: colour('--elapsed-fill'),
      };
      probe.remove();
      return {
        scheme: root.colorScheme,
        tokens: Object.fromEntries(names.map((name) => [name, root.getPropertyValue(name).trim()])),
        paints,
        ground: body.backgroundColor,
        grid: body.backgroundImage,
      };
    });

    expect(theme.scheme).toBe('dark');
    expect(theme.ground).toBe('rgb(11, 37, 69)');
    expect(theme.grid).toContain('linear-gradient');
    expect(theme.paints).toEqual({
      gridMinor: 'rgba(150, 190, 255, 0.07)',
      gridMajor: 'rgba(150, 190, 255, 0.13)',
      hatch: 'rgba(169, 192, 222, 0.16)',
      elapsedFill: 'rgba(124, 196, 255, 0.32)',
    });
    expect(theme.tokens).toMatchObject({
      '--ground': '#0b2545',
      '--surface': '#0f2e55',
      '--raised': '#173b69',
      '--border': '#2b4f7f',
      '--rule': '#1a3a63',
      '--text': '#f3f7fd',
      '--muted': '#a9c0de',
      '--accent': '#7cc4ff',
      '--radius-card': '8px',
      '--radius-control': '6px',
      '--gap': '12px',
      '--pad': '24px',
      '--fs-title': '24px',
      '--fs-section': '16px',
      '--fs-body': '14px',
      '--fs-small': '12px',
    });
    expect(await app.page.getByRole('button', { name: /theme|variant|light|dark/i }).count()).toBe(
      0,
    );
  });

  it('mounts a composed Home and Roadmap', async () => {
    await open('/');
    expect(await app.page.locator('main section[aria-label="Home"]').count()).toBe(1);
    expect(await app.page.locator('.focus-card').count()).toBe(0);
    expect(await app.page.getByText('New here? Ask your agent to help set this up.').count()).toBe(
      0,
    );

    await open('/roadmap');
    expect(await app.page.locator('main section[aria-label="Roadmap"] h1').textContent()).toBe(
      'Roadmap',
    );
    expect(await app.page.locator('main > section').count()).toBe(1);
    expect(await app.page.locator('.commitments-screen, .periods-screen').count()).toBe(0);

    for (const [path, label] of ROUTES) {
      await open(path);
      const text = await app.page.locator('body').innerText();
      expect(text).not.toContain('—');
      expect(text).not.toContain('Data directory');
      expect(text).not.toContain('Version');
      expect(await app.page.locator('.app > header, .app > aside').count()).toBe(0);
      expect(await app.page.locator('nav a[aria-current="page"]').textContent()).toBe(label);
    }
  });

  it('shows data seeded through the operations layer in the served app', async () => {
    await open('/goals');
    await app.page.getByText('Seeded goal').waitFor();
    expect(await app.page.getByText('Seeded goal').isVisible()).toBe(true);
  });
});

async function activeText() {
  return app.page.evaluate(() => document.activeElement?.textContent ?? '');
}

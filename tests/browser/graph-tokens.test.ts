import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Operations } from '../../src/operations/types.js';
import { succeed } from '../helpers.js';
import { startBrowserApp, type BrowserApp } from './harness.js';

function seed(operations: Operations) {
  succeed(operations, {
    read_tokens: [],
    changes: [
      { op: 'create_topic', ref: 'none', data: { name: 'None level', proficiency: 'none' } },
      {
        op: 'create_topic',
        ref: 'beginner',
        data: { name: 'Beginner level', proficiency: 'beginner' },
      },
      {
        op: 'create_topic',
        ref: 'intermediate',
        data: { name: 'Intermediate level', proficiency: 'intermediate' },
      },
      {
        op: 'create_topic',
        ref: 'advanced',
        data: { name: 'Advanced level', proficiency: 'advanced' },
      },
      { op: 'create_topic', ref: 'expert', data: { name: 'Expert level', proficiency: 'expert' } },
    ],
  });
}

const LEVELS = ['none', 'beginner', 'intermediate', 'advanced', 'expert'] as const;

let app: BrowserApp;

beforeAll(async () => {
  app = await startBrowserApp(seed);
});

afterAll(async () => {
  await app?.stop();
});

describe('knowledge graph tokens', () => {
  it('paints each proficiency with app token values', async () => {
    await app.page.goto(`${app.url}/knowledge`, { waitUntil: 'load' });
    await app.page.getByRole('button', { name: 'Graph' }).click();
    await app.page.locator('.graph-node').first().waitFor();

    const actual = await app.page.evaluate((levels) => {
      const out: Record<string, { fill: string; stroke: string }> = {};
      for (const level of levels) {
        const dot = document.querySelector(`.graph-node[data-proficiency="${level}"] .graph-dot`);
        if (dot === null) throw new Error(`No dot for ${level}`);
        const style = getComputedStyle(dot);
        out[level] = { fill: style.fill, stroke: style.stroke };
      }
      return out;
    }, LEVELS);

    const tokens = await app.page.evaluate(() => {
      const names = [
        '--border',
        '--muted',
        '--pill-bg',
        '--accent',
        '--ok-bg',
        '--ok-ink',
        '--warn-bg',
        '--warn-ink',
        '--primary-bg',
      ];
      const probe = document.createElement('div');
      probe.style.position = 'absolute';
      probe.style.visibility = 'hidden';
      document.body.append(probe);
      const out: Record<string, string> = {};
      for (const name of names) {
        probe.style.color = `var(${name})`;
        out[name] = getComputedStyle(probe).color;
      }
      probe.remove();
      return out;
    });

    expect(actual.none).toEqual({ fill: tokens['--border'], stroke: tokens['--muted'] });
    expect(actual.beginner).toEqual({ fill: tokens['--pill-bg'], stroke: tokens['--accent'] });
    expect(actual.intermediate).toEqual({
      fill: tokens['--ok-bg'],
      stroke: tokens['--ok-ink'],
    });
    expect(actual.advanced).toEqual({
      fill: tokens['--warn-bg'],
      stroke: tokens['--warn-ink'],
    });
    expect(actual.expert).toEqual({ fill: tokens['--primary-bg'], stroke: tokens['--accent'] });
  });
});

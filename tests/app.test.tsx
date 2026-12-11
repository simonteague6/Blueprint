// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { App } from '../src/ui/App.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.history.pushState({}, '', '/');
  document.title = '';
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const EMPTY_LIST = { items: [], read_token: 'token', next_cursor: null };

function mockKnowledge() {
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (String(input) === '/api/topics/outline') {
      return jsonResponse({
        item: {
          topics: [
            {
              id: 'topic_1',
              name: 'Python',
              parent: null,
              proficiency: null,
              revision: 1,
              commitments: [],
            },
          ],
        },
        read_token: 'token',
      });
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
  }) as typeof fetch;
}

function mockGoals() {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === '/api/goals') {
      return jsonResponse({
        items: [{ id: 'goal_1', title: 'Ship the backend' }],
        read_token: 'token',
        next_cursor: null,
      });
    }
    if (url === '/api/career-direction') {
      return jsonResponse({
        item: { id: 'career_direction', text: null },
        read_token: 'token',
      });
    }
    if (url === '/api/goals/goal_1') {
      return jsonResponse({
        item: {
          id: 'goal_1',
          title: 'Ship the backend',
          specific: 'Build the persistence layer.',
          measurable: 'Reads and writes work.',
          achievable: 'One month of evenings.',
          relevant: 'It unblocks every screen.',
          target_timeframe: 'By February.',
          commitments: [],
        },
        read_token: 'token',
      });
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
  }) as typeof fetch;
}

function mockHome() {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === '/api/overview') {
      return jsonResponse({
        item: {
          career_direction: null,
          goals: { total: 0, items: [] },
          active_commitments: { total: 1, items: [] },
          commitment_counts: { planned: 0, active: 1, paused: 0, completed: 0, dropped: 0 },
          periods: { total: 0, current: { total: 0, items: [] }, notice_count: 0 },
          knowledge: { total_topics: 0, total_roots: 0, roots: [] },
          resources: { total: 0, evaluated: 0 },
        },
        read_token: 'token',
      });
    }
    if (url === '/api/commitments?state=active') {
      return jsonResponse({
        items: [{ id: 'commitment_1', title: 'Data Structures', type: 'reading', state: 'active' }],
        read_token: 'token',
        next_cursor: null,
      });
    }
    if (url.startsWith('/api/periods')) {
      return jsonResponse({ items: [], read_token: 'token', next_cursor: null });
    }
    if (url === '/api/commitments/commitment_1') {
      return jsonResponse({
        item: {
          id: 'commitment_1',
          title: 'Data Structures',
          type: 'reading',
          state: 'active',
          scope: null,
          resume_note: 'Pick up where I left off',
          workload: 'light',
          started_date: null,
          finished_date: null,
          course_code: null,
          credits: null,
          goals: [],
          periods: [],
          topics: [],
          resources: [],
          notices: [],
        },
        read_token: 'token',
      });
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
  }) as typeof fetch;
}

function mockResources() {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === '/api/resources') {
      return jsonResponse({
        items: [
          {
            id: 'resource_1',
            title: 'Database course',
            url: 'https://example.com/databases',
            saved_date: '2026-03-04',
            evaluated: false,
          },
        ],
        read_token: 'token',
        next_cursor: null,
      });
    }
    if (url === '/api/resources/resource_1') {
      return jsonResponse({
        item: {
          id: 'resource_1',
          title: 'Database course',
          url: 'https://example.com/databases',
          note: null,
          saved_date: '2026-03-04',
          latest_evaluation: null,
          commitments: [],
        },
        read_token: 'token',
      });
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
  }) as typeof fetch;
}

describe('app shell', () => {
  it('renders five tabs over five routes with none of the old top-level views', () => {
    mockHome();
    render(<App />);

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(
      Array.from(nav.querySelectorAll('a')).map((link) => [
        link.textContent,
        link.getAttribute('href'),
      ]),
    ).toEqual([
      ['Home', '/'],
      ['Roadmap', '/roadmap'],
      ['Resources', '/resources'],
      ['Knowledge', '/knowledge'],
      ['Goals', '/goals'],
    ]);
    expect(screen.queryByRole('link', { name: 'Commitments' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Periods' })).toBeNull();
  });

  it('marks only the open route current', async () => {
    mockResources();
    window.history.pushState({}, '', '/resources');

    render(<App />);

    await screen.findByRole('heading', { name: /^Resources/ });
    expect(screen.getByRole('link', { name: 'Resources' }).getAttribute('aria-current')).toBe(
      'page',
    );
    for (const name of ['Home', 'Roadmap', 'Knowledge', 'Goals']) {
      expect(screen.getByRole('link', { name }).getAttribute('aria-current')).toBeNull();
    }
  });

  it('names the app and view in the browser title on every route', async () => {
    mockHome();
    window.history.pushState({}, '', '/');
    render(<App />);
    expect(document.title).toBe('Home · Blueprint');
    cleanup();

    window.history.pushState({}, '', '/roadmap');
    globalThis.fetch = (async () => jsonResponse(EMPTY_LIST)) as typeof fetch;
    render(<App />);
    expect(document.title).toBe('Roadmap · Blueprint');
    cleanup();

    window.history.pushState({}, '', '/resources');
    mockResources();
    render(<App />);
    await screen.findByRole('heading', { name: /^Resources/ });
    expect(document.title).toBe('Resources · Blueprint');
    cleanup();

    window.history.pushState({}, '', '/knowledge');
    mockKnowledge();
    render(<App />);
    await screen.findByRole('heading', { name: /^Knowledge/ });
    expect(document.title).toBe('Knowledge · Blueprint');
    cleanup();

    window.history.pushState({}, '', '/goals');
    mockGoals();
    render(<App />);
    await screen.findByRole('heading', { name: /^Goals/ });
    expect(document.title).toBe('Goals · Blueprint');
  });

  it('mounts Current Focus at the root', async () => {
    mockHome();
    window.history.pushState({}, '', '/');

    render(<App />);

    expect(await screen.findByText('Data Structures')).toBeTruthy();
    expect(screen.getByText('Pick up where I left off')).toBeTruthy();
    expect(screen.queryByText('New here? Ask your agent to help set this up.')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
    expect(screen.queryByText(/Data directory/)).toBeNull();
    expect(screen.queryByText(/Version/)).toBeNull();
  });

  it('renders the Roadmap period window on its route', async () => {
    window.history.pushState({}, '', '/roadmap');
    globalThis.fetch = (async () => jsonResponse(EMPTY_LIST)) as typeof fetch;

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Roadmap' })).toBeTruthy();
    expect(await screen.findByText('No periods in this window')).toBeTruthy();
    expect(screen.queryByText(/No period decided/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Roadmap' }).getAttribute('aria-current')).toBe('page');
  });

  it('opens the knowledge screen on the knowledge route', async () => {
    mockKnowledge();
    window.history.pushState({}, '', '/knowledge');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Knowledge 1' })).toBeTruthy();
    expect(await screen.findByText('Python', { selector: '.tname' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Knowledge' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('opens the goals screen on the goals route', async () => {
    mockGoals();
    window.history.pushState({}, '', '/goals');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Goals 1' })).toBeTruthy();
    expect(await screen.findByText('Ship the backend')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Goals' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('link', { name: 'Knowledge' }).getAttribute('aria-current')).toBeNull();
  });

  it('opens the resources screen on the resources route', async () => {
    mockResources();
    window.history.pushState({}, '', '/resources');

    render(<App />);

    expect(await screen.findByRole('heading', { name: /^Resources/ })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Database course/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Resources' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('navigates between routes from the tab row without leaving the app', () => {
    mockHome();
    render(<App />);

    globalThis.fetch = (async () => jsonResponse(EMPTY_LIST)) as typeof fetch;
    fireEvent.click(screen.getByRole('link', { name: 'Roadmap' }));

    expect(window.location.pathname).toBe('/roadmap');
    expect(screen.getByRole('heading', { name: 'Roadmap' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Roadmap' }).getAttribute('aria-current')).toBe('page');
    expect(document.title).toBe('Roadmap · Blueprint');
  });

  it('keeps lists empty when routes are visited with no data', async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      if (String(input) === '/api/career-direction') {
        return jsonResponse({ item: { id: 'career_direction', text: null }, read_token: 'token' });
      }
      return jsonResponse(EMPTY_LIST);
    }) as typeof fetch;
    window.history.pushState({}, '', '/goals');

    render(<App />);

    expect(await screen.findByText('No goals yet')).toBeTruthy();
  });
});

// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { App } from '../src/ui/App.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.history.pushState({}, '', '/');
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('app shell', () => {
  it('opens the knowledge screen on the knowledge route', async () => {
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
    window.history.pushState({}, '', '/knowledge');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Knowledge' })).toBeTruthy();
    expect(await screen.findByText('Python')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Knowledge' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('opens the goals screen on the goals route', async () => {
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
    window.history.pushState({}, '', '/goals');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Goals' })).toBeTruthy();
    expect(await screen.findByText('Ship the backend')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Goals' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('link', { name: 'Knowledge' }).getAttribute('aria-current')).toBeNull();
  });

  it('opens the commitments screen on the commitments route', async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      if (
        String(input) === '/api/periods' ||
        String(input) === '/api/goals' ||
        String(input) === '/api/resources'
      ) {
        return jsonResponse({ items: [], read_token: 'token', next_cursor: null });
      }
      if (String(input) === '/api/commitments') {
        return jsonResponse({
          items: [
            {
              id: 'commitment_1',
              title: 'Data Structures',
              type: 'university_course',
              state: 'planned',
            },
          ],
          read_token: 'token',
          next_cursor: null,
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
    }) as typeof fetch;
    window.history.pushState({}, '', '/commitments');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Commitments' })).toBeTruthy();
    expect(await screen.findByText('Data Structures')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Commitments' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('opens the periods screen on the periods route', async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url === '/api/periods') {
        return jsonResponse({
          items: [
            {
              id: 'period_1',
              name: 'Fall 2026',
              start_date: '2026-08-24',
              end_date: '2026-12-11',
              university: true,
            },
          ],
          read_token: 'token',
          next_cursor: null,
        });
      }
      if (url === '/api/periods/period_1') {
        return jsonResponse({
          item: {
            id: 'period_1',
            name: 'Fall 2026',
            start_date: '2026-08-24',
            end_date: '2026-12-11',
            university: true,
            commitments: [],
          },
          read_token: 'token',
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
    }) as typeof fetch;
    window.history.pushState({}, '', '/periods');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Periods' })).toBeTruthy();
    expect(await screen.findByText('Fall 2026')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Periods' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Goals' }).getAttribute('aria-current')).toBeNull();
  });

  it('opens the resources screen on the resources route', async () => {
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
    window.history.pushState({}, '', '/resources');

    render(<App />);

    expect(await screen.findByRole('heading', { name: /^Resources/ })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Database course/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Resources' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('starts a new commitment from a goal with that goal preselected', async () => {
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
      if (url === '/api/commitments' || url === '/api/periods') {
        return jsonResponse({ items: [], read_token: 'token', next_cursor: null });
      }
      if (url === '/api/resources') {
        return jsonResponse({
          items: [
            {
              id: 'resource_1',
              title: 'Course materials',
              url: null,
              saved_date: '2026-09-01',
              evaluated: false,
            },
          ],
          read_token: 'token',
          next_cursor: null,
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
    }) as typeof fetch;
    window.history.pushState({}, '', '/goals');

    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'New commitment for this goal' }));

    const form = await screen.findByRole('form', { name: 'New commitment' });
    const goal = screen.getByRole('checkbox', { name: 'Ship the backend' });
    expect((goal as HTMLInputElement).checked).toBe(true);
    expect(window.location.pathname).toBe('/commitments');
    expect(form).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form', { name: 'New commitment' })).toBeNull();

    window.history.pushState({}, '', '/goals');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await screen.findByRole('heading', { name: 'Goals' });

    window.history.pushState({}, '', '/commitments');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(await screen.findByRole('heading', { name: 'Commitments' })).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'New commitment' })).toBeNull();
  });

  it('keeps the status page on the root route', async () => {
    globalThis.fetch = (async () =>
      jsonResponse({
        version: '1.2.3',
        dataDir: '/tmp/blueprint',
        dbPath: '/tmp/blueprint/blueprint.db',
        host: '127.0.0.1',
        instance: 'instance',
        pid: 1,
        startedAt: new Date().toISOString(),
      })) as typeof fetch;

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy();
    expect(await screen.findByText('Data directory: /tmp/blueprint')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
  });
});

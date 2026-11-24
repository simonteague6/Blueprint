// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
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

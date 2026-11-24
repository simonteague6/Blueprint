// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { KnowledgeScreen } from '../src/ui/knowledge/KnowledgeScreen.js';
import {
  createFakeKnowledgeClient,
  type FakeKnowledgeClient,
  type FakeTopic,
} from './fixtures/knowledge-client.js';

afterEach(cleanup);

const python = (proficiency: FakeTopic['proficiency']): FakeTopic[] => [
  { id: 'topic_1', name: 'Python', parentId: null, proficiency },
];

async function openEditor(client: FakeKnowledgeClient) {
  const view = render(<KnowledgeScreen client={client} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
  const dialog = await screen.findByRole('complementary');
  return { ...view, dialog };
}

function writesOf(client: FakeKnowledgeClient) {
  return client.calls
    .filter((call) => call.method === 'applyChanges')
    .map((call) => call.request as { changes: Array<Record<string, unknown>> });
}

describe('knowledge proficiency', () => {
  it('offers every level and a clear control, with the current pill beside them', async () => {
    const client = createFakeKnowledgeClient(python('advanced'));
    const { dialog } = await openEditor(client);

    for (const name of ['None', 'Beginner', 'Intermediate', 'Advanced', 'Expert']) {
      expect(within(dialog).getByRole('radio', { name })).toBeTruthy();
    }
    expect(within(dialog).queryByRole('radio', { name: 'Unreported' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Clear rating (Unreported)' })).toBeTruthy();

    expect(dialog.querySelector('[data-proficiency="advanced"]')?.textContent).toContain(
      'Advanced',
    );
    expect(dialog.querySelectorAll('[data-proficiency="advanced"] .pill-meter .on')).toHaveLength(
      3,
    );
    expect(writesOf(client)).toHaveLength(0);
  });

  it('saves a chosen level, shows it in the editor pill, and keeps it after reopening', async () => {
    const client = createFakeKnowledgeClient(python(null));
    const { dialog } = await openEditor(client);
    expect(dialog.querySelector('[data-proficiency="unreported"]')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Intermediate' }));

    await waitFor(() => expect(client.topics[0]?.proficiency).toBe('intermediate'));
    expect(writesOf(client)).toEqual([
      {
        read_tokens: [expect.any(String)],
        changes: [{ op: 'update_topic', id: 'topic_1', data: { proficiency: 'intermediate' } }],
      },
    ]);
    await waitFor(() => {
      expect(
        (within(dialog).getByRole('radio', { name: 'Intermediate' }) as HTMLInputElement).checked,
      ).toBe(true);
      expect(dialog.querySelector('[data-proficiency="intermediate"]')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Python' }));

    const reopened = await screen.findByRole('complementary');
    await waitFor(() => {
      expect(
        (within(reopened).getByRole('radio', { name: 'Intermediate' }) as HTMLInputElement).checked,
      ).toBe(true);
      expect(reopened.querySelector('[data-proficiency="intermediate"]')).toBeTruthy();
    });
  });

  it('persists None as an explicit report and clearing as Unreported, with distinct pills', async () => {
    const client = createFakeKnowledgeClient(python(null));
    const { container, dialog } = await openEditor(client);

    fireEvent.click(within(dialog).getByRole('radio', { name: 'None' }));
    await waitFor(() => expect(client.topics[0]?.proficiency).toBe('none'));
    await waitFor(() => {
      expect(dialog.querySelector('[data-proficiency="none"]')?.textContent).toBe('None');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(container.querySelector('[data-proficiency="none"]')?.textContent).toBe('None');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Python' }));
    const reopened = await screen.findByRole('complementary');
    await waitFor(() => {
      expect(reopened.querySelector('[data-proficiency="none"]')?.textContent).toBe('None');
    });

    fireEvent.click(within(reopened).getByRole('button', { name: 'Clear rating (Unreported)' }));
    await waitFor(() => expect(client.topics[0]?.proficiency).toBeNull());
    expect(writesOf(client).map((request) => request.changes[0]?.data)).toEqual([
      { proficiency: 'none' },
      { proficiency: null },
    ]);
    await waitFor(() => {
      expect(reopened.querySelector('[data-proficiency="unreported"]')?.textContent).toBe(
        'Unreported',
      );
      expect(
        (within(reopened).getByRole('radio', { name: 'None' }) as HTMLInputElement).checked,
      ).toBe(false);
    });
  });

  it('leaves the rating unchanged through a rename and an added subtopic', async () => {
    const client = createFakeKnowledgeClient(python('advanced'));
    const { dialog } = await openEditor(client);

    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Python 3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));

    await waitFor(() => expect(client.topics[0]?.name).toBe('Python 3'));
    expect(client.topics[0]?.proficiency).toBe('advanced');

    fireEvent.change(within(dialog).getByLabelText('New subtopic'), {
      target: { value: 'Decorators' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add subtopic' }));

    await waitFor(() => expect(client.topics).toHaveLength(2));
    expect(client.topics[0]?.proficiency).toBe('advanced');
    expect(writesOf(client).map((request) => request.changes[0])).toEqual([
      { op: 'update_topic', id: 'topic_1', data: { name: 'Python 3' } },
      { op: 'create_topic', data: { name: 'Decorators', parent_id: 'topic_1' } },
    ]);
  });

  it('surfaces a refused rating write and keeps the saved rating', async () => {
    const client = createFakeKnowledgeClient(python('beginner'));
    const { dialog } = await openEditor(client);

    client.refuseNext({
      change_index: 0,
      code: 'STALE_READ',
      message: 'This topic changed. Read it again before saving.',
    });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Expert' }));

    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      'This topic changed. Read it again before saving.',
    );
    expect(client.topics[0]?.proficiency).toBe('beginner');
    expect(
      (within(dialog).getByRole('radio', { name: 'Beginner' }) as HTMLInputElement).checked,
    ).toBe(true);
    expect(dialog.querySelector('[data-proficiency="beginner"]')).toBeTruthy();
  });
});

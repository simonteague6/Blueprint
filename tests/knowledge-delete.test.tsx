// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { KnowledgeScreen } from '../src/ui/knowledge/KnowledgeScreen.js';
import type { FakeKnowledgeClient, FakeTopic } from './fixtures/knowledge-client.js';
import { createFakeKnowledgeClient } from './fixtures/knowledge-client.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const goBranch: FakeTopic[] = [
  { id: 'topic_1', name: 'Go', parentId: null, proficiency: 'intermediate' },
  { id: 'topic_2', name: 'Syntax', parentId: 'topic_1', proficiency: 'advanced' },
  { id: 'topic_3', name: 'Generics', parentId: 'topic_1', proficiency: null },
  { id: 'topic_4', name: 'Tooling', parentId: 'topic_1', proficiency: null },
  { id: 'topic_5', name: 'Rust', parentId: null, proficiency: null },
];

async function openEditor(name = 'Go'): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name }));
  return await screen.findByRole('complementary');
}

function writesOf(client: FakeKnowledgeClient) {
  return client.calls.filter((call) => call.method === 'applyChanges');
}

describe('deleting a topic branch', () => {
  it('asks for confirmation with the branch counts and writes nothing when cancelled', async () => {
    const client = createFakeKnowledgeClient(goBranch);
    const confirm = vi.fn((_message?: string) => false);
    vi.stubGlobal('confirm', confirm);
    render(<KnowledgeScreen client={client} />);

    await openEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete topic and subtopics' }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm).toHaveBeenCalledWith('Delete Go and 3 subtopics (2 rated)?');
    expect(writesOf(client)).toHaveLength(0);
    expect(client.topics).toHaveLength(goBranch.length);
  });

  it('uses singular wording and still states a zero rated count', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Go', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Syntax', parentId: 'topic_1', proficiency: null },
    ]);
    const confirm = vi.fn((_message?: string) => false);
    vi.stubGlobal('confirm', confirm);
    render(<KnowledgeScreen client={client} />);

    await openEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete topic and subtopics' }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm).toHaveBeenCalledWith('Delete Go and 1 subtopic (0 rated)?');
  });

  it('states that linked commitments stay while their topic links are removed', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Go', parentId: null, proficiency: 'beginner' },
      {
        id: 'topic_2',
        name: 'Syntax',
        parentId: 'topic_1',
        proficiency: null,
        commitments: [
          { id: 'commitment_1', title: 'Learn Go' },
          { id: 'commitment_2', title: 'Write a CLI' },
        ],
      },
    ]);
    const confirm = vi.fn((_message?: string) => false);
    vi.stubGlobal('confirm', confirm);
    render(<KnowledgeScreen client={client} />);

    await openEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete topic and subtopics' }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm).toHaveBeenCalledWith(
      'Delete Go and 1 subtopic (1 rated)?\n\n2 commitments link to this branch. Their topic links are removed, and the commitments stay.',
    );
    expect(
      client.calls.some((call) => call.method === 'getTopic' && call.request === 'topic_2'),
    ).toBe(true);
  });

  it('removes the whole branch and closes the editor when confirmed', async () => {
    const client = createFakeKnowledgeClient(goBranch);
    const confirm = vi.fn((_message?: string) => true);
    vi.stubGlobal('confirm', confirm);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Go' }));
    expect(await screen.findByText('Syntax')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await screen.findByRole('complementary');

    fireEvent.click(await screen.findByRole('button', { name: 'Delete topic and subtopics' }));

    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Go', { selector: '.tname' })).toBeNull());
    expect(screen.queryByText('Syntax')).toBeNull();
    expect(screen.getByText('Rust', { selector: '.tname' })).toBeTruthy();
    expect(client.topics).toEqual([
      { id: 'topic_5', name: 'Rust', parentId: null, proficiency: null },
    ]);

    expect(client.calls).toContainEqual({
      method: 'listTopics',
      request: { subtree_id: 'topic_1', limit: 100 },
    });
    for (const id of ['topic_1', 'topic_2', 'topic_3', 'topic_4']) {
      expect(client.calls.some((call) => call.method === 'getTopic' && call.request === id)).toBe(
        true,
      );
    }

    const writes = writesOf(client);
    expect(writes).toHaveLength(1);
    const request = writes[0]?.request as {
      read_tokens: string[];
      changes: Array<{ op: string; id: string }>;
    };
    expect(request.changes).toEqual([{ op: 'delete_topic', id: 'topic_1' }]);
    expect(request.read_tokens.length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('surfaces a refusal with a reread action instead of forcing the delete through', async () => {
    const client = createFakeKnowledgeClient(goBranch);
    const confirm = vi.fn((_message?: string) => true);
    vi.stubGlobal('confirm', confirm);
    render(<KnowledgeScreen client={client} />);

    await openEditor();
    client.refuseNext({
      change_index: 0,
      code: 'READ_REQUIRED',
      message: 'Read every topic in this branch before deleting it.',
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete topic and subtopics' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Read every topic in this branch before deleting it.');
    expect(writesOf(client)).toHaveLength(1);
    expect(client.topics).toHaveLength(goBranch.length);
    expect(screen.getByRole('heading', { name: 'Go' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));

    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Go', { selector: '.tname' })).toBeNull());
    expect(client.topics).toEqual([
      { id: 'topic_5', name: 'Rust', parentId: null, proficiency: null },
    ]);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(writesOf(client)).toHaveLength(2);
  });
});

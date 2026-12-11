// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderKnowledgeScreen } from './fixtures/knowledge-screen.js';
import type { FakeTopic } from './fixtures/knowledge-client.js';
import { createFakeKnowledgeClient } from './fixtures/knowledge-client.js';
import { DeleteControl } from '../src/ui/knowledge/DeleteControl.js';
import type { KnowledgeClient } from '../src/ui/knowledge/client.js';
import { createTopicStore } from '../src/ui/knowledge/topics.js';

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

describe('deleting a topic branch', () => {
  it('asks for confirmation with the branch counts and writes nothing when cancelled', async () => {
    const client = createFakeKnowledgeClient(goBranch);
    const confirm = vi.fn((_message?: string) => false);
    vi.stubGlobal('confirm', confirm);
    renderKnowledgeScreen(client);

    await openEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete topic and subtopics' }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm).toHaveBeenCalledWith('Delete Go and 3 subtopics (2 rated)?');
    expect(client.topics).toHaveLength(goBranch.length);
  });

  it('uses singular wording and still states a zero rated count', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Go', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Syntax', parentId: 'topic_1', proficiency: null },
    ]);
    const confirm = vi.fn((_message?: string) => false);
    vi.stubGlobal('confirm', confirm);
    renderKnowledgeScreen(client);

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
    renderKnowledgeScreen(client);

    await openEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete topic and subtopics' }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm).toHaveBeenCalledWith(
      'Delete Go and 1 subtopic (1 rated)?\n\n2 commitments link to this branch. Their topic links are removed, and the commitments stay.',
    );
  });

  it('removes the whole branch and closes the editor when confirmed', async () => {
    const client = createFakeKnowledgeClient(goBranch);
    const confirm = vi.fn((_message?: string) => true);
    vi.stubGlobal('confirm', confirm);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Go' }));
    expect(await screen.findByText('Syntax', { selector: '.tname' })).toBeTruthy();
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
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('surfaces a refusal with a reread action instead of forcing the delete through', async () => {
    const client = createFakeKnowledgeClient(goBranch);
    const confirm = vi.fn((_message?: string) => true);
    vi.stubGlobal('confirm', confirm);
    renderKnowledgeScreen(client);

    await openEditor();
    client.refuseNext({
      change_index: 0,
      code: 'READ_REQUIRED',
      message: 'Read every topic in this branch before deleting it.',
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete topic and subtopics' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Read every topic in this branch before deleting it.');
    expect(client.topics).toHaveLength(goBranch.length);
    expect(screen.getByRole('heading', { name: 'Go' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));

    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Go', { selector: '.tname' })).toBeNull());
    expect(client.topics).toEqual([
      { id: 'topic_5', name: 'Rust', parentId: null, proficiency: null },
    ]);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('refuses with a reread action when the branch is missing from the loaded tree', async () => {
    const fake = createFakeKnowledgeClient(goBranch);
    let outlines = 0;
    const client: KnowledgeClient = {
      ...fake,
      getTopicOutline: async () => {
        outlines += 1;
        return outlines === 1
          ? { item: { topics: [] }, read_token: 'fake-token' }
          : fake.getTopicOutline();
      },
    };
    const confirm = vi.fn((_message?: string) => true);
    vi.stubGlobal('confirm', confirm);

    const store = createTopicStore(client);
    await store.load();
    await store.openTopic('topic_1');
    render(<DeleteControl store={store} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete topic and subtopics' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not read this branch. Read the topic tree again.',
    );
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm).toHaveBeenCalledWith('Delete Go and 3 subtopics (2 rated)?');
    await waitFor(() => expect(store.getState().open).toBeUndefined());
    expect(fake.topics).toEqual([
      { id: 'topic_5', name: 'Rust', parentId: null, proficiency: null },
    ]);
  });
});

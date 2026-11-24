// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { KnowledgeScreen } from '../src/ui/knowledge/KnowledgeScreen.js';
import type { FakeTopic } from './fixtures/knowledge-client.js';
import { createFakeKnowledgeClient } from './fixtures/knowledge-client.js';

afterEach(cleanup);

function rowOf(name: string): HTMLElement {
  return screen.getByText(name, { selector: '.tname' }).closest('.trow') as HTMLElement;
}

/** The name on the row whose child list holds this topic, if any. */
function parentNameOf(name: string): string | undefined {
  const list = rowOf(name).closest('li')?.parentElement;
  const parentRow = list?.closest('li')?.querySelector(':scope > .trow .tname');
  return parentRow?.textContent ?? undefined;
}

function writes(client: ReturnType<typeof createFakeKnowledgeClient>) {
  return client.calls.filter((call) => call.method === 'applyChanges');
}

function topicsOf(client: ReturnType<typeof createFakeKnowledgeClient>): FakeTopic[] {
  return client.topics;
}

describe('moving topics in the knowledge screen', () => {
  it('re-parents a dragged topic under the topic it is dropped on', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'asyncio', parentId: null, proficiency: null },
      { id: 'topic_3', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    expect(await screen.findByText('Decorators')).toBeTruthy();

    fireEvent.dragStart(rowOf('Decorators'));
    fireEvent.dragOver(rowOf('asyncio'));
    fireEvent.drop(rowOf('asyncio'));

    expect(await screen.findByText('Decorators')).toBeTruthy();
    expect(topicsOf(client)).toContainEqual({
      id: 'topic_3',
      name: 'Decorators',
      parentId: 'topic_2',
      proficiency: 'intermediate',
    });

    const write = writes(client);
    expect(write).toHaveLength(1);
    expect(write[0]?.request).toEqual({
      read_tokens: [expect.any(String), expect.any(String)],
      changes: [{ op: 'update_topic', id: 'topic_3', data: { parent_id: 'topic_2' } }],
    });

    expect(parentNameOf('Decorators')).toBe('asyncio');
    expect(parentNameOf('Python')).toBeUndefined();
  });

  it('re-parents a topic from the Move control in the editor', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Java', parentId: null, proficiency: 'beginner' },
      { id: 'topic_3', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Decorators' }));

    fireEvent.change(await screen.findByLabelText('New parent'), { target: { value: 'topic_2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move topic' }));

    expect(await screen.findByText('Under Java')).toBeTruthy();
    expect(topicsOf(client)).toContainEqual({
      id: 'topic_3',
      name: 'Decorators',
      parentId: 'topic_2',
      proficiency: 'intermediate',
    });

    const write = writes(client);
    expect(write).toHaveLength(1);
    expect(write[0]?.request).toEqual({
      read_tokens: [expect.any(String), expect.any(String)],
      changes: [{ op: 'update_topic', id: 'topic_3', data: { parent_id: 'topic_2' } }],
    });

    expect(parentNameOf('Decorators')).toBe('Java');
    expect(parentNameOf('Python')).toBeUndefined();
  });

  it('promotes a topic to top level from the Move control', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Decorators' }));

    fireEvent.change(await screen.findByLabelText('New parent'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move topic' }));

    expect(await screen.findByText('Top level', { selector: 'p' })).toBeTruthy();
    expect(topicsOf(client)).toContainEqual({
      id: 'topic_2',
      name: 'Decorators',
      parentId: null,
      proficiency: 'intermediate',
    });

    const write = writes(client);
    expect(write).toHaveLength(1);
    expect(write[0]?.request).toEqual({
      read_tokens: [expect.any(String)],
      changes: [{ op: 'update_topic', id: 'topic_2', data: { parent_id: null } }],
    });

    expect(parentNameOf('Decorators')).toBeUndefined();
    expect(parentNameOf('Python')).toBeUndefined();

    cleanup();
    render(<KnowledgeScreen client={client} />);
    expect(await screen.findByText('Decorators', { selector: '.tname' })).toBeTruthy();
    expect(parentNameOf('Decorators')).toBeUndefined();
  });

  it('shows the refusal from the Move control and leaves everything as it was', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
      { id: 'topic_3', name: 'lru_cache', parentId: 'topic_2', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Expand Decorators' }));
    expect(await screen.findByText('lru_cache', { selector: '.tname' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));

    fireEvent.change(await screen.findByLabelText('New parent'), { target: { value: 'topic_3' } });
    const cycleMessage = 'A topic cannot be moved under itself or one of its descendants.';
    client.refuseNext({ change_index: 0, code: 'CONFLICT', message: cycleMessage });
    fireEvent.click(screen.getByRole('button', { name: 'Move topic' }));

    expect((await screen.findByRole('alert')).textContent).toContain(cycleMessage);
    expect(topicsOf(client)).toEqual([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
      { id: 'topic_3', name: 'lru_cache', parentId: 'topic_2', proficiency: null },
    ]);
    expect(writes(client)).toHaveLength(1);
    expect(parentNameOf('Python')).toBeUndefined();
    expect(parentNameOf('Decorators')).toBe('Python');
    expect(parentNameOf('lru_cache')).toBe('Decorators');
    expect(screen.getByRole('heading', { name: 'Edit Python' })).toBeTruthy();
    expect(screen.getByText('Top level', { selector: 'p' })).toBeTruthy();
  });

  it('shows the refusal from a drag and leaves everything as it was', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
      { id: 'topic_3', name: 'lru_cache', parentId: 'topic_2', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Expand Decorators' }));

    expect(await screen.findByText('lru_cache', { selector: '.tname' })).toBeTruthy();
    const cycleMessage = 'A topic cannot be moved under itself or one of its descendants.';
    client.refuseNext({ change_index: 0, code: 'CONFLICT', message: cycleMessage });
    fireEvent.dragStart(rowOf('Python'));
    fireEvent.dragOver(rowOf('lru_cache'));
    fireEvent.drop(rowOf('lru_cache'));

    expect((await screen.findByRole('alert')).textContent).toContain(cycleMessage);
    expect(topicsOf(client)).toEqual([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
      { id: 'topic_3', name: 'lru_cache', parentId: 'topic_2', proficiency: null },
    ]);
    expect(writes(client)).toHaveLength(1);
    expect(parentNameOf('Python')).toBeUndefined();
    expect(parentNameOf('Decorators')).toBe('Python');
    expect(parentNameOf('lru_cache')).toBe('Decorators');
  });
});

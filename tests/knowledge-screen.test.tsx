// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { KnowledgeScreen } from '../src/ui/knowledge/KnowledgeScreen.js';
import { createFakeKnowledgeClient } from './fixtures/knowledge-client.js';

afterEach(cleanup);

function proficiencyPill(container: HTMLElement, value: string) {
  return container.querySelector(`[data-proficiency="${value}"]`);
}

describe('knowledge screen', () => {
  it('opens as a collapsed outline of top-level topics with a pill beside each name', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'none' },
      { id: 'topic_3', name: 'Rust', parentId: null, proficiency: null },
    ]);
    const { container } = render(<KnowledgeScreen client={client} />);

    expect(await screen.findByText('Python')).toBeTruthy();
    expect(screen.queryByText('Decorators')).toBeNull();
    expect(screen.getByText('Rust')).toBeTruthy();

    expect(proficiencyPill(container, 'advanced')?.textContent).toContain('Advanced');
    expect(proficiencyPill(container, 'unreported')?.textContent).toBe('Unreported');
  });

  it('reveals subtopics when a topic is expanded, at any depth', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
      { id: 'topic_3', name: 'lru_cache', parentId: 'topic_2', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    expect(await screen.findByText('Decorators')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Expand Decorators' }));
    expect(await screen.findByText('lru_cache')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Python' }));
    expect(screen.queryByText('Decorators')).toBeNull();
  });

  it('shows no expand control on a topic without children', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    expect(await screen.findByText('Decorators')).toBeTruthy();

    expect(screen.queryByRole('button', { name: 'Expand Decorators' })).toBeNull();
  });

  it('shows Unreported as visibly distinct from an explicit None', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Rust', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'C', parentId: null, proficiency: 'none' },
      { id: 'topic_3', name: 'Go', parentId: null, proficiency: 'beginner' },
    ]);
    const { container } = render(<KnowledgeScreen client={client} />);

    await screen.findByText('Rust');

    const unreported = proficiencyPill(container, 'unreported');
    const none = proficiencyPill(container, 'none');
    const beginner = proficiencyPill(container, 'beginner');

    expect(unreported?.textContent).toBe('Unreported');
    expect(none?.textContent).toBe('None');
    expect(none?.querySelectorAll('.pill-meter i')).toHaveLength(4);
    expect(none?.querySelectorAll('.pill-meter .on')).toHaveLength(0);
    expect(unreported).not.toBe(none);
    expect(beginner?.textContent).toContain('Beginner');
    expect(beginner?.querySelectorAll('.pill-meter .on')).toHaveLength(1);
  });

  it('adds a top-level topic and keeps it after the tab is reopened', async () => {
    const client = createFakeKnowledgeClient([]);
    const first = render(<KnowledgeScreen client={client} />);

    await screen.findByText('No topics yet.');
    fireEvent.change(screen.getByLabelText('New topic'), { target: { value: 'Rust' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add topic' }));

    expect(await screen.findByText('Rust')).toBeTruthy();
    expect(client.topics).toEqual([
      { id: 'topic_1', name: 'Rust', parentId: null, proficiency: null },
    ]);

    first.unmount();
    render(<KnowledgeScreen client={client} />);
    expect(await screen.findByText('Rust')).toBeTruthy();
  });

  it('adds a top-level topic without carrying read tokens from outline loads', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    expect(await screen.findByText('Decorators')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('New topic'), { target: { value: 'Rust' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add topic' }));

    expect(await screen.findByText('Rust')).toBeTruthy();
    const write = client.calls.find((call) => call.method === 'applyChanges');
    expect(write?.request).toEqual({
      read_tokens: [],
      changes: [{ op: 'create_topic', data: { name: 'Rust' } }],
    });
  });

  it('opens the topic editor from a topic name and closes it unchanged', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Edit Python' })).toBeTruthy();
    expect(screen.getByLabelText('Name')).toBeTruthy();
    expect(screen.getByLabelText('New subtopic')).toBeTruthy();
    expect(
      client.calls.some((call) => call.method === 'getTopic' && call.request === 'topic_1'),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(client.calls.every((call) => call.method !== 'applyChanges')).toBe(true);
  });

  it('renames a topic in place and the outline shows only the new name', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    const input = await screen.findByLabelText('Name');
    fireEvent.change(input, { target: { value: 'Python 3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    expect(await screen.findByText('Python 3')).toBeTruthy();
    expect(screen.queryByText('Python')).toBeNull();
    expect(client.topics).toEqual([
      { id: 'topic_1', name: 'Python 3', parentId: null, proficiency: 'advanced' },
    ]);
    const write = client.calls.find((call) => call.method === 'applyChanges');
    expect(write?.request).toEqual({
      read_tokens: [expect.any(String)],
      changes: [{ op: 'update_topic', id: 'topic_1', data: { name: 'Python 3' } }],
    });
  });

  it('surfaces a duplicate refusal and points to the existing topic', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Java', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Interfaces', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'Generics', parentId: 'topic_1', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Interfaces' }));
    const input = await screen.findByLabelText('Name');

    client.refuseNext({
      change_index: 0,
      code: 'CONFLICT',
      message: 'A topic named "Generics" already exists at this level.',
    });
    fireEvent.change(input, { target: { value: 'Generics' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('A topic named "Generics" already exists at this level.');

    fireEvent.click(await screen.findByRole('button', { name: 'Open Generics' }));

    expect(await screen.findByRole('heading', { name: 'Edit Generics' })).toBeTruthy();
    expect(
      client.calls.some((call) => call.method === 'getTopic' && call.request === 'topic_3'),
    ).toBe(true);
    expect(client.topics.find((topic) => topic.id === 'topic_2')?.name).toBe('Interfaces');
  });

  it('allows the same name elsewhere and links to the other occurrence', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Java', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Interfaces', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'Python', parentId: null, proficiency: null },
      { id: 'topic_4', name: 'Interfaces', parentId: 'topic_3', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Interfaces' }));

    expect(await screen.findByText('Under Java')).toBeTruthy();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Interfaces also exists under Python' }),
    );

    expect(await screen.findByText('Under Python')).toBeTruthy();
    expect(
      client.calls.some((call) => call.method === 'getTopic' && call.request === 'topic_4'),
    ).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('classifies same-name hints against the topic just opened, not the previous one', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Java', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Interfaces', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'Python', parentId: null, proficiency: null },
      { id: 'topic_4', name: 'Interfaces', parentId: 'topic_3', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Interfaces' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Interfaces also exists under Python' }),
    );

    expect(await screen.findByText('Under Python')).toBeTruthy();
    expect(
      await screen.findByRole('button', { name: 'Interfaces also exists under Java' }),
    ).toBeTruthy();
  });

  it('adds a subtopic under the edited topic and expands it in the outline', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    fireEvent.change(await screen.findByLabelText('New subtopic'), {
      target: { value: 'Decorators' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add subtopic' }));

    expect(await screen.findByText('Decorators')).toBeTruthy();
    expect(client.topics).toContainEqual({
      id: 'topic_2',
      name: 'Decorators',
      parentId: 'topic_1',
      proficiency: null,
    });
    const write = client.calls.find((call) => call.method === 'applyChanges');
    expect(write?.request).toEqual({
      read_tokens: [expect.any(String)],
      changes: [{ op: 'create_topic', data: { name: 'Decorators', parent_id: 'topic_1' } }],
    });
  });

  it('surfaces validation refusals and keeps the typed name', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    const input = (await screen.findByLabelText('Name')) as HTMLInputElement;

    const tooLong = 'x'.repeat(101);
    client.refuseNext({
      change_index: 0,
      code: 'VALIDATION_ERROR',
      message: 'name must be at most 100 characters',
    });
    fireEvent.change(input, { target: { value: tooLong } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'name must be at most 100 characters',
    );
    expect(input.value).toBe(tooLong);
    expect(screen.getByRole('heading', { name: 'Edit Python' })).toBeTruthy();

    client.refuseNext({
      change_index: 0,
      code: 'VALIDATION_ERROR',
      message: 'name is required',
    });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    expect((await screen.findByRole('alert')).textContent).toContain('name is required');
    expect(input.value).toBe('');
  });

  it('allows a rename to a name used elsewhere and shows the hint', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Java', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Generics', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'Python', parentId: null, proficiency: null },
      { id: 'topic_4', name: 'Interfaces', parentId: 'topic_3', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Generics' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Interfaces' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    expect(
      await screen.findByRole('button', { name: 'Interfaces also exists under Python' }),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(client.topics.find((topic) => topic.id === 'topic_2')?.name).toBe('Interfaces');
  });

  it('points at the existing subtopic when adding a duplicate', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: null },
    ]);
    render(<KnowledgeScreen client={client} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    client.refuseNext({
      change_index: 0,
      code: 'CONFLICT',
      message: 'A topic named "Decorators" already exists at this level.',
    });
    fireEvent.change(await screen.findByLabelText('New subtopic'), {
      target: { value: 'Decorators' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add subtopic' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'A topic named "Decorators" already exists at this level.',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Open Decorators' }));

    expect(await screen.findByRole('heading', { name: 'Edit Decorators' })).toBeTruthy();
    expect(await screen.findByText('Under Python')).toBeTruthy();
  });

  it('shows one quiet line when the dataset has no topics', async () => {
    const client = createFakeKnowledgeClient([]);
    const { container } = render(<KnowledgeScreen client={client} />);

    expect(await screen.findByText('No topics yet.')).toBeTruthy();
    expect(container.querySelector('ul.outline')).toBeNull();
  });
});

// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { renderKnowledgeScreen } from './fixtures/knowledge-screen.js';
import { createFakeKnowledgeClient } from './fixtures/knowledge-client.js';

afterEach(cleanup);

function proficiencyPill(container: HTMLElement, value: string) {
  return container.querySelector(`[data-proficiency="${value}"]`);
}

async function renameInput() {
  fireEvent.click(await screen.findByRole('button', { name: 'Edit topic name' }));
  return screen.getByLabelText('Name') as HTMLInputElement;
}

async function addTopic(name: string, subtopic = false) {
  fireEvent.click(
    await screen.findByRole('button', { name: subtopic ? 'Add subtopic' : 'Add topic' }),
  );
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
}

describe('knowledge screen', () => {
  it('opens as a collapsed outline of top-level topics with a pill beside each name', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'none' },
      { id: 'topic_3', name: 'Rust', parentId: null, proficiency: null },
    ]);
    const { container } = renderKnowledgeScreen(client);

    expect(await screen.findByRole('heading', { name: 'Python' })).toBeTruthy();
    expect(screen.queryByText('Decorators', { selector: '.tname' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Rust' })).toBeTruthy();

    expect(proficiencyPill(container, 'advanced')?.textContent).toContain('Advanced');
    expect(proficiencyPill(container, 'unreported')?.textContent).toBe('Unreported');
  });

  it('reveals subtopics when a topic is expanded, at any depth', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
      { id: 'topic_3', name: 'lru_cache', parentId: 'topic_2', proficiency: null },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    expect(await screen.findByText('Decorators', { selector: '.tname' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Python' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Expand Decorators' }));
    expect(await screen.findByText('lru_cache')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Python' }));
    expect(screen.queryByText('Decorators', { selector: '.tname' })).toBeNull();
  });

  it('shows no expand control on a topic without children', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Python' }));
    expect(await screen.findByText('Decorators', { selector: '.tname' })).toBeTruthy();

    expect(screen.queryByRole('button', { name: 'Expand Decorators' })).toBeNull();
  });

  it('shows Unreported as visibly distinct from an explicit None', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Rust', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'C', parentId: null, proficiency: 'none' },
      { id: 'topic_3', name: 'Go', parentId: null, proficiency: 'beginner' },
    ]);
    const { container } = renderKnowledgeScreen(client);

    await screen.findByText('Rust', { selector: '.tname' });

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
    const first = renderKnowledgeScreen(client);

    await screen.findByText('No topics yet.');
    await addTopic('Rust');
    expect(await screen.findByRole('heading', { name: 'Rust' })).toBeTruthy();
    expect(client.topics).toEqual([
      { id: 'topic_1', name: 'Rust', parentId: null, proficiency: null },
    ]);

    first.unmount();
    renderKnowledgeScreen(client);
    expect(await screen.findByRole('heading', { name: 'Rust' })).toBeTruthy();
  });

  it('opens the topic editor from a topic name and closes it unchanged', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));

    expect(await screen.findByRole('complementary')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Python' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add subtopic' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit topic name' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('complementary')).toBeNull();
    expect(client.topics).toEqual([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
    ]);
  });

  it('renames a topic in place and the outline shows only the new name', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    const input = await renameInput();
    fireEvent.change(input, { target: { value: 'Python 3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

    expect(await screen.findByText('Python 3', { selector: '.tname' })).toBeTruthy();
    expect(screen.queryByText('Python', { selector: '.tname' })).toBeNull();
    expect(client.topics).toEqual([
      { id: 'topic_1', name: 'Python 3', parentId: null, proficiency: 'advanced', revision: 2 },
    ]);
  });

  it('surfaces a duplicate refusal and points to the existing topic', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Java', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Interfaces', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'Generics', parentId: 'topic_1', proficiency: null },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Interfaces' }));
    const input = await renameInput();

    client.refuseNext({
      change_index: 0,
      code: 'CONFLICT',
      message: 'A topic named "Generics" already exists at this level.',
    });
    fireEvent.change(input, { target: { value: 'Generics' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('A topic named "Generics" already exists at this level.');

    fireEvent.click(await screen.findByRole('button', { name: 'Open Generics' }));

    expect(await screen.findByRole('heading', { name: 'Generics' })).toBeTruthy();
    expect(client.topics.find((topic) => topic.id === 'topic_2')?.name).toBe('Interfaces');
  });

  it('allows the same name elsewhere and links to the other occurrence', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Java', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Interfaces', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'Python', parentId: null, proficiency: null },
      { id: 'topic_4', name: 'Interfaces', parentId: 'topic_3', proficiency: null },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Interfaces' }));

    fireEvent.click(
      await screen.findByRole('button', { name: 'Interfaces also exists under Python' }),
    );

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('classifies same-name hints against the topic just opened, not the previous one', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Java', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Interfaces', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'Python', parentId: null, proficiency: null },
      { id: 'topic_4', name: 'Interfaces', parentId: 'topic_3', proficiency: null },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Interfaces' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Interfaces also exists under Python' }),
    );

    expect(
      await screen.findByRole('button', { name: 'Interfaces also exists under Java' }),
    ).toBeTruthy();
  });

  it('resets the name field when opening another topic with the same name', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Java', parentId: null, proficiency: null },
      { id: 'topic_2', name: 'Interfaces', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'Python', parentId: null, proficiency: null },
      { id: 'topic_4', name: 'Interfaces', parentId: 'topic_3', proficiency: null },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Interfaces' }));
    fireEvent.change(await renameInput(), { target: { value: 'Scratch' } });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Interfaces also exists under Python' }),
    );

    await screen.findByRole('heading', { name: 'Interfaces' });
    expect((await renameInput()).value).toBe('Interfaces');
  });

  it('adds a subtopic under the edited topic and expands it in the outline', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: null },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    await addTopic('Decorators', true);

    expect(await screen.findByText('Decorators', { selector: '.tname' })).toBeTruthy();
    expect(client.topics).toContainEqual({
      id: 'topic_2',
      name: 'Decorators',
      parentId: 'topic_1',
      proficiency: null,
    });
  });

  it('surfaces validation refusals and keeps the typed name', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: null },
    ]);
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    const input = await renameInput();

    const tooLong = 'x'.repeat(101);
    client.refuseNext({
      change_index: 0,
      code: 'VALIDATION_ERROR',
      message: 'name must be at most 100 characters',
    });
    fireEvent.change(input, { target: { value: tooLong } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'name must be at most 100 characters',
    );
    expect(input.value).toBe(tooLong);
    expect(screen.getByRole('heading', { name: 'Python' })).toBeTruthy();

    client.refuseNext({
      change_index: 0,
      code: 'VALIDATION_ERROR',
      message: 'name is required',
    });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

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
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand Java' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Generics' }));
    fireEvent.change(await renameInput(), { target: { value: 'Interfaces' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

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
    renderKnowledgeScreen(client);

    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    client.refuseNext({
      change_index: 0,
      code: 'CONFLICT',
      message: 'A topic named "Decorators" already exists at this level.',
    });
    await addTopic('Decorators', true);

    expect((await screen.findByRole('alert')).textContent).toContain(
      'A topic named "Decorators" already exists at this level.',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Open Decorators' }));

    expect(await screen.findByRole('heading', { name: 'Decorators' })).toBeTruthy();
  });

  it('shows one quiet line when the dataset has no topics', async () => {
    const client = createFakeKnowledgeClient([]);
    const { container } = renderKnowledgeScreen(client);

    expect(await screen.findByText('No topics yet.')).toBeTruthy();
    expect(container.querySelector('ul.outline')).toBeNull();
  });
});

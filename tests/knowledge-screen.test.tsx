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

    fireEvent.click(screen.getByRole('button', { name: 'Expand Decorators' }));
    expect(await screen.findByText('lru_cache')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Python' }));
    expect(screen.queryByText('Decorators')).toBeNull();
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

  it('shows one quiet line when the dataset has no topics', async () => {
    const client = createFakeKnowledgeClient([]);
    const { container } = render(<KnowledgeScreen client={client} />);

    expect(await screen.findByText('No topics yet.')).toBeTruthy();
    expect(container.querySelector('ul.outline')).toBeNull();
  });
});

// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { KnowledgeClient } from '../src/ui/knowledge/client.js';
import { renderKnowledgeScreen } from './fixtures/knowledge-screen.js';
import type { FakeKnowledgeCall, FakeTopic } from './fixtures/knowledge-client.js';
import { createFakeKnowledgeClient } from './fixtures/knowledge-client.js';

afterEach(cleanup);

const seed: FakeTopic[] = [
  { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
  { id: 'topic_2', name: 'Decorators', parentId: 'topic_1', proficiency: 'intermediate' },
  { id: 'topic_3', name: 'lru_cache', parentId: 'topic_2', proficiency: null },
  { id: 'topic_4', name: 'asyncio', parentId: 'topic_1', proficiency: 'none' },
  { id: 'topic_5', name: 'Rust', parentId: null, proficiency: null },
  { id: 'topic_6', name: 'Ownership', parentId: 'topic_5', proficiency: 'beginner' },
  { id: 'topic_7', name: 'Go', parentId: null, proficiency: null },
];

function graphNode(container: HTMLElement, id: string): SVGGElement {
  const node = container.querySelector(`[data-topic-id="${id}"]`);
  if (!node) throw new Error(`No graph node for ${id}`);
  return node as SVGGElement;
}

function circleOf(container: HTMLElement, id: string): SVGCircleElement {
  return graphNode(container, id).querySelector('circle') as SVGCircleElement;
}

function pointOf(container: HTMLElement, id: string): { x: number; y: number } {
  const transform = graphNode(container, id).getAttribute('transform') ?? '';
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(transform);
  if (!match) throw new Error(`No position for ${id}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

function edgesOf(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-edge]')).map(
    (edge) => edge.getAttribute('data-edge') ?? '',
  );
}

function outlineReads(calls: ReadonlyArray<FakeKnowledgeCall>): FakeKnowledgeCall[] {
  return calls.filter((call) => call.method === 'getTopicOutline');
}

async function openGraph(client: KnowledgeClient, waitForName = 'Python') {
  const view = renderKnowledgeScreen(client);
  fireEvent.click(await screen.findByRole('button', { name: 'Graph' }));
  await screen.findByText(waitForName, { selector: 'text' });
  return view;
}

describe('knowledge graph', () => {
  it('lands on the outline and offers the graph as a second view', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = renderKnowledgeScreen(client);

    expect(await screen.findByText('Python', { selector: '.tname' })).toBeTruthy();
    expect(container.querySelector('ul.outline')).toBeTruthy();
    expect(container.querySelector('.knowledge-graph')).toBeNull();

    expect(screen.getByRole('button', { name: 'Outline' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: 'Graph' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('shows every topic in the graph, not just the top-level ones', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    for (const name of seed.map((topic) => topic.name)) {
      expect(screen.getByText(name, { selector: 'text' })).toBeTruthy();
    }
    expect(container.querySelectorAll('[data-topic-id]')).toHaveLength(seed.length);
  });

  it('loads the whole tree from one outline read instead of a parent-by-parent crawl', async () => {
    const client = createFakeKnowledgeClient(seed);
    renderKnowledgeScreen(client);
    await screen.findByText('Python', { selector: '.tname' });
    const before = outlineReads(client.calls).length;

    fireEvent.click(screen.getByRole('button', { name: 'Graph' }));
    await screen.findByText('Python', { selector: 'text' });

    expect(before).toBe(1);
    expect(outlineReads(client.calls)).toHaveLength(1);
  });

  it('shows a quiet error line when the tree cannot be loaded', async () => {
    const client = createFakeKnowledgeClient(seed);
    const failing: KnowledgeClient = {
      listTopics: (request) => client.listTopics(request),
      getTopicOutline: async () => ({
        error: { code: 'NOT_FOUND', message: 'This topic is gone.' },
      }),
      getTopic: (id) => client.getTopic(id),
      applyChanges: (request) => client.applyChanges(request),
    };
    const { container } = renderKnowledgeScreen(failing);
    fireEvent.click(await screen.findByRole('button', { name: 'Graph' }));

    expect(await screen.findByText(/Could not load the graph/)).toBeTruthy();
    expect(screen.getByText(/Could not load the graph/).textContent).toContain(
      'This topic is gone.',
    );
    expect(container.querySelector('ul.outline')).toBeNull();
  });

  it('builds the tree from parent links even when a name contains a slash', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'CI/CD', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'GitHub Actions', parentId: 'topic_1', proficiency: null },
    ]);
    const { container } = await openGraph(client, 'GitHub Actions');

    expect(graphNode(container, 'topic_1').getAttribute('data-depth')).toBe('0');
    expect(graphNode(container, 'topic_2').getAttribute('data-depth')).toBe('1');
    expect(edgesOf(container)).toEqual(['topic_1->topic_2']);
  });

  it('renders unreported topics dashed and rated topics solid', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    expect(circleOf(container, 'topic_5').getAttribute('stroke-dasharray')).toBeTruthy();
    expect(circleOf(container, 'topic_7').getAttribute('stroke-dasharray')).toBeTruthy();
    expect(circleOf(container, 'topic_2').getAttribute('stroke-dasharray')).toBeNull();
    expect(circleOf(container, 'topic_4').getAttribute('stroke-dasharray')).toBeNull();
    expect(graphNode(container, 'topic_5').getAttribute('data-proficiency')).toBe('unreported');
    expect(graphNode(container, 'topic_2').getAttribute('data-proficiency')).toBe('intermediate');
  });

  it('draws top-level topics larger than their subtopics', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    const rootRadius = Number(circleOf(container, 'topic_1').getAttribute('r'));
    const childRadius = Number(circleOf(container, 'topic_2').getAttribute('r'));
    expect(rootRadius).toBeGreaterThan(childRadius);
  });

  it('draws only parent-to-subtopic edges', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    expect(edgesOf(container).sort()).toEqual(
      ['topic_1->topic_2', 'topic_1->topic_4', 'topic_2->topic_3', 'topic_5->topic_6'].sort(),
    );
  });

  it('fades everything not connected to the selected topic', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    fireEvent.click(graphNode(container, 'topic_2'));

    expect(graphNode(container, 'topic_2').getAttribute('data-selected')).toBe('true');
    expect(graphNode(container, 'topic_1').getAttribute('data-faded')).toBeNull();
    expect(graphNode(container, 'topic_3').getAttribute('data-faded')).toBeNull();
    expect(graphNode(container, 'topic_4').getAttribute('data-faded')).toBe('true');
    expect(graphNode(container, 'topic_5').getAttribute('data-faded')).toBe('true');
    expect(graphNode(container, 'topic_6').getAttribute('data-faded')).toBe('true');
    expect(graphNode(container, 'topic_7').getAttribute('data-faded')).toBe('true');

    const prominent = edgesOf(container).filter((edge) => {
      const line = container.querySelector(`[data-edge="${edge}"]`);
      return line?.getAttribute('data-faded') === null;
    });
    expect(prominent.sort()).toEqual(['topic_1->topic_2', 'topic_2->topic_3'].sort());
  });

  it('does not fade the rest when the hidden toggle removes the selected topic', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    fireEvent.click(graphNode(container, 'topic_7'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByLabelText('Hide unreported'));

    await waitFor(() => {
      expect(container.querySelector('[data-topic-id="topic_7"]')).toBeNull();
    });
    expect(container.querySelector('[data-faded="true"]')).toBeNull();
  });

  it('keeps rated branches and hides childless unreported topics when hiding unreported', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    fireEvent.click(screen.getByLabelText('Hide unreported'));

    await waitFor(() => {
      expect(container.querySelector('[data-topic-id="topic_7"]')).toBeNull();
    });
    expect(container.querySelector('[data-topic-id="topic_3"]')).toBeNull();
    expect(container.querySelector('[data-topic-id="topic_5"]')).toBeTruthy();
    expect(container.querySelector('[data-topic-id="topic_6"]')).toBeTruthy();
    expect(container.querySelector('[data-topic-id="topic_1"]')).toBeTruthy();
    expect(container.querySelector('[data-topic-id="topic_2"]')).toBeTruthy();
    expect(container.querySelector('[data-topic-id="topic_4"]')).toBeTruthy();

    expect(edgesOf(container).sort()).toEqual(
      ['topic_1->topic_2', 'topic_1->topic_4', 'topic_5->topic_6'].sort(),
    );
    expect(client.topics).toEqual(seed);
  });

  it('opens the same topic editor from a graph node', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    fireEvent.click(graphNode(container, 'topic_2'));

    const dialog = await screen.findByRole('complementary');
    expect(dialog.textContent).toContain('Decorators');
  });

  it('opens the editor from a focused node with the keyboard', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);

    fireEvent.keyDown(graphNode(container, 'topic_5'), { key: 'Enter' });

    const dialog = await screen.findByRole('complementary');
    expect(dialog.textContent).toContain('Rust');
  });

  it('uses one tab stop and follows real parent links with the arrow keys', async () => {
    const { container } = await openGraph(createFakeKnowledgeClient(seed));
    const root = graphNode(container, 'topic_5');
    const child = graphNode(container, 'topic_6');
    fireEvent.focusIn(root);
    fireEvent.keyDown(root, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(child);
    expect(container.querySelectorAll('.graph-node[tabindex="0"]')).toHaveLength(1);
    fireEvent.keyDown(child, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(root);
  });

  it('pinches to zoom and continues panning with the remaining finger', async () => {
    const { container } = await openGraph(createFakeKnowledgeClient(seed));
    const canvas = container.querySelector('.graph-canvas')!;
    const box = () => canvas.getAttribute('viewBox')!.split(' ').map(Number);
    const before = box();
    fireEvent.pointerDown(canvas, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerDown(canvas, { button: 0, pointerId: 2, clientX: 110, clientY: 10 });
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 210, clientY: 10 });
    const zoomed = box();
    expect(zoomed[2]).toBeCloseTo(before[2] / 2);
    fireEvent.pointerUp(canvas, { pointerId: 2 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 80, clientY: 10 });
    expect(box()[0]).toBeLessThan(zoomed[0]);
    expect(box()[2]).toBeCloseTo(zoomed[2]);
  });

  it('centres a two-leaf fork with leaves in name order', async () => {
    const client = createFakeKnowledgeClient([
      { id: 'topic_1', name: 'Python', parentId: null, proficiency: 'advanced' },
      { id: 'topic_2', name: 'zebra', parentId: 'topic_1', proficiency: null },
      { id: 'topic_3', name: 'alpha', parentId: 'topic_1', proficiency: null },
    ]);
    const { container } = await openGraph(client);

    const root = pointOf(container, 'topic_1');
    const alpha = pointOf(container, 'topic_3');
    const zebra = pointOf(container, 'topic_2');

    expect(alpha.x).toBeLessThan(zebra.x);
    expect(alpha.y).toBe(zebra.y);
    expect(root.y).toBeLessThan(alpha.y);
    expect(root.x).toBe((alpha.x + zebra.x) / 2);
  });

  it('rearranges a dragged node locally without writing or re-parenting', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);
    const node = graphNode(container, 'topic_2');
    const before = node.getAttribute('transform');
    const parentBefore = graphNode(container, 'topic_1').getAttribute('transform');

    fireEvent.pointerDown(node, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 90, clientY: 50 });
    fireEvent.pointerUp(node, { pointerId: 1, clientX: 90, clientY: 50 });

    expect(node.getAttribute('transform')).not.toBe(before);
    expect(graphNode(container, 'topic_1').getAttribute('transform')).toBe(parentBefore);
    expect(client.topics).toEqual(seed);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('holds the camera steady after dragging until Fit includes the moved node', async () => {
    const client = createFakeKnowledgeClient(seed);
    const { container } = await openGraph(client);
    const canvas = container.querySelector('.graph-canvas') as SVGSVGElement;
    const widthOf = () => Number((canvas.getAttribute('viewBox') ?? '').split(' ')[2]);
    const before = widthOf();

    const node = graphNode(container, 'topic_7');
    fireEvent.pointerDown(node, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 610, clientY: 10 });
    fireEvent.pointerUp(node, { pointerId: 1, clientX: 610, clientY: 10 });

    expect(widthOf()).toBe(before);
    fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
    expect(widthOf()).toBeGreaterThan(before);
    expect(Number(pointOf(container, 'topic_7').x) + 56).toBeLessThanOrEqual(
      Number((canvas.getAttribute('viewBox') ?? '').split(' ')[0]) + widthOf(),
    );
  });

  it('keeps the world point under the pointer fixed during wheel zoom', async () => {
    const { container } = await openGraph(createFakeKnowledgeClient(seed));
    const canvas = container.querySelector('.graph-canvas') as SVGSVGElement;
    canvas.getBoundingClientRect = () => new DOMRect(20, 30, 900, 600);
    const box = () => canvas.getAttribute('viewBox')!.split(' ').map(Number);
    const [x, y, w, h] = box();
    const wheel = new MouseEvent('wheel', { clientX: 245, clientY: 480 });
    fireEvent(canvas, Object.assign(wheel, { deltaY: -120, deltaMode: 0 }));
    const [left, top, width, height] = box();
    expect(width).toBeLessThan(w);
    expect(left + width / 4).toBeCloseTo(x + w / 4);
    expect(top + height * 0.75).toBeCloseTo(y + h * 0.75);
  });

  it('locates crowded topics by name without opening an editor or inventing edges', async () => {
    const topics = Array.from({ length: 120 }, (_, i) => ({
      id: `child_${i}`,
      name: `Leaf ${i}`,
      parentId: 'topic_1',
      proficiency: null,
    }));
    const { container } = await openGraph(createFakeKnowledgeClient([seed[0], ...topics, seed[6]]));
    expect(edgesOf(container).sort()).toEqual(topics.map((t) => `topic_1->${t.id}`).sort());
    expect(container.querySelectorAll('.graph-node text').length).toBeLessThan(topics.length);
    const input = screen.getByRole('searchbox', { name: 'Find topic' });
    fireEvent.change(input, { target: { value: 'leaf 99' } });
    expect(graphNode(container, 'child_99').getAttribute('data-active')).toBe('true');
    expect(screen.getByText('Leaf 99', { selector: 'text' })).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('has no graph settings beyond the hide toggle', async () => {
    const client = createFakeKnowledgeClient(seed);
    await openGraph(client);

    const toolbar = document.querySelector('.knowledge-toolbar') as HTMLElement;
    expect(toolbar.querySelectorAll('input')).toHaveLength(1);
    expect(toolbar.querySelector('input')?.getAttribute('type')).toBe('checkbox');
    expect(document.querySelectorAll('select')).toHaveLength(0);
    expect(screen.getByLabelText('Hide unreported')).toBeTruthy();
    expect(screen.queryByLabelText('New topic')).toBeNull();
  });

  it('puts the hide toggle beside the view buttons, only in the graph view', async () => {
    const client = createFakeKnowledgeClient(seed);
    renderKnowledgeScreen(client);

    expect(await screen.findByRole('button', { name: 'Outline' })).toBeTruthy();
    expect(screen.queryByLabelText('Hide unreported')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Graph' }));
    await screen.findByText('Python', { selector: 'text' });

    const toolbar = document.querySelector('.knowledge-toolbar') as HTMLElement;
    const views = toolbar.querySelector('.knowledge-views') as HTMLElement;
    const toggle = toolbar.querySelector('.graph-toggle') as HTMLElement;
    expect(views.contains(screen.getByRole('button', { name: 'Graph' }))).toBe(true);
    expect(toggle.contains(screen.getByLabelText('Hide unreported'))).toBe(true);
    expect(views.nextElementSibling).toBe(toggle);
  });
});

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { TopicSummary } from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';
import { TopicEditor } from './TopicEditor.js';
import { readTopicTree, type TopicTreeEntry } from './store.js';
import './graph.css';

export interface KnowledgeGraphProps {
  client: KnowledgeClient;
  onChanged: (expandTopicId?: string) => Promise<void>;
}

interface PositionedTopic extends TopicTreeEntry {
  depth: number;
  x: number;
  y: number;
}

interface Point {
  x: number;
  y: number;
}

const X_GAP = 120;
const Y_GAP = 86;
const LEFT = 60;
const TOP = 40;

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function byNameThenId(left: TopicTreeEntry, right: TopicTreeEntry): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function childrenOf(topics: readonly TopicTreeEntry[]): Map<string, TopicTreeEntry[]> {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const children = new Map<string, TopicTreeEntry[]>();
  for (const topic of topics) {
    if (topic.parentId === null || !byId.has(topic.parentId)) continue;
    const siblings = children.get(topic.parentId) ?? [];
    siblings.push(topic);
    children.set(topic.parentId, siblings);
  }
  for (const siblings of children.values()) siblings.sort(byNameThenId);
  return children;
}

/** Unreported topics stay while they or a descendant are rated; the rest go whole. */
function visibleTopics(
  topics: readonly TopicTreeEntry[],
  hideUnreported: boolean,
): TopicTreeEntry[] {
  if (!hideUnreported) return [...topics];
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const visible = new Set(
    topics.filter((topic) => topic.proficiency !== null).map((topic) => topic.id),
  );
  for (const topic of topics) {
    if (topic.proficiency === null) continue;
    let parentId = topic.parentId;
    while (parentId !== null && !visible.has(parentId)) {
      visible.add(parentId);
      parentId = byId.get(parentId)?.parentId ?? null;
    }
  }
  return topics.filter((topic) => visible.has(topic.id));
}

/** Depth rows, leaves in name and ID order, each parent centred over its children. */
function layoutTopics(topics: readonly TopicTreeEntry[]): PositionedTopic[] {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const children = childrenOf(topics);
  const roots = topics
    .filter((topic) => topic.parentId === null || !byId.has(topic.parentId))
    .sort(byNameThenId);

  const positioned: PositionedTopic[] = [];
  let nextLeaf = 0;
  function place(topic: TopicTreeEntry, depth: number): number {
    const subtopics = children.get(topic.id) ?? [];
    let x: number;
    if (subtopics.length === 0) {
      x = LEFT + nextLeaf * X_GAP;
      nextLeaf += 1;
    } else {
      const xs = subtopics.map((subtopic) => place(subtopic, depth + 1));
      x = (xs[0] + xs[xs.length - 1]) / 2;
    }
    positioned.push({ ...topic, depth, x, y: TOP + depth * Y_GAP });
    return x;
  }
  for (const root of roots) place(root, 0);
  return positioned;
}

function connectedIds(topics: readonly TopicTreeEntry[], selectedId: string): Set<string> {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const children = childrenOf(topics);
  const connected = new Set<string>();
  const selected = byId.get(selectedId);
  if (!selected) return connected;

  let ancestor: TopicTreeEntry | undefined = selected;
  while (ancestor) {
    connected.add(ancestor.id);
    ancestor = ancestor.parentId === null ? undefined : byId.get(ancestor.parentId);
  }

  const stack = [selected.id];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    for (const child of children.get(id) ?? []) {
      connected.add(child.id);
      stack.push(child.id);
    }
  }
  return connected;
}

export function KnowledgeGraph({ client, onChanged }: KnowledgeGraphProps) {
  const [topics, setTopics] = useState<TopicTreeEntry[]>();
  const [loadError, setLoadError] = useState<string>();
  const [hideUnreported, setHideUnreported] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [editorTopic, setEditorTopic] = useState<TopicSummary>();
  const [moved, setMoved] = useState<Record<string, Point>>({});
  const drag = useRef<
    { id: string; startX: number; startY: number; x: number; y: number; moved: boolean } | undefined
  >(undefined);
  const suppressClick = useRef<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    setTopics(undefined);
    setLoadError(undefined);
    readTopicTree(client)
      .then((loaded) => {
        if (active) setTopics(loaded);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setTopics([]);
        setLoadError(messageOf(cause));
      });
    return () => {
      active = false;
    };
  }, [client]);

  useEffect(() => {
    setMoved({});
  }, [topics, hideUnreported]);

  const visible = useMemo(
    () => (topics === undefined ? [] : visibleTopics(topics, hideUnreported)),
    [topics, hideUnreported],
  );
  const layout = useMemo(() => layoutTopics(visible), [visible]);
  const byId = useMemo(() => new Map(visible.map((topic) => [topic.id, topic])), [visible]);
  const positions = useMemo(() => {
    const map = new Map<string, Point>();
    for (const node of layout) map.set(node.id, moved[node.id] ?? { x: node.x, y: node.y });
    return map;
  }, [layout, moved]);
  const connected = useMemo(
    () =>
      selectedId === undefined || !byId.has(selectedId)
        ? undefined
        : connectedIds(visible, selectedId),
    [visible, selectedId, byId],
  );
  const edges = useMemo(
    () =>
      visible
        .filter((topic) => topic.parentId !== null && byId.has(topic.parentId))
        .map((topic) => ({
          parent: byId.get(topic.parentId as string) as TopicTreeEntry,
          child: topic,
        })),
    [visible, byId],
  );

  const summaries = useMemo(() => {
    if (topics === undefined) return [];
    const all = new Map(topics.map((topic) => [topic.id, topic]));
    return topics.map((topic) => {
      const names = [topic.name];
      let parentId = topic.parentId;
      while (parentId !== null) {
        const parent = all.get(parentId);
        if (!parent) break;
        names.push(parent.name);
        parentId = parent.parentId;
      }
      return {
        id: topic.id,
        name: topic.name,
        path: names.reverse().join('/'),
        proficiency: topic.proficiency,
      };
    });
  }, [topics]);

  async function reload() {
    try {
      setTopics(await readTopicTree(client));
      setLoadError(undefined);
    } catch (cause) {
      setTopics([]);
      setLoadError(messageOf(cause));
    }
  }

  function openTopic(node: TopicTreeEntry) {
    if (suppressClick.current !== undefined) {
      const draggedId = suppressClick.current;
      suppressClick.current = undefined;
      if (draggedId === node.id) return;
    }
    const summary = summaries.find((candidate) => candidate.id === node.id);
    if (!summary) return;
    setSelectedId(node.id);
    setEditorTopic(summary);
  }

  function startDrag(event: ReactPointerEvent<SVGGElement>, node: PositionedTopic) {
    if (event.button !== 0) return;
    const origin = positions.get(node.id) ?? { x: node.x, y: node.y };
    drag.current = {
      id: node.id,
      startX: event.clientX || 0,
      startY: event.clientY || 0,
      x: origin.x,
      y: origin.y,
      moved: false,
    };
    event.preventDefault();
  }

  function moveDrag(event: ReactPointerEvent<SVGSVGElement>) {
    const active = drag.current;
    if (!active) return;
    const dx = (event.clientX || 0) - active.startX;
    const dy = (event.clientY || 0) - active.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) active.moved = true;
    setMoved((current) => ({ ...current, [active.id]: { x: active.x + dx, y: active.y + dy } }));
    event.preventDefault();
  }

  function endDrag() {
    const active = drag.current;
    if (!active) return;
    if (active.moved) suppressClick.current = active.id;
    drag.current = undefined;
  }

  const maxDepth = layout.reduce((deepest, node) => Math.max(deepest, node.depth), 0);
  const svgWidth =
    layout.length === 0 ? 240 : Math.max(240, Math.max(...layout.map((node) => node.x)) + LEFT);
  const svgHeight = TOP * 2 + maxDepth * Y_GAP;

  return (
    <div className="knowledge-graph" role="group" aria-label="Topic graph">
      <label className="graph-toggle">
        <input
          type="checkbox"
          checked={hideUnreported}
          onChange={(event) => setHideUnreported(event.target.checked)}
        />
        Hide unreported
      </label>

      {loadError ? <p className="knowledge-error">Could not load the graph: {loadError}</p> : null}
      {topics === undefined ? <p className="knowledge-muted">Loading...</p> : null}
      {topics !== undefined && topics.length === 0 && !loadError ? (
        <p className="knowledge-empty">No topics yet.</p>
      ) : null}

      {layout.length > 0 ? (
        <div className="graph-scroll">
          <svg
            className="graph-canvas"
            width={svgWidth}
            height={svgHeight}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {edges.map(({ parent, child }) => {
              const from = positions.get(parent.id) as Point;
              const to = positions.get(child.id) as Point;
              const faded =
                connected !== undefined && (!connected.has(parent.id) || !connected.has(child.id));
              return (
                <line
                  key={`${parent.id}->${child.id}`}
                  className={faded ? 'graph-edge graph-faded' : 'graph-edge'}
                  data-edge={`${parent.id}->${child.id}`}
                  data-faded={faded ? 'true' : undefined}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                />
              );
            })}

            {layout.map((node) => {
              const position = positions.get(node.id) as Point;
              const faded = connected !== undefined && !connected.has(node.id);
              const topLevel = node.depth === 0;
              return (
                <g
                  key={node.id}
                  className={`graph-node${topLevel ? ' graph-node-top' : ''}${
                    faded ? ' graph-faded' : ''
                  }`}
                  data-topic-id={node.id}
                  data-proficiency={node.proficiency ?? 'unreported'}
                  data-depth={node.depth}
                  data-selected={selectedId === node.id ? 'true' : undefined}
                  data-faded={faded ? 'true' : undefined}
                  transform={`translate(${position.x} ${position.y})`}
                  role="button"
                  tabIndex={0}
                  onPointerDown={(event) => startDrag(event, node)}
                  onClick={() => openTopic(node)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      openTopic(node);
                    }
                  }}
                >
                  <circle
                    className="graph-dot"
                    r={topLevel ? 15 : 9}
                    strokeDasharray={node.proficiency === null ? '4 3' : undefined}
                  />
                  <text y={topLevel ? 27 : 21}>{node.name}</text>
                </g>
              );
            })}
          </svg>
        </div>
      ) : null}

      {editorTopic ? (
        <TopicEditor
          client={client}
          topic={editorTopic}
          moveTopics={summaries}
          onClose={() => setEditorTopic(undefined)}
          onChanged={async (expandTopicId) => {
            await onChanged(expandTopicId);
            await reload();
          }}
          onOpenTopic={(topic) => {
            setSelectedId(topic.id);
            setEditorTopic(topic);
          }}
        />
      ) : null}
    </div>
  );
}

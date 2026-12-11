import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Maximize, Minus, Plus, RotateCcw, Search } from 'lucide-react';
import type { TopicStore } from './topics.js';
import { useTopics } from './useTopics.js';
import { PROFICIENCY_LEVELS } from './ProficiencyPill.js';
import {
  fit,
  layoutTopics,
  placeLabels,
  zoomAt,
  type Camera,
  type Point,
  type GraphNode,
} from './graphLayout.js';
import './graph.css';

export interface KnowledgeGraphProps {
  store: TopicStore;
  hideUnreported: boolean;
}

export function KnowledgeGraph({ store, hideUnreported }: KnowledgeGraphProps) {
  const { tree, error, open } = useTopics(store);
  const frame = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1.9);
  // Pack once. Resizing for the inspector should never reshuffle the trees.
  useLayoutEffect(() => {
    const { clientWidth, clientHeight } = frame.current!;
    if (clientWidth && clientHeight > 120) setAspect(clientWidth / (clientHeight - 100));
  }, []);
  const layout = useMemo(
    () => (tree ? layoutTopics(tree, hideUnreported, aspect) : []),
    [tree, hideUnreported, aspect],
  );
  return (
    <div ref={frame} className="knowledge-graph" role="group" aria-label="Topic graph">
      {!tree ? (
        error ? (
          <p className="knowledge-error">Could not load the graph: {error}</p>
        ) : (
          <p className="knowledge-muted">Loading...</p>
        )
      ) : !layout.length ? (
        <p className="knowledge-empty">
          {tree.byId.size ? 'No topics with reported proficiency.' : 'No topics yet.'}
        </p>
      ) : (
        <Network
          key={layout.map((n) => `${n.id}:${n.parentId}`).join(',')}
          layout={layout}
          selectedId={open?.id}
          store={store}
        />
      )}
    </div>
  );
}

function Network({
  layout,
  selectedId,
  store,
}: {
  layout: GraphNode[];
  selectedId?: string;
  store: TopicStore;
}) {
  const canvas = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 900, height: 600 });
  const [view, setView] = useState<Camera>();
  const [moved, setMoved] = useState<Record<string, Point>>({});
  const [hover, setHover] = useState<string>();
  const [focus, setFocus] = useState<string>();
  const [cursor, setCursor] = useState(layout[0].id);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const nodes = useMemo(
    () => layout.map((node) => ({ ...node, ...moved[node.id] })),
    [layout, moved],
  );
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const fitted = useMemo(() => fit(nodes, size), [nodes, size]);
  // In a split phone view, show the selected neighbourhood at a readable scale.
  const selected = selectedId ? byId.get(selectedId) : undefined;
  const automatic = useMemo(
    () =>
      selected && size.height < 300 && fitted.scale < 0.75
        ? { x: selected.x, y: selected.y, scale: 0.75 }
        : fitted,
    [selected, size.height, fitted],
  );
  const camera = view ?? automatic;
  const minScale = fitted.scale / 2;
  const clamp = (scale: number) => Math.max(minScale, Math.min(6, scale));
  const search = query.trim().toLowerCase();
  const matches = search ? nodes.filter((n) => n.name.toLowerCase().includes(search)) : [];
  const active = focus ?? hover ?? matches[index]?.id ?? selectedId;
  const current = active ? byId.get(active) : undefined;
  const resting = useMemo(() => placeLabels(nodes, camera, size), [nodes, camera, size]);
  // Keep visible labels under the pointer; only make room for a hidden one.
  const labels =
    active && !resting.has(active) ? placeLabels(nodes, camera, size, active) : resting;
  const pointers = useRef(new Map<number, Point>());
  const drag = useRef<{ node?: GraphNode; start: Point; camera: Camera; moved: boolean }>(
    undefined,
  );
  const suppressClick = useRef(false);

  // Opening the inspector can crop a zoomed view. Keep its topic on screen
  // without undoing manual panning or rearranging nodes.
  useLayoutEffect(() => {
    if (!selected || drag.current) return;
    setView((previous) => {
      if (!previous) return previous;
      const dx = Math.abs(selected.x - previous.x) * previous.scale;
      const dy = Math.abs(selected.y - previous.y) * previous.scale;
      if (dx < size.width / 2 - 20 && dy < size.height / 2 - 20) return previous;
      return { x: selected.x, y: selected.y, scale: previous.scale };
    });
  }, [selected, size]);

  useLayoutEffect(() => {
    const svg = canvas.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const svg = canvas.current!;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      if (pointers.current.size) return;
      const box = svg.getBoundingClientRect();
      const pointer = {
        x: event.clientX - box.left - box.width / 2,
        y: event.clientY - box.top - box.height / 2,
      };
      const delta =
        event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.height : 1);
      setView((view) => {
        const c = view ?? automatic;
        return zoomAt(
          c,
          pointer,
          Math.max(
            fitted.scale / 2,
            Math.min(6, c.scale * Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002))),
          ),
        );
      });
    }
    svg.addEventListener('wheel', wheel, { passive: false });
    return () => svg.removeEventListener('wheel', wheel);
  }, [automatic, fitted]);

  function point(event: ReactPointerEvent) {
    const box = canvas.current!.getBoundingClientRect();
    return {
      x: event.clientX - box.left - box.width / 2,
      y: event.clientY - box.top - box.height / 2,
    };
  }
  function start(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    if (focus) event.currentTarget.querySelector<SVGGElement>(':focus')?.blur();
    const target = (event.target as Element).closest<SVGGElement>('[data-topic-id]');
    (target ?? event.currentTarget).setPointerCapture?.(event.pointerId);
    const start = point(event);
    const node = byId.get(target?.dataset.topicId ?? '');
    pointers.current.set(event.pointerId, start);
    suppressClick.current = pointers.current.size > 1;
    drag.current = { node, start, camera, moved: false };
    event.preventDefault();
  }
  function move(event: ReactPointerEvent<SVGSVGElement>) {
    const gesture = drag.current;
    const old = pointers.current.get(event.pointerId);
    if (!gesture || !old) return;
    const next = point(event);
    pointers.current.set(event.pointerId, next);
    if (pointers.current.size === 2) {
      const other = [...pointers.current.values()].find((p) => p !== next)!;
      const distance = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
      const zoom = zoomAt(
        gesture.camera,
        { x: (old.x + other.x) / 2, y: (old.y + other.y) / 2 },
        clamp((gesture.camera.scale * distance(next)) / distance(old)),
      );
      gesture.camera = {
        ...zoom,
        x: zoom.x + (old.x - next.x) / (2 * zoom.scale),
        y: zoom.y + (old.y - next.y) / (2 * zoom.scale),
      };
      setView(gesture.camera);
      return;
    }
    const { start, camera: c, node } = gesture;
    if (!gesture.moved && Math.hypot(next.x - start.x, next.y - start.y) < 4) return;
    suppressClick.current = gesture.moved = true;
    const dx = (next.x - start.x) / c.scale,
      dy = (next.y - start.y) / c.scale;
    if (node) {
      setView(c);
      setMoved((previous) => ({ ...previous, [node.id]: { x: node.x + dx, y: node.y + dy } }));
    } else setView({ ...c, x: c.x - dx, y: c.y - dy });
  }
  function end(event: ReactPointerEvent) {
    if (!pointers.current.delete(event.pointerId)) return;
    const [remaining] = pointers.current.values();
    drag.current = remaining
      ? { start: remaining, camera: drag.current!.camera, moved: true }
      : undefined;
    if (event.pointerType === 'touch') setHover(undefined);
  }
  function find(text: string, i: number) {
    setHover(undefined);
    setQuery(text);
    setIndex(i);
    const term = text.trim().toLowerCase();
    const node = term && nodes.filter((n) => n.name.toLowerCase().includes(term))[i];
    if (node) {
      setCursor(node.id);
      setView({ x: node.x, y: node.y, scale: Math.max(1, camera.scale) });
    }
  }
  function zoom(factor: number) {
    setView({ ...camera, scale: clamp(camera.scale * factor) });
  }
  const width = size.width / camera.scale,
    height = size.height / camera.scale;
  const dotScale = Math.max(0.36, Math.min(1, Math.sqrt(camera.scale)));
  return (
    <>
      <div className="graph-controls">
        <label className="graph-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Find topic"
            placeholder="Find topic"
            value={query}
            onChange={(e) => find(e.target.value, 0)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length) {
                e.preventDefault();
                find(query, (index + (e.shiftKey ? -1 : 1) + matches.length) % matches.length);
              }
            }}
          />
          {search && (
            <span role="status">{matches.length ? `${index + 1}/${matches.length}` : '0'}</span>
          )}
        </label>
        <button
          type="button"
          title="Zoom out"
          aria-label="Zoom out"
          disabled={camera.scale <= minScale}
          onClick={() => zoom(1 / 1.35)}
        >
          <Minus size={16} />
        </button>
        <button
          type="button"
          title="Zoom in"
          aria-label="Zoom in"
          disabled={camera.scale >= 6}
          onClick={() => zoom(1.35)}
        >
          <Plus size={16} />
        </button>
        <button
          type="button"
          title="Fit all topics"
          aria-label="Fit"
          onClick={() => setView(fitted)}
        >
          <Maximize size={16} />
        </button>
        <button
          type="button"
          title="Reset layout"
          aria-label="Reset"
          onClick={() => {
            setMoved({});
            setView(undefined);
            find('', 0);
          }}
        >
          <RotateCcw size={16} />
        </button>
      </div>
      <svg
        ref={canvas}
        className="graph-canvas"
        aria-label="Topics. Left and right move between topics, up to parent, down to first child. Shift and arrows pan. Plus and minus zoom, zero fits all."
        viewBox={`${camera.x - width / 2} ${camera.y - height / 2} ${width} ${height}`}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyDown={(e) => {
          if (e.key === '+' || e.key === '=') zoom(1.35);
          else if (e.key === '-') zoom(1 / 1.35);
          else if (e.key === '0') setView(fitted);
          else if (e.key.startsWith('Arrow') && !e.shiftKey) {
            const i = nodes.findIndex((n) => n.id === focus);
            const next =
              e.key === 'ArrowUp'
                ? nodes.findIndex((n) => n.id === nodes[i]?.parentId)
                : e.key === 'ArrowDown'
                  ? nodes.findIndex((n) => n.parentId === focus)
                  : (i + nodes.length + (e.key === 'ArrowLeft' ? -1 : 1)) % nodes.length;
            e.currentTarget
              .querySelectorAll<SVGGElement>('.graph-node')
              [next]?.focus({ preventScroll: true });
          } else if (e.key.startsWith('Arrow')) {
            const step = 70 / camera.scale;
            setView({
              ...camera,
              x: camera.x + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0),
              y: camera.y + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0),
            });
          } else return;
          e.preventDefault();
        }}
      >
        {nodes.map((child) => {
          const parent = child.parentId && byId.get(child.parentId);
          if (!parent) return null;
          const faded = current && parent !== current && child !== current;
          return (
            <line
              key={child.id}
              className="graph-edge"
              data-edge={`${parent.id}->${child.id}`}
              data-faded={faded || undefined}
              data-active={(current && !faded) || undefined}
              x1={parent.x}
              y1={parent.y}
              x2={child.x}
              y2={child.y}
            />
          );
        })}
        {nodes.map((node) => {
          const faded =
            current &&
            node !== current &&
            node.id !== current.parentId &&
            node.parentId !== current.id;
          const label = labels.get(node.id);
          const radius = (node.depth === 0 ? 12 : node.has_children ? 9 : 7) * dotScale;
          return (
            <g
              key={node.id}
              className={`graph-node${node.depth === 0 ? ' graph-node-top' : ''}`}
              data-topic-id={node.id}
              data-depth={node.depth}
              data-proficiency={node.proficiency ?? 'unreported'}
              data-faded={faded || undefined}
              data-active={node === current || undefined}
              data-selected={selectedId === node.id || undefined}
              transform={`translate(${node.x} ${node.y}) scale(${1 / camera.scale})`}
              role="button"
              aria-label={`${node.name}: ${node.proficiency ?? 'unreported'}`}
              tabIndex={cursor === node.id ? 0 : -1}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'touch' && !drag.current) setHover(node.id);
              }}
              onPointerLeave={() => setHover(undefined)}
              onFocus={() => {
                setCursor(node.id);
                setFocus(node.id);
                if (!label) setView({ x: node.x, y: node.y, scale: Math.max(1, camera.scale) });
              }}
              onBlur={() => setFocus(undefined)}
              onClick={(e) => {
                if (!suppressClick.current || e.detail === 0) void store.openTopic(node.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void store.openTopic(node.id);
                }
              }}
            >
              <title>
                {node.name}: {node.proficiency ?? 'unreported'}
              </title>
              <circle
                className="graph-dot"
                r={radius}
                strokeDasharray={node.proficiency === null ? '4 3' : undefined}
              />
              <circle className="graph-hit" r={Math.max(6, 16 * dotScale)} />
              {label && (
                <text x={label.x} y={label.y} dy="0.35em">
                  {node.name.length > 22 ? `${node.name.slice(0, 21)}…` : node.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <ul className="graph-key" aria-label="Proficiency">
        {[...PROFICIENCY_LEVELS, { value: 'unreported', label: 'Unreported' }].map((level) => (
          <li key={level.value} data-proficiency={level.value}>
            <svg width="14" height="14" aria-hidden="true">
              <circle
                className="graph-dot"
                cx="7"
                cy="7"
                r="5.5"
                strokeDasharray={level.value === 'unreported' ? '3 2' : undefined}
              />
            </svg>
            {level.label}
          </li>
        ))}
      </ul>
    </>
  );
}

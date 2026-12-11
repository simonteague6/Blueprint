import type { TopicSummary } from '../../operations/types.js';
import type { TopicTree } from './topics.js';

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Camera extends Point {
  scale: number;
}
export interface GraphNode extends Point, TopicSummary {
  depth: number;
  parentId?: string;
}

function bounds(points: readonly Point[]) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { left, top, width: right - left, height: bottom - top };
}

export function fit(points: readonly Point[], size: Size): Camera {
  const { left, top, width, height } = bounds(points);
  return {
    x: left + width / 2,
    y: top + height / 2,
    scale: Math.min(
      1.6,
      Math.max(size.width * 0.76, size.width - 196) / Math.max(1, width),
      Math.max(size.height * 0.65, size.height - 100) / Math.max(1, height),
    ),
  };
}

// Pointer coordinates are relative to the centre of the viewport, in CSS pixels.
export function zoomAt(camera: Camera, pointer: Point, scale: number): Camera {
  const delta = 1 / camera.scale - 1 / scale;
  return { x: camera.x + pointer.x * delta, y: camera.y + pointer.y * delta, scale };
}

function order(a: TopicSummary, b: TopicSummary) {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

export function layoutTopics(
  tree: TopicTree,
  hideUnreported: boolean,
  aspect: number,
): GraphNode[] {
  const visible = new Set<string>();
  for (const topic of tree.byId.values()) {
    if (hideUnreported && topic.proficiency === null) continue;
    let id: string | undefined = topic.id;
    while (id && !visible.has(id)) {
      visible.add(id);
      id = tree.byId.get(id)?.parent?.id;
    }
  }
  const children = (topics: readonly TopicSummary[] = []) =>
    topics.filter((t) => visible.has(t.id)).sort(order);
  const trees = children(tree.roots)
    .map((root, index) => {
      // Allocate angular sectors by leaf count so siblings never share a spoke.
      const nodes: GraphNode[] = [{ ...root, x: 0, y: 0, depth: 0 }];
      const branches = new Map<string, GraphNode[]>();
      for (const node of nodes) {
        const branch = children(tree.children.get(node.id)).map((t) => ({
          ...t,
          depth: node.depth + 1,
          parentId: node.id,
          x: 0,
          y: 0,
        }));
        branches.set(node.id, branch);
        for (const child of branch) nodes.push(child);
      }
      const weights = new Map<string, number>();
      for (let i = nodes.length - 1; i >= 0; i--) {
        const node = nodes[i];
        const weight = weights.get(node.id) ?? 1;
        if (node.parentId) weights.set(node.parentId, (weights.get(node.parentId) ?? 0) + weight);
      }
      const angles = new Map<string, number>();
      const leaves = weights.get(root.id) ?? 1;
      const count = branches.get(root.id)?.length ?? 0;
      const span = Math.PI * (count === 1 ? 0.8 : count === 2 ? 1.24 : 2);
      const unit = span / leaves;
      angles.set(root.id, count === 2 ? Math.PI / 2 : index % 2 ? 0.68 : -0.74);
      for (const node of nodes) {
        const branch = branches.get(node.id) ?? [];
        const centre = angles.get(node.id) ?? 0;
        const step = Math.min(unit, (Math.PI * 0.8) / (weights.get(node.id) ?? 1));
        const spacing = node.depth === 0 && count > 1 ? unit : step;
        let start = centre - (spacing * (weights.get(node.id) ?? 1)) / 2;
        for (const child of branch) {
          const arc = spacing * (weights.get(child.id) ?? 1);
          const angle = start + arc / 2;
          angles.set(child.id, angle);
          const radius = 132 * child.depth + Math.max(0, 78 / unit - 132);
          child.x = Math.round(-radius * Math.cos(angle));
          child.y = Math.round(radius * Math.sin(angle) * 0.8);
          start += arc;
        }
      }
      const box = bounds(nodes);
      return { ...box, nodes, width: box.width + 192, height: box.height + 124 };
    })
    .sort((a, b) => b.height - a.height);

  // Pack disconnected components into centred rows without inventing a common root.
  // Find the narrowest row width that fits the available aspect ratio.
  let min = 0,
    target = trees.reduce((sum, t) => sum + t.width, 0);
  while (target - min > 1) {
    const trial = (target + min) / 2;
    let width = 0,
      height = 0;
    for (const tree of trees) {
      if (!width || width + tree.width > trial) {
        height += tree.height;
        width = 0;
      }
      width += tree.width;
    }
    if (height * aspect > trial) min = trial;
    else target = trial;
  }
  const result: GraphNode[] = [];
  let y = 0;
  for (let i = 0; i < trees.length;) {
    const row = [trees[i++]];
    let width = row[0].width;
    while (i < trees.length && width + trees[i].width <= target) {
      width += trees[i].width;
      row.push(trees[i++]);
    }
    let x = -width / 2;
    for (const tree of row) {
      for (const node of tree.nodes) {
        node.x += x - tree.left;
        node.y += y - tree.top + (row[0].height - tree.height) / 2;
        result.push(node);
      }
      x += tree.width;
    }
    y += row[0].height;
  }
  return result;
}

// Reserve dots first, then place labels in priority order. Only nearby boxes need checking.
export function placeLabels(nodes: GraphNode[], camera: Camera, size: Size, active?: string) {
  type Box = { x: number; y: number; w: number; h: number };
  const cells = new Map<string, Box[]>();
  const labels = new Map<string, Point>();
  function reserve(box: Box, force = false) {
    const keys: string[] = [];
    for (let x = Math.floor((box.x - box.w) / 100); x <= Math.floor((box.x + box.w) / 100); x++) {
      for (let y = Math.floor((box.y - box.h) / 50); y <= Math.floor((box.y + box.h) / 50); y++) {
        const key = `${x},${y}`;
        if (
          !force &&
          cells
            .get(key)
            ?.some(
              (b) => Math.abs(b.x - box.x) < b.w + box.w && Math.abs(b.y - box.y) < b.h + box.h,
            )
        )
          return false;
        keys.push(key);
      }
    }
    for (const key of keys) {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key)?.push(box);
    }
    return true;
  }
  const visible = nodes
    .map((node) => ({
      node,
      x: (node.x - camera.x) * camera.scale + size.width / 2,
      y: (node.y - camera.y) * camera.scale + size.height / 2,
    }))
    .filter(({ x, y }) => x >= -12 && y >= -12 && x <= size.width + 12 && y <= size.height + 12);
  for (const { x, y, node } of visible) {
    const r = node.depth === 0 ? 12 : Math.max(4, Math.min(9, 9 * Math.sqrt(camera.scale)));
    reserve({ x, y, w: r, h: r }, true);
  }
  const priority = (node: GraphNode) =>
    node.id === active ? -2 : node.parentId === active && active ? -1 : node.depth;
  visible.sort((a, b) => priority(a.node) - priority(b.node));
  for (const { node, x, y } of visible) {
    const w = Math.min(94, node.name.length * 4.3 + 7);
    const dx = Math.max(w - x, Math.min(0, size.width - w - x));
    const gap = node.depth === 0 ? 25 : 20;
    const dy = y + gap + 10 < size.height ? gap : -gap;
    for (const offset of [dy, -dy]) {
      if (y + offset < 10 || y + offset > size.height - 10) continue;
      if (reserve({ x: x + dx, y: y + offset, w, h: 10 }, node.id === active)) {
        labels.set(node.id, { x: dx, y: offset });
        break;
      }
    }
  }
  return labels;
}

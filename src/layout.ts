import dagre from '@dagrejs/dagre';
import type { Task } from './types.ts';

export const NODE = { w: 236, h: 110, mw: 212, mh: 74 };
const LANE = { pad: 22, head: 44, gap: 64 };

export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Lane extends Placed {
  key: string;
}

export interface MapLayout {
  nodes: Map<string, Placed>;
  lanes: Lane[];
}

function flow(tasks: Task[]): { nodes: Map<string, Placed>; w: number; h: number } {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'LR', nodesep: 20, ranksep: 64, marginx: 0, marginy: 0, ranker: 'network-simplex' });
  g.setDefaultEdgeLabel(() => ({}));
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) {
    g.setNode(t.id, { width: t.milestone ? NODE.mw : NODE.w, height: t.milestone ? NODE.mh : NODE.h });
  }
  for (const t of tasks) for (const b of t.blockedBy) if (ids.has(b) && b !== t.id) g.setEdge(b, t.id);
  dagre.layout(g);
  const nodes = new Map<string, Placed>();
  let w = 0;
  let h = 0;
  for (const t of tasks) {
    const n = g.node(t.id);
    const p = { x: n.x - n.width / 2, y: n.y - n.height / 2, w: n.width, h: n.height };
    nodes.set(t.id, p);
    w = Math.max(w, p.x + p.w);
    h = Math.max(h, p.y + p.h);
  }
  return { nodes, w, h };
}

/**
 * One continuous left-to-right map: a task always sits to the right of what it waits on,
 * and the project reads from its first step on the left to delivery on the right.
 * When the project has phases, each phase is a block along that line, in phase order.
 */
export function layout(tasks: Task[], laneKeys: string[], laneOf: (t: Task) => string): MapLayout {
  const groups = new Map<string, Task[]>();
  for (const key of laneKeys) groups.set(key, []);
  for (const t of tasks) {
    const key = laneOf(t);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  const used = [...groups.entries()].filter(([, list]) => list.length > 0);
  if (used.length <= 1) return { nodes: flow(tasks).nodes, lanes: [] };

  const blocks = used.map(([key, list]) => ({ key, ...flow(list) }));
  const height = Math.max(...blocks.map((b) => b.h));
  const nodes = new Map<string, Placed>();
  const lanes: Lane[] = [];
  let x = 0;
  for (const block of blocks) {
    const w = block.w + LANE.pad * 2;
    lanes.push({ key: block.key, x, y: 0, w, h: height + LANE.head + LANE.pad });
    const top = LANE.head + (height - block.h) / 2; // centre shorter phases on the common line
    for (const [id, p] of block.nodes) nodes.set(id, { ...p, x: p.x + x + LANE.pad, y: p.y + top });
    x += w + LANE.gap;
  }
  return { nodes, lanes };
}

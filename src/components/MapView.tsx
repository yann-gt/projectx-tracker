import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { GraphInfo, Metrics } from '../graph.ts';
import type { T } from '../i18n.ts';
import { layout } from '../layout.ts';
import type { Task } from '../types.ts';
import { Avatar, StateTag, type Theme } from './bits.tsx';

type Tone = 'none' | 'selected' | 'before' | 'after' | 'dim';

interface NodeData extends Record<string, unknown> {
  task: Task;
  m: Metrics;
  tone: Tone;
  critical: boolean;
  muted: boolean;
  color: string;
  t: T;
}

function TaskNode({ data }: NodeProps<Node<NodeData>>) {
  const { task, m, tone, critical, muted, color, t } = data;
  const cls = [
    'node',
    `node--${m.state}`,
    `tone--${tone}`,
    task.milestone ? 'node--milestone' : '',
    critical ? 'is-critical' : '',
    muted ? 'is-muted' : '',
  ].join(' ');
  return (
    <div className={cls} style={{ ['--phase' as string]: color }}>
      <Handle type="target" position={Position.Left} />
      <div className="node__title">{task.milestone ? task.title.replace(/^(jalon|milestone)\s*[–—:-]\s*/i, '') : task.title}</div>
      <div className="node__row">
        <StateTag state={m.state} t={t} />
        <span className="node__people">
          {task.assignees.slice(0, 3).map((p) => (
            <Avatar key={p.id} person={p} size={20} />
          ))}
        </span>
      </div>
      {!task.milestone && (m.upstreamOpen.length > 0 || m.downstream.length > 0) && (
        <div className="node__counts">
          <span className="count count--before">{m.upstreamOpen.length > 0 ? t('waitsOn', m.upstreamOpen.length) : ''}</span>
          <span className="count count--after">{m.downstream.length > 0 ? t('frees', m.downstream.length) : ''}</span>
        </div>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

interface LaneData extends Record<string, unknown> {
  label: string;
  color: string;
}

function LaneNode({ data }: NodeProps<Node<LaneData>>) {
  return (
    <div className="lane" style={{ ['--phase' as string]: data.color }}>
      <span className="lane__label">{data.label}</span>
    </div>
  );
}

const nodeTypes = { task: TaskNode, lane: LaneNode };

const PALETTE = {
  light: { before: '#c9820a', after: '#2176ae', critical: '#d62246', cleared: '#b9c4d6', open: '#5d6790', dots: '#cfd4e4',
           done: '#1f8a5b', doing: '#f2a31b', ready: '#2176ae', flagged: '#d62246', waiting: '#b4bacd' },
  dark: { before: '#f7b955', after: '#62b6f2', critical: '#ff6b86', cleared: '#39417a', open: '#8d95c4', dots: '#252c5b',
          done: '#46c98d', doing: '#f7b955', ready: '#62b6f2', flagged: '#ff6b86', waiting: '#4a5285' },
};

/**
 * The map is one long line, so the wheel moves along it. Shift + wheel moves up and down,
 * Ctrl + wheel (or a pinch) zooms, and dragging moves freely.
 */
function WheelAlong() {
  const flow = useReactFlow();
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('.map .react-flow');
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return; // zoom: left to React Flow
      e.preventDefault();
      const v = flow.getViewport();
      const unit = e.deltaMode === 1 ? 32 : 1; // some mice report lines, not pixels
      const main = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
      flow.setViewport(e.shiftKey ? { ...v, y: v.y - main } : { ...v, x: v.x - main });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [flow]);
  return null;
}

/** Bring a task into view when it is picked from a list and sits outside the visible part of the map. */
function Follow({ id }: { id: string | null }) {
  const flow = useReactFlow();
  useEffect(() => {
    if (!id) return;
    const n = flow.getNode(id);
    const pane = document.querySelector('.react-flow');
    if (!n || !pane) return;
    const { x, y, zoom } = flow.getViewport();
    const w = n.width ?? 0;
    const h = n.height ?? 0;
    const left = n.position.x * zoom + x;
    const top = n.position.y * zoom + y;
    const box = pane.getBoundingClientRect();
    const visible = left >= 0 && top >= 0 && left + w * zoom <= box.width && top + h * zoom <= box.height;
    if (!visible || zoom < 0.45) {
      flow.setCenter(n.position.x + w / 2, n.position.y + h / 2, { zoom: Math.max(zoom, 0.8), duration: 350 });
    }
  }, [id, flow]);
  return null;
}

interface Props {
  tasks: Task[];
  info: GraphInfo;
  selectedId: string | null;
  showCritical: boolean;
  matches: (t: Task) => boolean;
  colorOf: (t: Task) => string;
  lanes: { key: string; label: string; color: string }[];
  laneOf: (t: Task) => string;
  theme: Theme;
  t: T;
  onSelect: (id: string | null) => void;
  onLink: (blockedId: string, blockerId: string) => void;
  onUnlink: (blockedId: string, blockerId: string) => void;
}

export function MapView({ tasks, info, selectedId, showCritical, matches, colorOf, lanes, laneOf, theme, t, onSelect, onLink, onUnlink }: Props) {
  const C = PALETTE[theme];
  // Layout only depends on which tasks exist and how they are linked, not on status or selection.
  const signature = tasks.map((x) => `${x.id}:${x.milestone ? 1 : 0}:${laneOf(x)}:${x.blockedBy.join(',')}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const placed = useMemo(() => layout(tasks, lanes.map((l) => l.key), laneOf), [signature]);

  // A link picked on the map: it can then be removed with the button or the Delete key.
  const [picked, setPicked] = useState<{ blocker: string; blocked: string } | null>(null);
  const pickedTasks = picked && {
    blocker: tasks.find((x) => x.id === picked.blocker),
    blocked: tasks.find((x) => x.id === picked.blocked && x.blockedBy.includes(picked.blocker)),
  };
  const livePick = pickedTasks?.blocker && pickedTasks.blocked ? picked : null;
  useEffect(() => {
    if (!livePick) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        onUnlink(livePick.blocked, livePick.blocker);
        setPicked(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [livePick, onUnlink]);

  // Open on the part of the plan where work is happening, at a size where titles can be read.
  const pane = useRef<HTMLDivElement>(null);
  const startView = () => {
    const active = tasks.filter((x) => info.metrics.get(x.id)?.state !== 'done');
    const first = active.find((x) => ['ready', 'doing', 'flagged'].includes(info.metrics.get(x.id)!.state)) ?? active[0] ?? tasks[0];
    const lane = first && placed.lanes.find((l) => l.key === laneOf(first));
    const at = first && placed.nodes.get(first.id);
    const box = lane ?? (at ? { x: at.x - 40, y: at.y - 160, w: 1200, h: 420 } : { x: 0, y: 0, w: 1200, h: 420 });
    const height = pane.current?.clientHeight ?? 700;
    const zoom = Math.max(0.5, Math.min(1.1, (height - 190) / box.h));
    // the phase in progress starts at the left edge, vertically centred below the legend
    return { x: 24 - box.x * zoom, y: Math.max(56, (height - 90 - box.h * zoom) / 2) - box.y * zoom, zoom };
  };

  const { nodes, edges } = useMemo(() => {
    const sel = selectedId ? info.metrics.get(selectedId) : undefined;
    const critical = new Set(showCritical ? info.criticalPath : []);
    const toneOf = (id: string): Tone => {
      if (!sel) return 'none';
      if (id === selectedId) return 'selected';
      if (sel.ancestors.has(id)) return 'before';
      if (sel.descendants.has(id)) return 'after';
      return 'dim';
    };
    const laneNodes: Node[] = placed.lanes.map((l) => {
      const meta = lanes.find((x) => x.key === l.key);
      return {
        id: `lane:${l.key}`,
        type: 'lane',
        position: { x: l.x, y: l.y },
        width: l.w,
        height: l.h,
        draggable: false,
        selectable: false,
        deletable: false,
        connectable: false,
        focusable: false,
        zIndex: -1,
        style: { pointerEvents: 'none' as const },
        data: { label: meta?.label ?? '', color: meta?.color ?? C.waiting },
      };
    });
    const taskNodes: Node<NodeData>[] = tasks.map((task) => {
      const p = placed.nodes.get(task.id) ?? { x: 0, y: 0, w: 236, h: 96 };
      return {
        id: task.id,
        type: 'task',
        position: { x: p.x, y: p.y },
        width: p.w,
        height: p.h,
        draggable: false,
        deletable: false,
        selected: task.id === selectedId,
        data: {
          task,
          m: info.metrics.get(task.id)!,
          tone: toneOf(task.id),
          critical: critical.has(task.id),
          muted: !matches(task),
          color: colorOf(task),
          t,
        },
      };
    });
    const byId = new Map(tasks.map((x) => [x.id, x]));
    const ids = new Set(byId.keys());
    const es: Edge[] = [];
    for (const task of tasks) {
      for (const b of task.blockedBy) {
        if (!ids.has(b)) continue;
        const cleared = info.metrics.get(b)?.state === 'done';
        let tone = 'none';
        if (sel) {
          const st = toneOf(b);
          const tt = toneOf(task.id);
          if ((tt === 'selected' || tt === 'before') && st === 'before') tone = 'before';
          else if ((st === 'selected' || st === 'after') && tt === 'after') tone = 'after';
          else tone = 'dim';
        }
        const onCritical = critical.has(b) && critical.has(task.id);
        const color =
          tone === 'before' ? C.before : tone === 'after' ? C.after : onCritical ? C.critical : cleared ? C.cleared : C.open;
        es.push({
          id: `${b}->${task.id}`,
          source: b,
          target: task.id,
          selected: livePick?.blocker === b && livePick.blocked === task.id,
          interactionWidth: 18,
          className: `edge edge--${tone} ${cleared ? 'edge--cleared' : 'edge--open'} ${onCritical ? 'edge--critical' : ''}`,
          markerEnd: { type: MarkerType.ArrowClosed, width: 13, height: 13, color, markerUnits: 'userSpaceOnUse' },
          style: { stroke: color },
          zIndex: tone === 'before' || tone === 'after' ? 2 : 0,
        });
      }
    }
    return { nodes: [...laneNodes, ...taskNodes] as Node[], edges: es };
  }, [tasks, info, placed, selectedId, showCritical, matches, colorOf, lanes, laneOf, t, livePick, C]);

  if (tasks.length === 0) {
    return (
      <div className="map map--empty">
        <h2>{t('emptyMapTitle')}</h2>
        <p>{t('emptyMap')}</p>
      </div>
    );
  }

  return (
    <div className="map" ref={pane}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        colorMode={theme}
        zoomOnScroll={false}
        onInit={(flow) => flow.setViewport(startView())}
        minZoom={0.08}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable
        elementsSelectable
        deleteKeyCode={null}
        onNodeClick={(_, n) => {
          setPicked(null);
          if (n.type === 'task') onSelect(n.id);
        }}
        onEdgeClick={(_, e) => setPicked({ blocker: e.source, blocked: e.target })}
        onPaneClick={() => {
          setPicked(null);
          onSelect(null);
        }}
        onConnect={(c: Connection) => c.source && c.target && onLink(c.target, c.source)}
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color={C.dots} />
        <MiniMap
          position="bottom-center"
          style={{ width: 560, height: 78 }}
          pannable
          zoomable
          nodeStrokeWidth={0}
          nodeColor={(n) => {
            if (n.type !== 'task') return 'transparent';
            return C[(n.data as NodeData).m.state];
          }}
        />
        <Controls showInteractive={false} />
        <Follow id={selectedId} />
        <WheelAlong />
      </ReactFlow>
      {livePick && pickedTasks && (
        <div className="linkbar">
          <span>
            <b>{pickedTasks.blocked!.title}</b> {t('waitsOnOne')} <b>{pickedTasks.blocker!.title}</b>
          </span>
          <button
            className="btn"
            onClick={() => {
              onUnlink(livePick.blocked, livePick.blocker);
              setPicked(null);
            }}
          >
            {t('removeLink')}
          </button>
        </div>
      )}
      <div className="legend" aria-hidden="true" hidden={!!livePick}>
        {selectedId ? (
          <>
            <span className="legend__item legend__item--before">{t('legendBefore')}</span>
            <span className="legend__item legend__item--after">{t('legendAfter')}</span>
          </>
        ) : (
          !showCritical && <span className="legend__hint">{t('mapHint')}</span>
        )}
        {showCritical && <span className="legend__item legend__item--critical">{t('legendCritical')}</span>}
      </div>
    </div>
  );
}

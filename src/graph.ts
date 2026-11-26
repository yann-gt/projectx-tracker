import type { StatusCat, Task } from './types.ts';

/** What a task looks like once its dependencies are taken into account. */
export type Derived = 'done' | 'doing' | 'ready' | 'waiting' | 'flagged';

export interface Metrics {
  state: Derived;
  /** Direct blockers that are still open (tasks in this project). */
  openBlockers: string[];
  /** Open blockers that live outside this project. */
  externalOpen: number;
  /** Every unfinished task that must be done before this one can start (a finished task ends the chain). */
  upstreamOpen: string[];
  /** Unfinished tasks waiting directly on this one. */
  directBlocks: string[];
  /** Every unfinished task that cannot finish until this one is done. */
  downstream: string[];
  /** All tasks before / after this one, finished or not (used to trace the chain on the map). */
  ancestors: Set<string>;
  descendants: Set<string>;
  /** On the longest remaining chain to the end of the project. */
  critical: boolean;
}

export interface GraphInfo {
  metrics: Map<string, Metrics>;
  /** Longest chain of unfinished tasks, in working order. */
  criticalPath: string[];
  /** Tasks nothing else depends on: where the project ends. */
  sinks: string[];
  children: Map<string, string[]>;
}

export function statusCategory(name: string | null | undefined): StatusCat {
  const s = (name ?? '').toLowerCase();
  if (/done|termin|complet|fini|ferm/.test(s)) return 'done';
  if (/block|bloqu/.test(s)) return 'blocked';
  if (/progress|cours|doing|review|révision/.test(s)) return 'doing';
  return 'todo';
}

export function isDone(t: Pick<Task, 'open' | 'statusName'>): boolean {
  return !t.open || statusCategory(t.statusName) === 'done';
}

export function analyse(tasks: Task[]): GraphInfo {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  for (const t of tasks) {
    parents.set(t.id, t.blockedBy.filter((id) => byId.has(id) && id !== t.id));
    children.set(t.id, []);
  }
  for (const t of tasks) for (const p of parents.get(t.id)!) children.get(p)!.push(t.id);

  const open = (id: string) => !isDone(byId.get(id)!);
  // Everything reachable from `start`. With `throughOpenOnly`, a finished task ends the walk:
  // once a task is done, whatever came before it no longer holds anything up.
  const reach = (start: string, next: Map<string, string[]>, throughOpenOnly = false): Set<string> => {
    const seen = new Set<string>();
    const stack = [...(next.get(start) ?? [])];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id) || id === start) continue; // the second test keeps a dependency loop from running forever
      if (throughOpenOnly && !open(id)) continue;
      seen.add(id);
      stack.push(...(next.get(id) ?? []));
    }
    return seen;
  };

  // Longest remaining chain: length counted in unfinished tasks.
  const len = new Map<string, number>();
  const via = new Map<string, string | null>();
  const visiting = new Set<string>();
  const longest = (id: string): number => {
    if (len.has(id)) return len.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let best = 0;
    let from: string | null = null;
    for (const p of parents.get(id) ?? []) {
      const l = longest(p);
      if (l > best) {
        best = l;
        from = p;
      }
    }
    visiting.delete(id);
    // A finished task breaks the chain: the count restarts after it.
    const total = open(id) ? best + 1 : 0;
    len.set(id, total);
    via.set(id, open(id) ? from : null);
    return total;
  };
  tasks.forEach((t) => longest(t.id));

  const sinks = tasks.filter((t) => (children.get(t.id) ?? []).length === 0).map((t) => t.id);
  let end: string | null = null;
  for (const id of sinks) if (end === null || len.get(id)! > len.get(end)!) end = id;
  const criticalPath: string[] = [];
  for (let id = end; id; id = via.get(id) ?? null) {
    if (!isDone(byId.get(id)!)) criticalPath.unshift(id);
  }
  const criticalSet = new Set(criticalPath);

  const metrics = new Map<string, Metrics>();
  for (const t of tasks) {
    const ancestors = reach(t.id, parents);
    const descendants = reach(t.id, children);
    const openBlockers = parents.get(t.id)!.filter(open);
    const externalOpen = t.externalBlockedBy.filter((e) => e.open).length;
    const cat = statusCategory(t.statusName);
    let state: Derived;
    if (isDone(t)) state = 'done';
    else if (openBlockers.length + externalOpen > 0) state = 'waiting';
    else if (cat === 'blocked') state = 'flagged';
    else if (cat === 'doing') state = 'doing';
    else state = 'ready';
    metrics.set(t.id, {
      state,
      openBlockers,
      externalOpen,
      upstreamOpen: isDone(t) ? [] : [...reach(t.id, parents, true)],
      directBlocks: children.get(t.id)!.filter(open),
      downstream: isDone(t) ? [] : [...reach(t.id, children, true)],
      ancestors,
      descendants,
      critical: criticalSet.has(t.id),
    });
  }
  return { metrics, criticalPath, sinks, children };
}

/** Would making `blocked` wait on `blocker` create a loop? */
export function wouldLoop(tasks: Task[], blockedId: string, blockerId: string): boolean {
  if (blockedId === blockerId) return true;
  const info = analyse(tasks);
  return info.metrics.get(blockedId)?.descendants.has(blockerId) ?? false;
}

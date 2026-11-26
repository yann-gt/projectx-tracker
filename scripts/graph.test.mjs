// Checks the dependency maths on made-up plans with a separate, brute-force calculation.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, wouldLoop } from '../src/graph.ts';

// Small repeatable random numbers, so a failure can be reproduced from its seed.
function random(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

const STATUSES = ['Todo', 'In progress', 'Blocked', 'À faire', 'En cours', 'Bloqué'];

/** A plan of `n` tasks where each task may wait on up to three earlier ones, and some are finished. */
function makePlan(seed, n = 30) {
  const rnd = random(seed);
  const tasks = [];
  for (let i = 0; i < n; i++) {
    const blockedBy = new Set();
    const wanted = Math.floor(rnd() * 4);
    for (let k = 0; k < wanted && i > 0; k++) blockedBy.add(`T${Math.floor(rnd() * i) + 1}`);
    const finished = rnd() < 0.3;
    const byStatus = finished && rnd() < 0.5; // finished either by being closed or by its status
    tasks.push({
      id: `T${i + 1}`, number: i + 1, title: `Task ${i + 1}`,
      open: !finished || byStatus,
      statusName: finished && byStatus ? 'Done' : STATUSES[Math.floor(rnd() * STATUSES.length)],
      blockedBy: [...blockedBy], externalBlockedBy: [], milestone: false,
    });
  }
  return tasks;
}

function bruteForce(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const done = (id) => !byId.get(id).open || byId.get(id).statusName === 'Done';
  // A finished task ends a chain: what came before it no longer holds anything up.
  const openBefore = (id, seen = new Set()) => {
    for (const b of byId.get(id).blockedBy) if (!done(b) && !seen.has(b)) { seen.add(b); openBefore(b, seen); }
    return seen;
  };
  const before = (id, seen = new Set()) => {
    for (const b of byId.get(id).blockedBy) if (!seen.has(b)) { seen.add(b); before(b, seen); }
    return seen;
  };
  const openAfter = (id) =>
    done(id) ? new Set() : new Set(tasks.filter((t) => !done(t.id) && openBefore(t.id).has(id)).map((t) => t.id));
  const longestEndingAt = (id) => (done(id) ? 0 : 1 + Math.max(0, ...byId.get(id).blockedBy.map(longestEndingAt)));
  const blocksSomething = new Set(tasks.flatMap((t) => t.blockedBy));
  const last = tasks.filter((t) => !blocksSomething.has(t.id)).map((t) => t.id);
  return { done, openBefore, before, openAfter, longestEndingAt, last };
}

const SEEDS = Array.from({ length: 25 }, (_, i) => i + 1);

test('every task: counts of what comes before and after match a brute-force walk', () => {
  for (const seed of SEEDS) {
    const tasks = makePlan(seed);
    const info = analyse(tasks);
    const b = bruteForce(tasks);
    for (const t of tasks) {
      const m = info.metrics.get(t.id);
      const at = `seed ${seed}, ${t.id}`;
      assert.deepEqual(new Set(m.upstreamOpen), b.done(t.id) ? new Set() : b.openBefore(t.id), `before: ${at}`);
      assert.deepEqual(new Set(m.downstream), b.openAfter(t.id), `after: ${at}`);
      assert.deepEqual(m.ancestors, b.before(t.id), `chain: ${at}`);
      assert.deepEqual(new Set(m.openBlockers), new Set(t.blockedBy.filter((x) => !b.done(x))), `blockers: ${at}`);
    }
  }
});

test('a task can start only when nothing open stands before it', () => {
  for (const seed of SEEDS) {
    const tasks = makePlan(seed);
    const info = analyse(tasks);
    const b = bruteForce(tasks);
    for (const t of tasks) {
      const m = info.metrics.get(t.id);
      const at = `seed ${seed}, ${t.id}`;
      if (b.done(t.id)) assert.equal(m.state, 'done', at);
      else if (!t.blockedBy.every(b.done)) assert.equal(m.state, 'waiting', at);
      else assert.ok(['ready', 'doing', 'flagged'].includes(m.state), at);
    }
  }
});

test('longest chain: as long as the longest one that reaches a final task, and in working order', () => {
  for (const seed of SEEDS) {
    const tasks = makePlan(seed);
    const info = analyse(tasks);
    const b = bruteForce(tasks);
    assert.deepEqual(new Set(info.sinks), new Set(b.last), `final tasks: seed ${seed}`);
    assert.equal(info.criticalPath.length, Math.max(0, ...b.last.map(b.longestEndingAt)), `length: seed ${seed}`);
    if (info.criticalPath.length) assert.ok(b.last.includes(info.criticalPath.at(-1)), `end: seed ${seed}`);
    for (let i = 1; i < info.criticalPath.length; i++) {
      assert.ok(tasks.find((t) => t.id === info.criticalPath[i]).blockedBy.includes(info.criticalPath[i - 1]), `order: seed ${seed}`);
      assert.ok(!b.done(info.criticalPath[i]), `open: seed ${seed}`);
    }
  }
});

// A → B → C → D, one after the other.
const chain = (finished = []) =>
  ['A', 'B', 'C', 'D'].map((id, i, all) => ({
    id, number: i + 1, title: id, open: !finished.includes(id), statusName: 'Todo',
    blockedBy: i ? [all[i - 1]] : [], externalBlockedBy: [], milestone: false,
  }));

test('links that would make a loop are caught', () => {
  const tasks = chain();
  assert.equal(wouldLoop(tasks, 'A', 'D'), true); // first step waiting on the last
  assert.equal(wouldLoop(tasks, 'A', 'A'), true);
  assert.equal(wouldLoop(tasks, 'D', 'A'), false); // already the case, no loop
  assert.equal(wouldLoop(tasks, 'C', 'A'), false);
});

test('a finished task ends the chain in both directions', () => {
  const info = analyse(chain(['B']));
  assert.equal(info.metrics.get('A').downstream.length, 0); // A holds nothing up any more
  assert.equal(info.metrics.get('C').upstreamOpen.length, 0);
  assert.equal(info.metrics.get('C').state, 'ready');
  assert.equal(info.metrics.get('D').state, 'waiting');
  assert.deepEqual(info.criticalPath, ['C', 'D']);
});

test('a status that means "done" counts as finished even while the issue is open', () => {
  const tasks = chain();
  tasks[0].statusName = 'Terminé';
  const info = analyse(tasks);
  assert.equal(info.metrics.get('A').state, 'done');
  assert.equal(info.metrics.get('B').state, 'ready');
});

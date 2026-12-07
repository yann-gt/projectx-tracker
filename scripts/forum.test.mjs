// Checks the helpers behind the forum features: polls, reactions, a message continued in a new
// topic, what is unread, a message made into a task, and search. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  branchBody,
  branchNote,
  branchOf,
  branchTo,
  isUnread,
  markRead,
  mergeKnown,
  messageUrl,
  newPollUrl,
  PICKER,
  pollCategory,
  pollFrom,
  quote,
  reactionsFrom,
  readKey,
  readState,
  searchQuery,
  share,
  taskBody,
  taskNote,
  titleFrom,
  toggleReaction,
  unreadCounts,
  withVote,
} from '../src/forum.ts';

test('the picker offers six reactions, the yes and the no first', () => {
  assert.deepEqual([...PICKER], ['THUMBS_UP', 'THUMBS_DOWN', 'HOORAY', 'HEART', 'EYES', 'ROCKET']);
});

test("GitHub's reaction groups keep only the kinds someone used", () => {
  const groups = [
    { content: 'THUMBS_UP', viewerHasReacted: true, reactors: { totalCount: 3 } },
    { content: 'LAUGH', viewerHasReacted: false, reactors: { totalCount: 0 } },
    { content: 'HEART', viewerHasReacted: false, reactors: { totalCount: 1 } },
    { content: 'SOMETHING_NEW', viewerHasReacted: false, reactors: { totalCount: 4 } },
    null,
  ];
  assert.deepEqual(reactionsFrom(groups), [
    { content: 'THUMBS_UP', count: 3, mine: true },
    { content: 'HEART', count: 1, mine: false },
  ]);
  assert.deepEqual(reactionsFrom(null), []);
});

test('a reaction toggles on and off, the count following', () => {
  const start = [{ content: 'THUMBS_UP', count: 2, mine: false }];
  const on = toggleReaction(start, 'THUMBS_UP');
  assert.equal(on.added, true);
  assert.deepEqual(on.groups, [{ content: 'THUMBS_UP', count: 3, mine: true }]);
  const off = toggleReaction(on.groups, 'THUMBS_UP');
  assert.equal(off.added, false);
  assert.deepEqual(off.groups, start);
  const fresh = toggleReaction([], 'EYES');
  assert.deepEqual(fresh, { groups: [{ content: 'EYES', count: 1, mine: true }], added: true });
  assert.deepEqual(toggleReaction(fresh.groups, 'EYES'), { groups: [], added: false });
});

test('a poll is read with its options, votes and what the person may do', () => {
  const p = pollFrom({
    id: 'P_1', question: 'Which evening?', totalVoteCount: 3, viewerCanVote: true, viewerHasVoted: false,
    options: { nodes: [{ id: 'O_1', option: 'Tuesday', totalVoteCount: 2, viewerHasVoted: false }, null, { id: 'O_2', option: 'Thursday', totalVoteCount: 1, viewerHasVoted: false }] },
  });
  assert.deepEqual(p, {
    id: 'P_1', question: 'Which evening?', total: 3, canVote: true, voted: false,
    options: [{ id: 'O_1', option: 'Tuesday', votes: 2, mine: false }, { id: 'O_2', option: 'Thursday', votes: 1, mine: false }],
  });
  assert.equal(pollFrom(null), null);
  assert.equal(pollFrom({}), null);
});

test('a vote counts once, on an option the poll has', () => {
  const p = pollFrom({ id: 'P', question: 'q', totalVoteCount: 1, viewerCanVote: true, viewerHasVoted: false, options: { nodes: [{ id: 'A', option: 'a', totalVoteCount: 1 }, { id: 'B', option: 'b', totalVoteCount: 0 }] } });
  const v = withVote(p, 'B');
  assert.equal(v.voted, true);
  assert.equal(v.total, 2);
  assert.deepEqual(v.options.map((o) => [o.id, o.votes, o.mine]), [['A', 1, false], ['B', 1, true]]);
  assert.equal(withVote(v, 'A'), v);
  assert.equal(withVote(p, 'nope'), p);
});

test('an option shows its share of the votes', () => {
  assert.equal(share(1, 3), 33);
  assert.equal(share(2, 3), 67);
  assert.equal(share(0, 0), 0);
});

test('the polls category is found by its slug or its name, in English or French', () => {
  assert.equal(pollCategory([{ slug: 'general', name: 'General' }, { slug: 'polls', name: 'Polls' }])?.slug, 'polls');
  assert.equal(pollCategory([{ slug: 'votes', name: '🗳 Sondages · Polls' }])?.slug, 'votes');
  assert.equal(pollCategory([{ slug: 'general', name: 'General' }]), null);
  assert.equal(newPollUrl('some-org/some-repo', 'polls'), 'https://github.com/some-org/some-repo/discussions/new?category=polls');
});

test('the branch markers are read only when they match exactly', () => {
  assert.deepEqual(branchOf('> quoted\n\nContinued from [#12](u)\n\n<!-- tracker-branch-of: 12/3456 -->'), { topic: 12, comment: 3456 });
  assert.deepEqual(branchOf('  <!-- tracker-branch-of: 7/8 -->  '), { topic: 7, comment: 8 });
  for (const bad of ['<!-- tracker-branch-of: 12 -->', '<!-- tracker-branch-of: 12/x -->', '<!--tracker-branch-of: 12/3-->', 'text <!-- tracker-branch-of: 12/3 -->', '<!-- tracker-branch-of: 0/3 -->', '']) {
    assert.equal(branchOf(bad), null, bad);
  }
  assert.equal(branchTo('→ Continued in #201\n\n<!-- tracker-branch-to: 201 -->'), 201);
  for (const bad of ['<!-- tracker-branch-to: -->', '<!-- tracker-branch-to: 2a -->', '→ Continued in #201', '<!-- tracker-branch-to: 201 --> more']) {
    assert.equal(branchTo(bad), null, bad);
  }
});

test('a topic continued from a message quotes it, links back and ends with its marker', () => {
  const body = branchBody({ text: 'First line\n\nThird line', url: 'https://github.com/o/r/discussions/12#discussioncomment-34', topic: 12, comment: 34, from: 'Continued from' });
  assert.equal(body, '> First line\n>\n> Third line\n\nContinued from [#12](https://github.com/o/r/discussions/12#discussioncomment-34)\n\n<!-- tracker-branch-of: 12/34 -->');
  assert.deepEqual(branchOf(body), { topic: 12, comment: 34 });
  assert.equal(branchTo(branchNote(201)), 201);
  assert.equal(branchNote(201).split('\n')[0], '→ Continued in #201');
  assert.equal(messageUrl('https://github.com/o/r/discussions/12', 34), 'https://github.com/o/r/discussions/12#discussioncomment-34');
});

test('a quote keeps every line behind ">"', () => {
  assert.equal(quote('  one\ntwo\n\nfour  '), '> one\n> two\n>\n> four');
});

test('a title starts from the first words of the message', () => {
  assert.equal(titleFrom('> quoted\n**Budget** for `March`'), 'quoted');
  assert.equal(titleFrom('\n\n- Budget for March\nmore'), 'Budget for March');
  assert.equal(titleFrom('a '.repeat(60), 20), 'a a a a a a a a a a…');
  assert.equal(titleFrom('<!-- hidden -->\nVisible'), 'Visible');
  assert.equal(titleFrom(''), '');
});

test('a task made from a message quotes it and links back; the note names the task', () => {
  assert.equal(taskBody({ text: 'Buy the paint', url: 'https://github.com/o/r/discussions/3#discussioncomment-9', from: 'From the discussion:' }),
    '> Buy the paint\n\nFrom the discussion: https://github.com/o/r/discussions/3#discussioncomment-9');
  assert.equal(taskNote(42), '→ Task #42');
});

test('the read state starts fresh when there is none or it cannot be read', () => {
  const now = '2026-12-06T10:00:00Z';
  assert.deepEqual(readState(null, now), { since: now, seen: {} });
  assert.deepEqual(readState('not json', now), { since: now, seen: {} });
  assert.deepEqual(readState('{"since":5}', now), { since: now, seen: {} });
  assert.deepEqual(readState('{"since":"2026-01-01T00:00:00Z","seen":{"D_1":"2026-02-01T00:00:00Z","D_2":7}}', now),
    { since: '2026-01-01T00:00:00Z', seen: { D_1: '2026-02-01T00:00:00Z' } });
  assert.equal(readKey('Alice-Demo'), 'pxh.read.alice-demo');
});

test('a topic is unread when it moved since it was opened, or since the person started', () => {
  const state = { since: '2026-12-01T00:00:00Z', seen: { D_1: '2026-12-03T00:00:00Z' } };
  assert.equal(isUnread(state, { id: 'D_1', updatedAt: '2026-12-02T00:00:00Z' }), false);
  assert.equal(isUnread(state, { id: 'D_1', updatedAt: '2026-12-04T00:00:00Z' }), true);
  assert.equal(isUnread(state, { id: 'D_2', updatedAt: '2026-11-30T00:00:00Z' }), false);
  assert.equal(isUnread(state, { id: 'D_2', updatedAt: '2026-12-02T00:00:00Z' }), true);
});

test('marking read uses the later of the clock and the topic, and never goes back', () => {
  const state = { since: '2026-12-01T00:00:00Z', seen: { D_3: '2026-12-09T00:00:00Z' } };
  const next = markRead(state, [{ id: 'D_1', updatedAt: '2026-12-02T00:00:00Z' }, { id: 'D_2', updatedAt: '2026-12-08T00:00:00Z' }, { id: 'D_3', updatedAt: '2026-12-02T00:00:00Z' }], '2026-12-05T00:00:00Z');
  assert.deepEqual(next.seen, { D_1: '2026-12-05T00:00:00Z', D_2: '2026-12-08T00:00:00Z', D_3: '2026-12-09T00:00:00Z' });
  assert.equal(next.since, state.since);
  assert.equal(state.seen.D_1, undefined);
});

test('unread topics are counted once, in all and per category', () => {
  const state = { since: '2026-12-01T00:00:00Z', seen: {} };
  const t = (id, updatedAt, categoryId) => ({ id, updatedAt, categoryId });
  const c = unreadCounts(state, [t('A', '2026-12-02', 'C1'), t('A', '2026-12-02', 'C1'), t('B', '2026-12-03', 'C2'), t('C', '2026-11-01', 'C1'), t('D', '2026-12-04', null)]);
  assert.equal(c.all, 3);
  assert.deepEqual([...c.byCategory], [['C1', 1], ['C2', 1]]);
});

test('topics from two readings are kept once, the latest reading winning', () => {
  const merged = mergeKnown([{ id: 'A', updatedAt: '1' }, { id: 'B', updatedAt: '5' }], [{ id: 'A', updatedAt: '3' }, { id: 'B', updatedAt: '2' }]);
  assert.deepEqual(merged, [{ id: 'A', updatedAt: '3' }, { id: 'B', updatedAt: '5' }]);
});

test('search stays in the repository: qualifiers are dropped', () => {
  assert.equal(searchQuery('o/r', '  budget   march '), 'repo:o/r budget march');
  assert.equal(searchQuery('o/r', 'budget repo:other/x is:open'), 'repo:o/r budget');
  assert.equal(searchQuery('o/r', '"quoted words"\\'), 'repo:o/r quoted words');
  assert.equal(searchQuery('o/r', '  org:x  '), null);
  assert.equal(searchQuery('o/r', ''), null);
});

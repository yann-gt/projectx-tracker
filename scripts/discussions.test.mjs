// Checks the helpers behind the group discussion: what a topic needs before it is posted,
// how a category's emoji is read, and how a refreshed page is laid over what is shown.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countMessages,
  emojiText,
  forumUrl,
  MAX_TITLE,
  startCategory,
  topicProblem,
  topicTitle,
  withLatestPage,
  withLatestTopics,
  withMoreTopics,
} from '../src/discussions.ts';

const ids = (list) => list.map((x) => x.id);

test('a topic needs a category, a title and a text', () => {
  const good = { categoryId: 'C_1', title: 'Objectifs 2027', body: 'Voici une idée.' };
  assert.equal(topicProblem(good), null);
  assert.equal(topicProblem({ ...good, categoryId: '' }), 'category');
  assert.equal(topicProblem({ ...good, title: '  \n ' }), 'title');
  assert.equal(topicProblem({ ...good, title: 'x'.repeat(MAX_TITLE + 1) }), 'title');
  assert.equal(topicProblem({ ...good, title: 'x'.repeat(MAX_TITLE) }), null);
  assert.equal(topicProblem({ ...good, body: ' \n\t' }), 'body');
});

test('a title goes to GitHub on one line', () => {
  assert.equal(topicTitle('  Long-term\n goals \t for 2027 '), 'Long-term goals for 2027');
});

test('the address of the discussions on GitHub', () => {
  assert.equal(forumUrl('some-org/some-repo'), 'https://github.com/some-org/some-repo/discussions');
});

test('only the character of a category emoji is kept, never markup', () => {
  assert.equal(emojiText('<div><g-emoji class="g-emoji" alias="speech_balloon">💬</g-emoji></div>'), '💬');
  assert.equal(emojiText('<div>&#x1f4a1;</div>'), '💡');
  assert.equal(emojiText('<div>&#128161;</div>'), '💡');
  assert.equal(emojiText('  🙏  '), '🙏');
  // a flag is two characters, a family several: still an emoji
  assert.equal(emojiText('<div>🇭🇹</div>'), '🇭🇹');
  // a custom picture has no text; nothing, null and long text give nothing
  assert.equal(emojiText('<div><img class="emoji" src="https://example.org/x.png" alt=""></div>'), '');
  assert.equal(emojiText(''), '');
  assert.equal(emojiText(null), '');
  assert.equal(emojiText('<script>alert(1)</script>'), '');
  assert.equal(emojiText('<b>not an emoji at all</b>'), '');
  assert.equal(emojiText('<div>&lt;b&gt;</div>'), '');
  assert.equal(emojiText('<i>x</i><u>y</u>'), '');
});

const m = (id, minute, more = {}) => ({ id, createdAt: `2026-12-01T10:${String(minute).padStart(2, '0')}:00Z`, ...more });

test('a refreshed page of messages is laid over what is shown', () => {
  const page = [m('c', 3), m('d', 4)];
  // nothing shown yet, or an empty refresh
  assert.deepEqual(withLatestPage(null, page), page);
  assert.deepEqual(withLatestPage([m('a', 1)], []), []);
  // earlier pages stay, an edit replaces, a new message joins
  const shown = [m('a', 1), m('b', 2), m('c', 3, { body: 'old' })];
  const next = withLatestPage(shown, [m('c', 3, { body: 'edited' }), m('d', 4)]);
  assert.deepEqual(ids(next), ['a', 'b', 'c', 'd']);
  assert.equal(next[2].body, 'edited');
  // a message deleted on GitHub, inside the refreshed page, goes
  assert.deepEqual(ids(withLatestPage([m('a', 1), m('c', 3), m('x', 5), m('d', 6)], [m('c', 3), m('d', 6)])), ['a', 'c', 'd']);
});

const t = (id, minute, more = {}) => ({ id, updatedAt: `2026-12-01T10:${String(minute).padStart(2, '0')}:00Z`, ...more });

test('a refreshed first page of topics is laid over the topics shown', () => {
  const shown = [t('a', 9), t('b', 8), t('c', 7), t('d', 2), t('e', 1)]; // d and e came with "show more"
  // b got a new message and moved up; c did not change
  const next = withLatestTopics(shown, [t('b', 12), t('a', 9), t('c', 7)]);
  assert.deepEqual(ids(next), ['b', 'a', 'c', 'd', 'e']);
  // an old topic that moved to the top is not shown twice
  assert.deepEqual(ids(withLatestTopics(shown, [t('e', 15), t('a', 9), t('b', 8)])), ['e', 'a', 'b', 'c', 'd']);
  // a topic deleted on GitHub, inside the refreshed page, goes
  assert.deepEqual(ids(withLatestTopics(shown, [t('a', 9), t('c', 7)])), ['a', 'c', 'd', 'e']);
  // when the page is everything there is, it replaces what was shown
  assert.deepEqual(ids(withLatestTopics(shown, [t('a', 9)], true)), ['a']);
  assert.deepEqual(withLatestTopics(null, [t('a', 9)]), [t('a', 9)]);
  assert.deepEqual(withLatestTopics(shown, []), []);
});

test('"show more" adds topics once', () => {
  assert.deepEqual(ids(withMoreTopics([t('a', 9), t('b', 8)], [t('b', 8), t('c', 7)])), ['a', 'b', 'c']);
});

test('the messages of a thread are counted with their replies', () => {
  assert.equal(countMessages([]), 0);
  assert.equal(countMessages([{ replies: [] }, { replies: [{}, {}] }, { replies: [{}] }]), 6);
});

test('a new topic starts in a category where it can be posted', () => {
  const cats = [
    { id: 'A', name: 'Announcements', canPost: false },
    { id: 'I', name: 'Ideas', canPost: true },
    { id: 'G', name: 'General', canPost: true },
  ];
  assert.equal(startCategory(cats, 'I'), 'I'); // the one being looked at
  assert.equal(startCategory(cats, 'A'), 'G'); // looked at, but closed to new topics
  assert.equal(startCategory(cats, null), 'G');
  assert.equal(startCategory([cats[0], { id: 'X', name: 'Général', canPost: true }], null), 'X');
  assert.equal(startCategory([cats[0], cats[1]], null), 'I'); // no "General": the first open one
  assert.equal(startCategory([cats[0]], null), ''); // nowhere to post
  assert.equal(startCategory([], null), '');
});

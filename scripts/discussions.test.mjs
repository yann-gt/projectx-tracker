// Checks the helpers behind the group discussion: what a topic needs before it is posted,
// how a category's emoji is read, how a refreshed page is laid over what is shown, and what
// is sent when a message or a topic is changed.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countMessages,
  emojiText,
  forumUrl,
  joinHidden,
  MAX_TITLE,
  messageEdit,
  splitHidden,
  startCategory,
  topicEdit,
  topicEditProblem,
  topicProblem,
  topicTitle,
  withEdited,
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

test('the hidden lines the page wrote are kept aside while a text is edited', () => {
  assert.deepEqual(splitHidden('Just words.'), { text: 'Just words.', hidden: '' });
  assert.deepEqual(splitHidden('> quoted\n\nContinued from [#12](https://example.org/d/12)\n\n<!-- tracker-branch-of: 12/3456 -->'), {
    text: '> quoted\n\nContinued from [#12](https://example.org/d/12)',
    hidden: '<!-- tracker-branch-of: 12/3456 -->',
  });
  // Windows line ends, spaces and empty lines around the hidden line
  assert.deepEqual(splitHidden('→ Continued in #57\r\n\r\n  <!-- tracker-branch-to: 57 -->  \r\n\r\n'), { text: '→ Continued in #57', hidden: '<!-- tracker-branch-to: 57 -->' });
  // several hidden lines stay in their order
  assert.deepEqual(splitHidden('a\n<!-- tracker-one: 1 -->\n<!-- tracker-two: 2 -->'), { text: 'a', hidden: '<!-- tracker-one: 1 -->\n<!-- tracker-two: 2 -->' });
  // only the page's own lines, and only at the end: anything else is the person's text
  assert.deepEqual(splitHidden('a\n<!-- a note of mine -->'), { text: 'a\n<!-- a note of mine -->', hidden: '' });
  assert.deepEqual(splitHidden('<!-- tracker-branch-to: 5 -->\nthen words'), { text: '<!-- tracker-branch-to: 5 -->\nthen words', hidden: '' });
  assert.deepEqual(splitHidden(''), { text: '', hidden: '' });
  assert.deepEqual(splitHidden(null), { text: '', hidden: '' });
});

test('an edited text gets its hidden lines back at the end', () => {
  assert.equal(joinHidden('  New words. \n', ''), 'New words.');
  assert.equal(joinHidden('New words.', '<!-- tracker-branch-to: 57 -->'), 'New words.\n\n<!-- tracker-branch-to: 57 -->');
  const body = 'First.\n\nSecond.\n\n<!-- tracker-branch-of: 12/3456 -->';
  const { text, hidden } = splitHidden(body);
  assert.equal(joinHidden(text, hidden), body); // there and back changes nothing
});

test('a message is sent only when its text changed and is not empty', () => {
  assert.equal(messageEdit('Old words.', 'New words.'), 'New words.');
  assert.equal(messageEdit('Old words.', '  Old words.\n'), null); // the same text
  assert.equal(messageEdit('Old words.', '  \n '), null); // GitHub refuses an empty message
  assert.equal(messageEdit('Old.\n\n<!-- tracker-branch-to: 57 -->', 'New.'), 'New.\n\n<!-- tracker-branch-to: 57 -->');
  assert.equal(messageEdit('Old.\n\n<!-- tracker-branch-to: 57 -->', 'Old.'), null);
});

test('a topic keeps a title and a text when it is edited', () => {
  assert.equal(topicEditProblem('Goals', 'Words.'), null);
  assert.equal(topicEditProblem(' \n ', 'Words.'), 'title');
  assert.equal(topicEditProblem('x'.repeat(MAX_TITLE + 1), 'Words.'), 'title');
  assert.equal(topicEditProblem('Goals', '  '), 'body');
});

test('only what changed on a topic is sent', () => {
  const before = { title: 'Goals for 2027', body: 'Where to?\n\n<!-- tracker-branch-of: 12/3456 -->' };
  assert.equal(topicEdit(before, 'Goals for 2027', 'Where to?'), null);
  assert.equal(topicEdit(before, '  Goals   for\n2027 ', ' Where to? '), null); // the title on one line, the text trimmed
  assert.deepEqual(topicEdit(before, 'Goals for 2028', 'Where to?'), { title: 'Goals for 2028' });
  assert.deepEqual(topicEdit(before, 'Goals for 2027', 'Where to, and when?'), { body: 'Where to, and when?\n\n<!-- tracker-branch-of: 12/3456 -->' });
  assert.deepEqual(topicEdit(before, 'Goals', 'New.'), { title: 'Goals', body: 'New.\n\n<!-- tracker-branch-of: 12/3456 -->' });
  // not valid: nothing is sent
  assert.equal(topicEdit(before, '', 'New.'), null);
  assert.equal(topicEdit(before, 'Goals', ''), null);
});

test('a saved change replaces the message or the reply, and nothing else', () => {
  const thread = [
    { id: 'a', body: 'one', answer: true, replies: [{ id: 'a1', body: 'under one' }, { id: 'a2', body: 'also under one' }] },
    { id: 'b', body: 'two', answer: false, replies: [] },
  ];
  const top = withEdited(thread, { id: 'a', body: 'ONE', editedAt: '2026-12-10T10:00:00Z' });
  assert.deepEqual(top[0], { id: 'a', body: 'ONE', editedAt: '2026-12-10T10:00:00Z', answer: true, replies: thread[0].replies });
  assert.equal(top[1], thread[1]); // untouched, the very same object
  const under = withEdited(thread, { id: 'a2', body: 'changed' });
  assert.deepEqual(under[0].replies, [{ id: 'a1', body: 'under one' }, { id: 'a2', body: 'changed' }]);
  assert.equal(under[0].body, 'one');
  assert.equal(under[1], thread[1]);
  // a message that is no longer shown: the thread stays as it is
  assert.deepEqual(withEdited(thread, { id: 'gone', body: 'x' }), thread);
  assert.deepEqual(withEdited([], { id: 'a', body: 'x' }), []);
});

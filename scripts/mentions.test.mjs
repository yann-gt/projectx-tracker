// Checks the @mention helpers behind the task conversation box.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMention, matchPeople, mentionAt, mergePeople, splitMentions } from '../src/mentions.ts';

const people = [
  { id: '1', login: 'ana-b', name: 'Ana Béliard' },
  { id: '2', login: 'bob', name: 'Robert Étienne' },
  { id: '3', login: 'carl99', name: null },
  { id: '4', login: 'me', name: 'Moi Même' },
];
const logins = (list) => list.map((p) => p.login);

test('a mention is found only where one is really being typed', () => {
  assert.deepEqual(mentionAt('@', 1), { start: 0, end: 1, text: '' });
  assert.deepEqual(mentionAt('hello @an', 9), { start: 6, end: 9, text: 'an' });
  assert.deepEqual(mentionAt('(@bob', 5), { start: 1, end: 5, text: 'bob' });
  assert.deepEqual(mentionAt('line one\n@ca', 12), { start: 9, end: 12, text: 'ca' });
  // caret in the middle of a login: the whole login is the one to replace
  assert.deepEqual(mentionAt('ping @ana-b now', 8), { start: 5, end: 11, text: 'an' });
  // not mentions: an e-mail address, a package name, a word glued to the "@", no "@" at all
  assert.equal(mentionAt('write to name@host', 18), null);
  assert.equal(mentionAt('see @types/node', 15), null);
  assert.equal(mentionAt('café@bob', 8), null);
  assert.equal(mentionAt('hello bob', 9), null);
  assert.equal(mentionAt('@bob ', 5), null);
  assert.equal(mentionAt('', 0), null);
  assert.equal(mentionAt(`@${'a'.repeat(40)}`, 41), null);
});

test('people are offered by login first, then by name, whatever the accents or capitals', () => {
  assert.deepEqual(logins(matchPeople(people, '')), ['ana-b', 'bob', 'carl99', 'me']);
  assert.deepEqual(logins(matchPeople(people, 'b')), ['bob', 'ana-b']); // login "bob", then the name "Béliard"
  assert.deepEqual(logins(matchPeople(people, 'ETI')), ['bob']); // "Étienne" without its accent
  // a name starting with it ("Robert"), then a login containing it, then a name containing it
  assert.deepEqual(logins(matchPeople(people, 'r')), ['bob', 'carl99', 'ana-b']);
  assert.deepEqual(logins(matchPeople(people, 'zz')), []);
  assert.equal(matchPeople(people, '', 2).length, 2);
});

test('choosing someone writes the login and leaves the caret ready for the next word', () => {
  const typed = 'hello @an';
  assert.deepEqual(applyMention(typed, mentionAt(typed, 9), 'ana-b'), { value: 'hello @ana-b ', caret: 13 });
  // text already follows: no second space, and the caret lands after the existing one
  const mid = 'ping @an now';
  assert.deepEqual(applyMention(mid, mentionAt(mid, 8), 'ana-b'), { value: 'ping @ana-b now', caret: 12 });
  // caret inside a login already written: it is replaced whole
  const fix = 'ping @ana-b now';
  assert.deepEqual(applyMention(fix, mentionAt(fix, 8), 'bob'), { value: 'ping @bob now', caret: 10 });
  // whatever is chosen, the menu does not reopen on the text just written
  const done = applyMention(typed, mentionAt(typed, 9), 'ana-b');
  assert.equal(mentionAt(done.value, done.caret), null);
});

test('every list of people becomes one, no one twice, the signed-in person last', () => {
  const merged = mergePeople(
    [
      [{ id: '4', login: 'me' }, { id: '2', login: 'bob' }],
      [{ id: 'x', login: 'BOB', name: 'Robert Étienne' }, null, undefined],
      [{ id: '1', login: 'ana-b', name: 'Ana Béliard' }],
    ],
    'Me',
  );
  assert.deepEqual(logins(merged), ['ana-b', 'bob', 'me']);
  assert.equal(merged[1].id, '2'); // first entry kept…
  assert.equal(merged[1].name, 'Robert Étienne'); // …with the name a later list knew
});

test('mentions of known people are found in a posted message, and nothing else is', () => {
  const known = new Set(['ana-b', 'bob']);
  assert.deepEqual(splitMentions('thanks @bob, and @Ana-B.', known), [
    'thanks ',
    { login: 'bob' },
    ', and ',
    { login: 'Ana-B' },
    '.',
  ]);
  assert.deepEqual(splitMentions('@bob', known), [{ login: 'bob' }]);
  // a stranger, a longer login, the host part of an address and a package name stay plain text
  for (const plain of ['hi @zed', 'hi @bobby', 'write to ana@bob today', 'use @bob/tools', 'no mention here']) {
    assert.deepEqual(splitMentions(plain, known), [plain]);
  }
});

// The two documents the conversation sends must keep the fields the page reads.
test('the conversation queries ask for what the page shows', async () => {
  const Q = await import('../src/github/queries.ts');
  for (const field of ['totalCount', 'hasPreviousPage', 'startCursor', 'viewerDidAuthor', '$before']) {
    assert.ok(Q.COMMENTS.includes(field), `COMMENTS lost ${field}`);
  }
  assert.ok(Q.ADD_COMMENT.includes('viewerDidAuthor'));
  assert.ok(Q.MENTIONABLE.includes('mentionableUsers'));
});

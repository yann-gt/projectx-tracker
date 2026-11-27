// Checks how a request to Claude is written into an issue and read back.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasRequestLabel, isAbout, parseRequest, REQUEST_LABEL, requestBody, requestTitle } from '../src/requests.ts';

const task = { id: 'I_abc123', number: 12, title: 'Draft the budget' };

test('a request is read back as it was written, with its task', () => {
  for (const text of [
    'Please check the totals.',
    'First line\n\nSecond paragraph with #7 and a rule:\n\n---\n\nand more text',
    '  spaces around  ',
    'Un texte accentué : été, à, ç — et « des guillemets »',
  ]) {
    const back = parseRequest(requestBody(task, text));
    assert.equal(back.text, text.trim());
    assert.equal(back.taskId, 'I_abc123');
    assert.equal(back.taskNumber, 12);
  }
});

test('the issue body names the task in a way GitHub turns into a link', () => {
  const body = requestBody(task, 'Hello');
  assert.match(body, /^Hello\n\n---\n/);
  assert.match(body, /tâche #12 /);
  assert.match(body, /task #12\n/);
});

test('a body edited by hand on GitHub is still read as far as possible', () => {
  // the hidden marker was removed, the visible footer kept
  const kept = parseRequest('Changed text\n\n---\nDemande à Claude sur la tâche #12 · Request to Claude about task #12');
  assert.deepEqual(kept, { text: 'Changed text', taskId: null, taskNumber: 12 });
  // the whole footer was removed: the text is kept, the task is unknown
  assert.deepEqual(parseRequest('Only text, see #5'), { text: 'Only text, see #5', taskId: null, taskNumber: null });
  // an issue labelled by hand, with nothing in it
  assert.deepEqual(parseRequest(''), { text: '', taskId: null, taskNumber: null });
});

test('a request belongs to its task by ID, or by number when the ID is gone', () => {
  assert.equal(isAbout({ taskId: 'I_abc123', taskNumber: 12 }, task), true);
  assert.equal(isAbout({ taskId: 'I_other', taskNumber: 12 }, task), false); // same number, another repository's issue
  assert.equal(isAbout({ taskId: null, taskNumber: 12 }, task), true);
  assert.equal(isAbout({ taskId: null, taskNumber: 13 }, task), false);
  assert.equal(isAbout({ taskId: null, taskNumber: null }, task), false);
});

test('the title says where the request comes from and how it starts', () => {
  assert.equal(requestTitle(task, 'Please check\nthe totals'), '[Claude] #12 Please check');
  const long = requestTitle(task, 'x'.repeat(200));
  assert.ok(long.length <= '[Claude] #12 '.length + 70);
  assert.ok(long.endsWith('…'));
});

test('the label is recognised whatever its capitals', () => {
  assert.equal(hasRequestLabel([{ name: 'jalon' }, { name: REQUEST_LABEL.toUpperCase() }]), true);
  assert.equal(hasRequestLabel([{ name: 'jalon' }]), false);
  assert.equal(hasRequestLabel([]), false);
});

// The documents the Claude tab sends must keep the fields the page reads.
test('the request queries ask for what the page shows', async () => {
  const Q = await import('../src/github/queries.ts');
  for (const field of ['label(name: $label)', 'labels: [$label]', 'hasNextPage', 'viewerDidAuthor', 'comments(last: 20)', 'state', 'createdAt']) {
    assert.ok(Q.REQUESTS.includes(field), `REQUESTS lost ${field}`);
  }
  assert.ok(Q.CREATE_REQUEST.includes('labelIds: $labels'));
  // a request must never be put on the board when it is created
  assert.ok(!/projectIds|addProjectV2ItemById/.test(Q.CREATE_REQUEST));
});

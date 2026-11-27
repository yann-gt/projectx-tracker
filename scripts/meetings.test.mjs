// Checks how a meeting is written into an issue and read back, the meeting link's settings
// file, and the calendar's dates. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey,
  endInstant,
  entriesByDay,
  findMeetLink,
  googleCalendarLink,
  hasMeetingLabel,
  instantFromLocal,
  isoInstant,
  localFromInstant,
  MEETING_LABEL,
  meetingBody,
  meetingName,
  meetingProblem,
  meetingTitle,
  meetLinkFrom,
  monthWeeks,
  parseMeeting,
  safeLink,
  settingsWith,
} from '../src/meetings.ts';

const base = { title: 'Point hebdomadaire', start: '2026-12-04T01:00:00Z', minutes: 60, agenda: '', files: [] };
const inZone = (zone, fn) => {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
};

test('a meeting is read back as it was written', () => {
  for (const more of [
    {},
    { agenda: '1. Budget\n2. Calendrier — été, à, ç et « guillemets »', files: ['Plan : https://example.org/plan', 'https://example.org/b'] },
    { agenda: 'A rule in the agenda:\n\n---\n\nand a heading\n\n### Notes\n- one', minutes: 90 },
    { agenda: '  spaces around  ', files: ['  two   spaces  ', '', '   '] },
    { start: '2027-03-01T23:30:00.000Z', minutes: 15 },
  ]) {
    const input = { ...base, ...more };
    const back = parseMeeting(meetingBody(input));
    assert.equal(back.start, isoInstant(input.start));
    assert.equal(back.minutes, input.minutes);
    assert.equal(back.agenda, input.agenda.trim());
    assert.deepEqual(back.files, input.files.map((f) => f.replace(/\s+/g, ' ').trim()).filter(Boolean));
  }
});

test('the issue body says when the meeting is, for people reading it on GitHub', () => {
  const body = meetingBody({ ...base, agenda: 'Hello', files: ['https://example.org/a'] });
  assert.match(body, /^Hello\n\n### Fichiers · Files\n- https:\/\/example\.org\/a\n\n---\n/);
  assert.match(body, /Réunion · Meeting: 2026-12-04 01:00 UTC · 60 min\n/);
  assert.throws(() => meetingBody({ ...base, start: 'tomorrow' }));
});

test('a body edited by hand on GitHub is still read as far as possible', () => {
  // the hidden marker was removed, the visible line kept: the date is read from it
  const kept = parseMeeting('Changed agenda\n\n---\nRéunion · Meeting: 2026-12-04 01:00 UTC · 45 min');
  assert.deepEqual(kept, { start: '2026-12-04T01:00:00Z', minutes: 45, agenda: 'Changed agenda', files: [] });
  // the whole footer was removed: the text is kept, the date is unknown
  assert.deepEqual(parseMeeting('Only text'), { start: null, minutes: 60, agenda: 'Only text', files: [] });
  assert.deepEqual(parseMeeting(''), { start: null, minutes: 60, agenda: '', files: [] });
  // a marker with a date that is not one
  assert.equal(parseMeeting('x\n\n---\n<!-- tracker:meeting start="soon" minutes="30" -->').start, null);
  // the files heading followed by prose is part of the agenda, not a file list
  const prose = parseMeeting(meetingBody({ ...base, agenda: 'Intro\n\n### Fichiers · Files\nsee the drive' }));
  assert.equal(prose.agenda, 'Intro\n\n### Fichiers · Files\nsee the drive');
  assert.deepEqual(prose.files, []);
});

test('the issue title marks a meeting, and the name is read back from it', () => {
  assert.equal(meetingTitle('  Point   hebdomadaire '), '[Réunion] Point hebdomadaire');
  assert.equal(meetingName('[Réunion] Point hebdomadaire'), 'Point hebdomadaire');
  assert.equal(meetingName('[Meeting] Weekly'), 'Weekly');
  assert.equal(meetingName('Renamed by hand'), 'Renamed by hand');
  assert.equal(meetingName('[Urgent] kept as it is'), '[Urgent] kept as it is');
});

test('a meeting needs a name, a real date and a sensible length', () => {
  assert.equal(meetingProblem(base), null);
  assert.equal(meetingProblem({ ...base, title: '   ' }), 'title');
  assert.equal(meetingProblem({ ...base, start: '2026-02-31' + 'T25:00:00Z' }), 'start');
  for (const minutes of [0, 4, 1.5, 24 * 60 + 1, NaN]) assert.equal(meetingProblem({ ...base, minutes }), 'minutes');
});

test('the label is recognised whatever its capitals', () => {
  assert.equal(hasMeetingLabel([{ name: 'jalon' }, { name: MEETING_LABEL.toUpperCase() }]), true);
  assert.equal(hasMeetingLabel([{ name: 'demande-claude' }]), false);
});

test('only a plain https address is offered as a link', () => {
  assert.equal(safeLink(' https://meet.google.com/abc-defg-hij '), 'https://meet.google.com/abc-defg-hij');
  const withPassword = 'https://someone:secret' + '@' + 'meet.google.com/abc';
  for (const bad of ['http://meet.google.com/abc', 'javascript:alert(1)', 'https://meet.google.com/a b', 'https://x/"onclick="y', 'https://localhost/x', withPassword, '', null, 42]) {
    assert.equal(safeLink(bad), null, String(bad));
  }
});

test('the meeting link is read from the settings file, and saved without losing the rest', () => {
  assert.equal(meetLinkFrom('{"meetUrl":"https://meet.google.com/abc-defg-hij"}'), 'https://meet.google.com/abc-defg-hij');
  for (const none of [null, '', 'not json', '[]', '{"meetUrl":"http://plain.example.org"}', '{"other":1}', '"text"']) assert.equal(meetLinkFrom(none), null);

  const made = settingsWith(null, 'https://meet.google.com/abc-defg-hij');
  assert.equal(made, '{\n  "meetUrl": "https://meet.google.com/abc-defg-hij"\n}\n');
  const kept = JSON.parse(settingsWith('{"other":{"a":1},"meetUrl":"https://old.example.org/x"}', 'https://meet.google.com/new-link-xyz'));
  assert.deepEqual(kept, { other: { a: 1 }, meetUrl: 'https://meet.google.com/new-link-xyz' });
  // an unreadable settings file is never overwritten
  assert.throws(() => settingsWith('{ broken', 'https://meet.google.com/abc-defg-hij'));
  assert.throws(() => settingsWith('[1]', 'https://meet.google.com/abc-defg-hij'));
  assert.throws(() => settingsWith(null, 'meet.google.com/abc'));
});

test('a Google Meet address is found in a note with other words around it', () => {
  assert.equal(findMeetLink('Lien de réunion (toujours le même) :\nhttps://meet.google.com/abc-defg-hij\nMerci.'), 'https://meet.google.com/abc-defg-hij');
  assert.equal(findMeetLink('<https://meet.google.com/abc-defg-hij>, see you'), 'https://meet.google.com/abc-defg-hij');
  assert.equal(findMeetLink('no link here, only https://example.org/meet.google.com'), null);
  assert.equal(findMeetLink(''), null);
});

test('a month view is whole weeks that hold every day of the month once, in order', () => {
  for (const weekStart of [0, 1]) {
    for (let year = 2026; year <= 2028; year++) {
      for (let month = 0; month < 12; month++) {
        const weeks = monthWeeks(year, month, weekStart);
        const days = weeks.flat();
        assert.ok(weeks.length >= 4 && weeks.length <= 6);
        assert.ok(weeks.every((w) => w.length === 7));
        // brute force: walk day by day from the first cell
        const [y, m, d] = days[0].split('-').map(Number);
        days.forEach((key, i) => assert.equal(key, dayKey(new Date(y, m - 1, d + i, 12))));
        assert.equal(new Date(y, m - 1, d, 12).getDay(), weekStart);
        const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
        const inMonth = days.filter((k) => k.startsWith(prefix));
        assert.equal(inMonth.length, new Date(year, month + 1, 0).getDate());
        assert.ok(weeks[0].some((k) => k === `${prefix}01`) && weeks.at(-1).some((k) => k === inMonth.at(-1)));
      }
    }
  }
  assert.deepEqual(monthWeeks(2026, 1, 0).length, 4); // February 2026 starts on a Sunday: four whole weeks
});

test('a day and a time typed where the person is become one instant for everyone', () => {
  inZone('America/Port-au-Prince', () => {
    assert.equal(instantFromLocal('2026-12-03', '19:00'), '2026-12-04T00:00:00Z'); // UTC-5 in December
    assert.deepEqual(localFromInstant('2026-12-04T00:00:00Z'), { date: '2026-12-03', time: '19:00' });
  });
  inZone('America/Chicago', () => {
    assert.equal(instantFromLocal('2026-12-03', '18:00'), '2026-12-04T00:00:00Z'); // the same meeting, an hour earlier on the clock
    assert.equal(dayKey(new Date('2026-12-04T00:00:00Z')), '2026-12-03');
    // 14 March 2027, 02:30 does not exist in Chicago (clocks jump from 02:00 to 03:00)
    assert.equal(instantFromLocal('2027-03-14', '02:30'), null);
  });
  inZone('Europe/Paris', () => {
    assert.equal(dayKey(new Date('2026-12-04T00:00:00Z')), '2026-12-04');
    assert.deepEqual(localFromInstant('2026-12-04T00:00:00Z'), { date: '2026-12-04', time: '01:00' });
  });
  for (const zone of ['UTC', 'America/Port-au-Prince', 'Asia/Kolkata', 'Pacific/Auckland']) {
    inZone(zone, () => {
      const iso = instantFromLocal('2026-07-15', '09:45');
      assert.deepEqual(localFromInstant(iso), { date: '2026-07-15', time: '09:45' });
    });
  }
  assert.equal(instantFromLocal('2026-02-31', '10:00'), null);
  assert.equal(instantFromLocal('', '10:00'), null);
  assert.equal(instantFromLocal('2026-02-01', ''), null);
  assert.equal(endInstant('2026-12-31T23:30:00Z', 90), '2027-01-01T01:00:00Z');
});

test('each day lists meetings by time, then milestones, then what is due, then what starts', () => {
  inZone('UTC', () => {
    const tasks = [
      { id: 'a', start: '2026-12-01', due: '2026-12-03', milestone: false },
      { id: 'b', start: '2026-12-03', due: '2026-12-03', milestone: false },
      { id: 'c', start: null, due: '2026-12-03', milestone: true },
      { id: 'd', start: '2026-12-03', due: null, milestone: false },
      { id: 'e', start: 'not a date', due: '', milestone: false },
    ];
    const meetings = [
      { id: 'm2', start: '2026-12-03T19:00:00Z' },
      { id: 'm1', start: '2026-12-03T09:00:00Z' },
      { id: 'm0', start: null },
    ];
    const all = entriesByDay(tasks, meetings, { meetings: true, due: true, start: true });
    assert.deepEqual(all.get('2026-12-03').map((e) => `${e.kind}:${e.id}`), ['meeting:m1', 'meeting:m2', 'due:c', 'due:a', 'due:b', 'start:d']);
    assert.deepEqual(all.get('2026-12-01').map((e) => `${e.kind}:${e.id}`), ['start:a']);
    assert.equal([...all.values()].flat().filter((e) => e.id === 'b').length, 1); // starts and ends the same day: shown once
    assert.equal([...all.values()].flat().some((e) => e.id === 'e' || e.id === 'm0'), false);

    const dueOnly = entriesByDay(tasks, meetings, { meetings: false, due: true, start: false });
    assert.deepEqual([...dueOnly.keys()], ['2026-12-03']);
    assert.deepEqual(dueOnly.get('2026-12-03').map((e) => e.id), ['c', 'a', 'b']);
    const startOnly = entriesByDay(tasks, meetings, { meetings: false, due: false, start: true });
    assert.deepEqual(startOnly.get('2026-12-03').map((e) => e.id), ['b', 'd']);
  });
  // a meeting late in the evening in Haiti is on that evening's day there, whatever the UTC date
  inZone('America/Port-au-Prince', () => {
    const days = entriesByDay([], [{ id: 'm', start: '2026-12-04T01:00:00Z' }], { meetings: true, due: true, start: true });
    assert.deepEqual([...days.keys()], ['2026-12-03']);
  });
});

test('the Google Calendar link carries the time, the meeting link and the agenda', () => {
  const link = new URL(googleCalendarLink({ ...base, agenda: 'Budget & dates', files: ['https://example.org/a'] }, 'https://meet.google.com/abc-defg-hij', 'https://example.org/tracker/'));
  assert.equal(link.origin + link.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(link.searchParams.get('action'), 'TEMPLATE');
  assert.equal(link.searchParams.get('text'), 'Point hebdomadaire');
  assert.equal(link.searchParams.get('dates'), '20261204T010000Z/20261204T020000Z');
  assert.equal(link.searchParams.get('location'), 'https://meet.google.com/abc-defg-hij');
  assert.equal(link.searchParams.get('details'), 'Google Meet: https://meet.google.com/abc-defg-hij\n\nBudget & dates\n\nFichiers · Files:\n- https://example.org/a\n\nhttps://example.org/tracker/');
  // without a meeting link the event is still offered, with no place
  const bare = new URL(googleCalendarLink(base, null));
  assert.equal(bare.searchParams.get('location'), null);
  assert.equal(bare.searchParams.get('details'), null);
  // a very long agenda is cut so the address stays usable
  assert.ok(googleCalendarLink({ ...base, agenda: 'x'.repeat(5000) }, null).length < 2000);
});

// The documents the calendar sends must keep the fields the page reads.
test('the meeting queries ask for what the page shows', async () => {
  const Q = await import('../src/github/queries.ts');
  for (const field of ['label(name: $label)', 'labels: [$label]', 'settings: object(expression: $settings)', '... on Blob { text }', 'hasNextPage', 'stateReason', 'viewerDidAuthor', 'title', 'body']) {
    assert.ok(Q.MEETINGS.includes(field), `MEETINGS lost ${field}`);
  }
  assert.ok(Q.CREATE_MEETING.includes('labelIds: $labels'));
  assert.ok(Q.CANCEL_MEETING.includes('stateReason: NOT_PLANNED'));
  // a meeting must never be put on the board when it is created or changed, and changing one never touches its labels
  for (const doc of [Q.CREATE_MEETING, Q.UPDATE_MEETING, Q.CANCEL_MEETING]) assert.ok(!/projectIds|addProjectV2ItemById/.test(doc));
  assert.ok(!/labelIds/.test(Q.UPDATE_MEETING));
});

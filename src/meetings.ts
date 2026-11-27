// Meetings and the calendar. A meeting is its own GitHub issue, carrying the label below and
// a footer that holds its date, time and length. Like a request to Claude it is never added
// to the project board, so it is not a task on the map. The link of the video call is not
// here: it is read from a small settings file kept in the project's own repository.
// Plain functions with no browser dependency: the page, the scripts and `npm test` share them.

/** The label that makes an issue a meeting. Created once by `npm run meetings -- setup`. */
export const MEETING_LABEL = 'reunion';
export const MEETING_LABEL_COLOR = '1d4ed8';
export const MEETING_LABEL_DESCRIPTION = 'Réunion planifiée depuis le calendrier / Meeting scheduled from the calendar';

/** Where the project keeps what the page must not publish, such as the link of the video call. */
export const SETTINGS_PATH = '.tracker/settings.json';
export const SETTINGS_EXPRESSION = `HEAD:${SETTINGS_PATH}`;

const RULE = '\n\n---\n';
const FILES = '### Fichiers · Files';
const MARK = /<!--\s*tracker:meeting\s+start="([^"]*)"\s+minutes="(\d+)"\s*-->/;
const VISIBLE = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC · (\d+) min/;
const TITLE_PREFIX = '[Réunion] ';

export const MIN_MINUTES = 5;
export const MAX_MINUTES = 24 * 60;

export interface MeetingInput {
  title: string;
  /** The instant the meeting starts, in UTC: 2026-12-04T01:00:00Z. Each person sees it in their own time zone. */
  start: string;
  minutes: number;
  agenda: string;
  /** Related files, one per entry: a link, or a few words and a link. */
  files: string[];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** An instant written the one way the tracker stores it: UTC, to the second, with a Z. Null when it is not a date. */
export function isoInstant(value: string | Date): string | null {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** What is wrong with a meeting about to be saved, or null. */
export function meetingProblem(input: MeetingInput): 'title' | 'start' | 'minutes' | null {
  if (!input.title.trim()) return 'title';
  if (!isoInstant(input.start)) return 'start';
  if (!Number.isInteger(input.minutes) || input.minutes < MIN_MINUTES || input.minutes > MAX_MINUTES) return 'minutes';
  return null;
}

const cleanFiles = (files: string[]) => files.map((f) => f.replace(/\s+/g, ' ').trim()).filter(Boolean);

/** The issue title: marked as a meeting, so it is told apart from tasks in GitHub's own lists. */
export function meetingTitle(title: string): string {
  return `${TITLE_PREFIX}${title.replace(/\s+/g, ' ').trim()}`;
}

/** The meeting's name, from an issue title. A title changed by hand on GitHub is kept as it is. */
export function meetingName(issueTitle: string): string {
  const title = (issueTitle ?? '').trim();
  return /^\[(réunion|reunion|meeting)\]\s*/i.test(title) ? title.replace(/^\[[^\]]*\]\s*/, '') : title;
}

/**
 * The issue body for a meeting: the agenda, the related files, then a footer. The visible
 * line of the footer is for people reading the issue on GitHub; the comment after it is
 * what the tracker reads.
 */
export function meetingBody(input: MeetingInput): string {
  const start = isoInstant(input.start);
  if (!start) throw new Error('A meeting needs a date and a time.');
  const files = cleanFiles(input.files);
  const agenda = input.agenda.trim();
  const top = [agenda, files.length ? `${FILES}\n${files.map((f) => `- ${f}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
  return (
    `${top}${RULE}` +
    `Réunion · Meeting: ${start.slice(0, 10)} ${start.slice(11, 16)} UTC · ${input.minutes} min\n` +
    `<!-- tracker:meeting start="${start}" minutes="${input.minutes}" -->`
  );
}

/** What an issue body says about a meeting. A body edited by hand on GitHub is still read as far as possible. */
export function parseMeeting(body: string): { start: string | null; minutes: number; agenda: string; files: string[] } {
  const raw = body ?? '';
  const mark = MARK.exec(raw);
  const cut = raw.lastIndexOf(RULE);
  const footer = cut > -1 ? raw.slice(cut + RULE.length) : '';
  const seen = VISIBLE.exec(footer);
  const isFooter = cut > -1 && (MARK.test(footer) || !!seen);
  let top = (isFooter ? raw.slice(0, cut) : raw.replace(MARK, '')).trim();

  let start: string | null = null;
  let minutes = 60;
  if (mark && isoInstant(mark[1])) {
    start = isoInstant(mark[1]);
    minutes = Number(mark[2]);
  } else if (seen && isFooter) {
    start = isoInstant(`${seen[1]}T${seen[2]}:00Z`);
    minutes = Number(seen[3]);
  }
  if (!Number.isInteger(minutes) || minutes < 1) minutes = 60;

  let files: string[] = [];
  const at = top.lastIndexOf(FILES);
  if (at > -1 && (at === 0 || top[at - 1] === '\n')) {
    const lines = top.slice(at + FILES.length).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    // only a plain list is a file list; anything else under the heading stays part of the agenda
    if (lines.length > 0 && lines.every((l) => /^[-*]\s+/.test(l))) {
      files = lines.map((l) => l.replace(/^[-*]\s+/, ''));
      top = top.slice(0, at).trim();
    }
  }
  return { start, minutes, agenda: top, files };
}

/** True when an issue's labels make it a meeting rather than a task. */
export function hasMeetingLabel(labels: { name: string }[]): boolean {
  return labels.some((l) => l.name.toLowerCase() === MEETING_LABEL);
}

// ----- the link of the video call -----

/** A link the page may offer to open: https only, no spaces, nothing but an address. */
export function safeLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^https:\/\/[^\s<>"'`\\]+$/.test(text)) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** The video-call link in the project's settings file, or null when the file is missing, unreadable or has none. */
export function meetLinkFrom(settingsText: string | null | undefined): string | null {
  if (!settingsText) return null;
  try {
    const settings = JSON.parse(settingsText);
    return settings && typeof settings === 'object' ? safeLink(settings.meetUrl) : null;
  } catch {
    return null;
  }
}

/** The settings file with the video-call link set, keeping whatever else it already holds. */
export function settingsWith(settingsText: string | null | undefined, meetUrl: string): string {
  const link = safeLink(meetUrl);
  if (!link) throw new Error('The meeting link must be a complete https address.');
  let settings: Record<string, unknown> = {};
  if (settingsText && settingsText.trim()) {
    const parsed = JSON.parse(settingsText); // an unreadable file is not overwritten: the caller stops
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('The settings file is not a JSON object.');
    settings = parsed;
  }
  return `${JSON.stringify({ ...settings, meetUrl: link }, null, 2)}\n`;
}

/** The first Google Meet address in a text, for a link kept in a note with other words around it. */
export function findMeetLink(text: string): string | null {
  const found = /https:\/\/meet\.google\.com\/[a-z0-9][a-z0-9-]*/i.exec(text ?? '');
  return found ? safeLink(found[0]) : null;
}

export function isGoogleMeet(link: string): boolean {
  try {
    return new URL(link).hostname === 'meet.google.com';
  } catch {
    return false;
  }
}

// ----- dates -----

/** The calendar day of a moment, where the person is: 2026-12-03. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A day and a time typed where the person is, as the instant the tracker stores. */
export function instantFromLocal(date: string, time: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})/.exec(time);
  if (!d || !t) return null;
  const local = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  // 31 February and the like roll over to another day: refuse rather than move the meeting
  if (dayKey(local) !== date || local.getHours() !== Number(t[1])) return null;
  return isoInstant(local);
}

/** The day and time of an instant where the person is, for the form's two boxes. */
export function localFromInstant(iso: string): { date: string; time: string } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return { date: dayKey(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

export function endInstant(start: string, minutes: number): string {
  return isoInstant(new Date(new Date(start).getTime() + minutes * 60_000))!;
}

/**
 * The weeks a month view shows: whole weeks from the one holding the 1st to the one holding
 * the last day. `month` counts from 0; `weekStart` is 0 for Sunday, 1 for Monday.
 */
export function monthWeeks(year: number, month: number, weekStart: 0 | 1): string[][] {
  const first = new Date(year, month, 1);
  const back = (first.getDay() - weekStart + 7) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const weeks: string[][] = [];
  for (let i = 0; i < Math.ceil((back + days) / 7) * 7; i++) {
    if (i % 7 === 0) weeks.push([]);
    // midday, so a clock change during the night never lands on the wrong day
    weeks[weeks.length - 1].push(dayKey(new Date(year, month, 1 - back + i, 12)));
  }
  return weeks;
}

// ----- what goes on each day -----

export interface DatedTask {
  id: string;
  start: string | null;
  due: string | null;
  milestone: boolean;
}
export interface DatedMeeting {
  id: string;
  start: string | null;
}
export type DayEntry =
  | { kind: 'meeting'; id: string; at: string }
  | { kind: 'due' | 'start'; id: string; milestone: boolean };

const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * Everything dated, by day. On a day: meetings by time, then milestones, then tasks due,
 * then tasks starting. A task that starts and ends the same day is shown once, as due.
 */
export function entriesByDay(
  tasks: DatedTask[],
  meetings: DatedMeeting[],
  show: { meetings: boolean; due: boolean; start: boolean },
): Map<string, DayEntry[]> {
  const days = new Map<string, DayEntry[]>();
  const put = (day: string, entry: DayEntry) => days.set(day, [...(days.get(day) ?? []), entry]);
  if (show.meetings) {
    for (const m of [...meetings].sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''))) {
      if (!m.start || Number.isNaN(new Date(m.start).getTime())) continue;
      put(dayKey(new Date(m.start)), { kind: 'meeting', id: m.id, at: m.start });
    }
  }
  const dated = (kind: 'due' | 'start', milestone: boolean) => {
    for (const t of tasks) {
      if (t.milestone !== milestone) continue;
      const day = kind === 'due' ? t.due : t.start;
      if (!isDay(day)) continue;
      if (kind === 'start' && (t.start === t.due && show.due)) continue;
      put(day, { kind, id: t.id, milestone });
    }
  };
  if (show.due) dated('due', true);
  if (show.start) dated('start', true);
  if (show.due) dated('due', false);
  if (show.start) dated('start', false);
  return days;
}

// ----- "Add to Google Calendar" -----

const stamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/**
 * A link that opens Google Calendar with the event filled in, for the person to save in
 * their own calendar. Nothing is sent to Google until they open it and press Save there.
 */
export function googleCalendarLink(meeting: { title: string; start: string; minutes: number; agenda: string; files: string[] }, meetUrl: string | null, pageUrl?: string | null): string {
  const start = isoInstant(meeting.start);
  if (!start) throw new Error('This meeting has no date.');
  const agenda = meeting.agenda.length > 1200 ? `${meeting.agenda.slice(0, 1199).trimEnd()}…` : meeting.agenda;
  const details = [
    meetUrl ? `${isGoogleMeet(meetUrl) ? 'Google Meet' : 'Lien · Link'}: ${meetUrl}` : '',
    agenda,
    meeting.files.length ? `Fichiers · Files:\n${meeting.files.map((f) => `- ${f}`).join('\n')}` : '',
    pageUrl ?? '',
  ].filter(Boolean).join('\n\n');
  const q = new URLSearchParams({ action: 'TEMPLATE', text: meeting.title, dates: `${stamp(start)}/${stamp(endInstant(start, meeting.minutes))}` });
  if (details) q.set('details', details);
  if (meetUrl) q.set('location', meetUrl);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

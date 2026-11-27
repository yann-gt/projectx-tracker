// @mentions in a message box: finding the mention being typed, choosing who to offer,
// writing the chosen login into the text, and spotting mentions in a posted message.
// Plain functions with no browser dependency, so `npm test` can exercise them.
import type { Person } from './types.ts';

/** The mention under the caret: `start` is the position of the "@", `end` the end of the login typed so far. */
export interface MentionQuery {
  start: number;
  end: number;
  text: string;
}

// GitHub logins: letters, digits and single hyphens, 39 characters at most.
const LOGIN_CHAR = /[A-Za-z0-9-]/;
const MAX_LOGIN = 39;
// An "@" only starts a mention after a space or punctuation, never inside a word, an
// e-mail address or a path (name@host, @scope/package).
const GLUED = /[\p{L}\p{N}_.@/-]/u;

/** The mention being typed at `caret`, or null when the caret is not inside one. */
export function mentionAt(value: string, caret: number): MentionQuery | null {
  if (caret < 1 || caret > value.length) return null;
  let at = caret;
  while (at > 0 && LOGIN_CHAR.test(value[at - 1])) at--;
  if (at === 0 || value[at - 1] !== '@') return null;
  const start = at - 1;
  if (start > 0 && GLUED.test(value[start - 1])) return null;
  let end = caret;
  while (end < value.length && LOGIN_CHAR.test(value[end])) end++;
  if (end - at > MAX_LOGIN) return null;
  return { start, end, text: value.slice(at, caret) };
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/**
 * Who to offer for what has been typed after the "@". A login that starts with the text
 * comes first, then a name with a word starting with it, then anything containing it.
 * Accents and capitals are ignored. With nothing typed yet, the first people are offered.
 */
export function matchPeople(people: Person[], text: string, limit = 6): Person[] {
  const q = fold(text);
  const ranked: { p: Person; rank: number; i: number }[] = [];
  people.forEach((p, i) => {
    const login = fold(p.login);
    const name = fold(p.name ?? '');
    let rank = -1;
    if (!q) rank = 0;
    else if (login.startsWith(q)) rank = 0;
    else if (name.split(/[\s-]+/).some((w) => w.startsWith(q))) rank = 1;
    else if (login.includes(q)) rank = 2;
    else if (name.includes(q)) rank = 3;
    if (rank >= 0) ranked.push({ p, rank, i });
  });
  return ranked
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.p);
}

/** Replace the mention being typed with `@login` and say where the caret goes next. */
export function applyMention(value: string, q: MentionQuery, login: string): { value: string; caret: number } {
  const before = value.slice(0, q.start);
  const after = value.slice(q.end);
  const spaced = /^\s/.test(after);
  const inserted = `@${login}${spaced ? '' : ' '}`;
  return { value: before + inserted + after, caret: before.length + inserted.length + (spaced ? 1 : 0) };
}

/**
 * One list for the "@" menu from everywhere a person can come from (GitHub's own list for
 * the repository, the people who can own tasks, the task's owners, the people already in
 * the conversation). No one twice; the signed-in person last, since GitHub does not
 * notify you of your own mention.
 */
export function mergePeople(lists: (Person | null | undefined)[][], me?: string | null): Person[] {
  const seen = new Map<string, Person>();
  for (const list of lists) {
    for (const p of list) {
      if (!p?.login) continue;
      const key = p.login.toLowerCase();
      const had = seen.get(key);
      // keep the first entry, but fill in a name or picture a later list knows
      if (!had) seen.set(key, p);
      else if ((!had.name && p.name) || (!had.avatarUrl && p.avatarUrl)) {
        seen.set(key, { ...had, name: had.name || p.name, avatarUrl: had.avatarUrl || p.avatarUrl });
      }
    }
  }
  const mine = me?.toLowerCase();
  const all = [...seen.values()].sort((a, b) => a.login.localeCompare(b.login, 'en', { sensitivity: 'base' }));
  return [...all.filter((p) => p.login.toLowerCase() !== mine), ...all.filter((p) => p.login.toLowerCase() === mine)];
}

export type TextPart = string | { login: string };

/**
 * Cut a run of plain text into text and mentions of known people. `known` holds
 * lower-case logins; an "@word" that is nobody we know stays plain text.
 */
export function splitMentions(text: string, known: ReadonlySet<string>): TextPart[] {
  const parts: TextPart[] = [];
  const re = /@([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = m.index;
    const end = start + m[0].length;
    if (start > 0 && GLUED.test(text[start - 1])) continue;
    if (end < text.length && /[A-Za-z0-9_/]/.test(text[end])) continue;
    if (!known.has(m[1].toLowerCase())) continue;
    if (start > last) parts.push(text.slice(last, start));
    parts.push({ login: m[1] });
    last = end;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

// The forum features over GitHub Discussions: polls, reactions, a topic continued in a new
// one, decisions (the answer of a question-and-answer category), what a person has not read
// yet, a message made into a task, and search. Plain functions with no browser dependency:
// the page, the scripts and `npm test` share them.

/** The reactions the picker offers: a quick yes or no, and four more. GitHub has others; they are shown, not offered. */
export const PICKER = ['THUMBS_UP', 'THUMBS_DOWN', 'HOORAY', 'HEART', 'EYES', 'ROCKET'] as const;
export type ReactionKind = 'THUMBS_UP' | 'THUMBS_DOWN' | 'LAUGH' | 'HOORAY' | 'CONFUSED' | 'HEART' | 'ROCKET' | 'EYES';

export const REACTION_EMOJI: Record<ReactionKind, string> = {
  THUMBS_UP: '👍',
  THUMBS_DOWN: '👎',
  LAUGH: '😄',
  HOORAY: '🎉',
  CONFUSED: '😕',
  HEART: '❤️',
  ROCKET: '🚀',
  EYES: '👀',
};

export interface ReactionCount {
  content: ReactionKind;
  count: number;
  mine: boolean; // the signed-in person reacted this way
}

const KINDS = new Set(Object.keys(REACTION_EMOJI));

/** GitHub's reaction groups as shown: only the kinds someone used, in GitHub's order. Unknown kinds are left out. */
export function reactionsFrom(groups: unknown): ReactionCount[] {
  if (!Array.isArray(groups)) return [];
  return groups
    .filter((g) => g && KINDS.has(g.content))
    .map((g) => ({ content: g.content as ReactionKind, count: Math.max(0, Number(g.reactors?.totalCount ?? g.count ?? 0) || 0), mine: !!(g.viewerHasReacted ?? g.mine) }))
    .filter((g) => g.count > 0 || g.mine);
}

/**
 * The person's own reaction of one kind switched on or off, as the page shows it right
 * away. Returns the new groups and whether the reaction is now added (true) or taken back.
 */
export function toggleReaction(groups: ReactionCount[], content: ReactionKind): { groups: ReactionCount[]; added: boolean } {
  const had = groups.find((g) => g.content === content);
  if (had?.mine) {
    const next = groups.map((g) => (g.content === content ? { ...g, count: Math.max(0, g.count - 1), mine: false } : g)).filter((g) => g.count > 0);
    return { groups: next, added: false };
  }
  if (had) return { groups: groups.map((g) => (g.content === content ? { ...g, count: g.count + 1, mine: true } : g)), added: true };
  return { groups: [...groups, { content, count: 1, mine: true }], added: true };
}

// ----- polls -----

export interface PollOption {
  id: string;
  option: string;
  votes: number;
  mine: boolean; // the signed-in person voted for this one
}

export interface Poll {
  id: string;
  question: string;
  total: number;
  canVote: boolean;
  voted: boolean;
  options: PollOption[];
}

/** A poll as GitHub sends it (`poll { … options { nodes } }`), or null when the topic has none. */
export function pollFrom(p: any): Poll | null {
  if (!p?.id) return null;
  const options: PollOption[] = (p.options?.nodes ?? [])
    .filter(Boolean)
    .map((o: any) => ({ id: o.id, option: String(o.option ?? ''), votes: Number(o.totalVoteCount ?? 0) || 0, mine: !!o.viewerHasVoted }));
  return {
    id: p.id,
    question: String(p.question ?? ''),
    total: Number(p.totalVoteCount ?? 0) || 0,
    canVote: !!p.viewerCanVote,
    voted: !!p.viewerHasVoted || options.some((o) => o.mine),
    options,
  };
}

/** The poll as it is once the person voted for one option, shown before GitHub answers. */
export function withVote(poll: Poll, optionId: string): Poll {
  if (poll.voted || !poll.options.some((o) => o.id === optionId)) return poll;
  return {
    ...poll,
    voted: true,
    total: poll.total + 1,
    options: poll.options.map((o) => (o.id === optionId ? { ...o, votes: o.votes + 1, mine: true } : o)),
  };
}

/** The share of the votes an option has, 0 to 100, whole. */
export function share(votes: number, total: number): number {
  return total > 0 ? Math.round((votes / total) * 100) : 0;
}

/**
 * The category polls are started in on GitHub: one whose slug or name says so (in English
 * or French), or null. Polls are made on github.com, never through the API.
 */
export function pollCategory<C extends { slug: string; name: string }>(categories: C[]): C | null {
  return categories.find((c) => /^(polls?|sondages?)$/i.test(c.slug.trim())) ?? categories.find((c) => /\b(polls?|sondages?)\b/i.test(c.name)) ?? null;
}

/** Where a new poll is started on GitHub, in that category. */
export function newPollUrl(repo: string, slug: string): string {
  return `https://github.com/${repo}/discussions/new?category=${encodeURIComponent(slug)}`;
}

// ----- a message continued in a new topic -----

const BRANCH_OF = /^<!-- tracker-branch-of: ([1-9]\d*)\/([1-9]\d*) -->$/;
const BRANCH_TO = /^<!-- tracker-branch-to: ([1-9]\d*) -->$/;

const lines = (body: string) => String(body ?? '').split(/\r?\n/).map((l) => l.trim());

/** Where a topic was continued from: the topic's number and the message's database id, from the hidden marker. */
export function branchOf(body: string): { topic: number; comment: number } | null {
  for (const l of lines(body)) {
    const m = BRANCH_OF.exec(l);
    if (m) return { topic: Number(m[1]), comment: Number(m[2]) };
  }
  return null;
}

/** The topic a message was continued in, from the hidden marker of the note posted under it. */
export function branchTo(body: string): number | null {
  for (const l of lines(body)) {
    const m = BRANCH_TO.exec(l);
    if (m) return Number(m[1]);
  }
  return null;
}

/** A message quoted in Markdown: each line behind "> ". */
export function quote(text: string): string {
  return String(text ?? '')
    .trim()
    .split(/\r?\n/)
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n');
}

/** A title to start from: the message's first line of words, cut at a word under the limit. */
export function titleFrom(text: string, limit = 80): string {
  const first = String(text ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^[>#\-*\s]+/, '').replace(/[*_`~[\]]/g, '').trim())
    .find(Boolean) ?? '';
  if (first.length <= limit) return first;
  const cut = first.slice(0, limit);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit / 2 ? cut.slice(0, space) : cut).trim()}…`;
}

/** The opening text of a topic continued from a message: the quote, a link back, the hidden marker last. */
export function branchBody(input: { text: string; url: string; topic: number; comment: number; from: string }): string {
  return `${quote(input.text)}\n\n${input.from} [#${input.topic}](${input.url})\n\n<!-- tracker-branch-of: ${input.topic}/${input.comment} -->`;
}

/** The note posted under the message, pointing at the new topic, with its hidden marker. */
export function branchNote(newNumber: number): string {
  return `→ Continued in #${newNumber}\n\n<!-- tracker-branch-to: ${newNumber} -->`;
}

/** Where a message of a topic is on GitHub, from the topic's address and the message's database id. */
export function messageUrl(topicUrl: string, comment: number): string {
  return `${topicUrl}#discussioncomment-${comment}`;
}

// ----- a message made into a task -----

/** The text of a task made from a message: the quote and a link back to it. */
export function taskBody(input: { text: string; url: string; from: string }): string {
  return `${quote(input.text)}\n\n${input.from} ${input.url}`;
}

/** The note posted under the message once the task exists. */
export function taskNote(number: number): string {
  return `→ Task #${number}`;
}

// ----- what has not been read -----

/**
 * When each topic was last opened, per person and per browser. `since` is when the person
 * first used the discussion in this browser: a topic never opened counts as unread only when
 * it moved after that, so a first visit does not light up every old topic.
 */
export interface ReadState {
  since: string;
  seen: Record<string, string>;
}

const later = (a: string, b: string) => (a > b ? a : b);

/** The stored state, or a fresh one starting `now` when there is none or it cannot be read. */
export function readState(raw: string | null | undefined, now: string): ReadState {
  try {
    const v = JSON.parse(String(raw ?? ''));
    if (v && typeof v.since === 'string' && v.seen && typeof v.seen === 'object') {
      const seen: Record<string, string> = {};
      for (const [k, t] of Object.entries(v.seen)) if (typeof t === 'string') seen[k] = t;
      return { since: v.since, seen };
    }
  } catch {
    /* a fresh start */
  }
  return { since: now, seen: {} };
}

/** A topic moved since the person last opened it (or, never opened, since they started). */
export function isUnread(state: ReadState, topic: { id: string; updatedAt: string }): boolean {
  return topic.updatedAt > (state.seen[topic.id] ?? state.since);
}

/** The topics marked as read: each at `now`, or at its latest activity when that is later (a clock behind GitHub's). */
export function markRead(state: ReadState, topics: { id: string; updatedAt: string }[], now: string): ReadState {
  const seen = { ...state.seen };
  for (const t of topics) seen[t.id] = later(later(now, t.updatedAt), seen[t.id] ?? '');
  return { ...state, seen };
}

/** How many topics are unread, in all and per category, among the topics known (each counted once). */
export function unreadCounts(state: ReadState, topics: { id: string; updatedAt: string; categoryId: string | null }[]) {
  const byCategory = new Map<string, number>();
  const counted = new Set<string>();
  let all = 0;
  for (const t of topics) {
    if (counted.has(t.id) || !isUnread(state, t)) continue;
    counted.add(t.id);
    all++;
    if (t.categoryId) byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + 1);
  }
  return { all, byCategory };
}

/** Topics from two readings, each once, the latest reading of each kept. */
export function mergeKnown<T extends { id: string; updatedAt: string }>(...lists: T[][]): T[] {
  const m = new Map<string, T>();
  for (const list of lists) for (const t of list) {
    const had = m.get(t.id);
    if (!had || t.updatedAt >= had.updatedAt) m.set(t.id, t);
  }
  return [...m.values()];
}

/** The storage key of one person's read state. */
export function readKey(login: string): string {
  return `pxh.read.${login.toLowerCase()}`;
}

// ----- search -----

/**
 * GitHub's search words for one repository's discussions. Anything that looks like a search
 * qualifier (`repo:`, `org:`, `is:`…) is dropped, so a search never leaves the repository.
 */
export function searchQuery(repo: string, words: string): string | null {
  const kept = String(words ?? '')
    .replace(/["\\]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !w.includes(':'))
    .join(' ')
    .trim();
  return kept ? `repo:${repo} ${kept}` : null;
}

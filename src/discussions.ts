// The group discussion: topics the team talks over, apart from any one task. A topic is a
// GitHub Discussion in the project's own repository, sorted into GitHub's categories; its
// comments are the messages, and a comment's replies sit under it. Nothing is stored
// anywhere else. Plain functions with no browser dependency: the page, the scripts and
// `npm test` share them.

export const MAX_TITLE = 200;

export interface TopicInput {
  categoryId: string;
  title: string;
  body: string;
}

/** What is wrong with a topic about to be posted, or null. GitHub wants all three. */
export function topicProblem(input: TopicInput): 'category' | 'title' | 'body' | null {
  if (!input.categoryId) return 'category';
  const title = input.title.replace(/\s+/g, ' ').trim();
  if (!title || title.length > MAX_TITLE) return 'title';
  if (!input.body.trim()) return 'body';
  return null;
}

/** A topic title on one line, as it is sent to GitHub. */
export function topicTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim();
}

/** Where a repository's discussions are on GitHub. */
export function forumUrl(repo: string): string {
  return `https://github.com/${repo}/discussions`;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * The emoji of a category as plain text. GitHub gives it wrapped in markup
 * (`<div><g-emoji …>💬</g-emoji></div>`); only the character is kept, so nothing GitHub
 * sends is ever put in the page as markup. A custom picture has no text: the result is ''.
 */
export function emojiText(html: string | null | undefined): string {
  const text = String(html ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all)
    .trim();
  // a short run of characters with no letter in it: anything else is not an emoji
  return [...text].length <= 8 && !/\p{L}/u.test(text) ? text : '';
}

/**
 * The newest page of a topic's messages put on top of what is already shown, oldest first:
 * an edited message is replaced, a new one joins, one deleted on GitHub goes, and earlier
 * pages already shown stay where they are.
 */
export function withLatestPage<M extends { id: string; createdAt: string }>(shown: M[] | null, page: M[]): M[] {
  if (!shown || page.length === 0) return page;
  const oldest = page[0].createdAt;
  const fresh = new Set(page.map((m) => m.id));
  return [...shown.filter((m) => m.createdAt < oldest && !fresh.has(m.id)), ...page];
}

/**
 * The first page of topics, latest activity first, put on top of the topics already shown.
 * A topic that moved up is not shown twice; one deleted on GitHub goes; the further pages
 * already brought by "show more" stay. `complete` says the page holds every topic there is.
 */
export function withLatestTopics<T extends { id: string; updatedAt: string }>(shown: T[] | null, page: T[], complete = false): T[] {
  if (!shown || complete || page.length === 0) return page;
  const oldest = page[page.length - 1].updatedAt;
  const fresh = new Set(page.map((t) => t.id));
  return [...page, ...shown.filter((t) => t.updatedAt < oldest && !fresh.has(t.id))];
}

/** More topics, brought by "show more", added under the ones shown. No topic twice. */
export function withMoreTopics<T extends { id: string }>(shown: T[], more: T[]): T[] {
  const have = new Set(shown.map((t) => t.id));
  return [...shown, ...more.filter((t) => !have.has(t.id))];
}

/** Every message of a thread as shown: the messages and the replies under them. */
export function countMessages(messages: { replies: unknown[] }[]): number {
  return messages.reduce((n, m) => n + 1 + m.replies.length, 0);
}

/**
 * The category a new topic starts in: the one being looked at when topics can be posted
 * there, otherwise the one called "General" (in either language), otherwise the first.
 */
export function startCategory<C extends { id: string; name: string; canPost: boolean }>(categories: C[], lookingAt: string | null): string {
  const open = categories.filter((c) => c.canPost);
  const here = open.find((c) => c.id === lookingAt);
  const general = open.find((c) => /^g[ée]n[ée]ral/i.test(c.name.trim()));
  return (here ?? general ?? open[0])?.id ?? '';
}

// ----- changing what was written -----

// A line the page wrote itself and never shows: `<!-- tracker-…: … -->` (where a topic was
// continued from, where a message was continued in).
const HIDDEN_LINE = /^<!--\s*tracker-[a-z-]+:[^>]*-->$/;

/**
 * A text as its author edits it, and the hidden lines the page put at its end. The hidden
 * lines are kept aside while the text is edited, so an edit cannot lose them by accident.
 */
export function splitHidden(body: string): { text: string; hidden: string } {
  const lines = String(body ?? '').replace(/\r\n?/g, '\n').split('\n');
  const hidden: string[] = [];
  while (lines.length) {
    const last = lines[lines.length - 1].trim();
    if (last && !HIDDEN_LINE.test(last)) break;
    lines.pop();
    if (last) hidden.unshift(last);
  }
  return { text: lines.join('\n').trim(), hidden: hidden.join('\n') };
}

/** An edited text with its hidden lines back at the end, as it is sent to GitHub. */
export function joinHidden(text: string, hidden: string): string {
  const shown = String(text ?? '').trim();
  return hidden ? `${shown}\n\n${hidden}` : shown;
}

/**
 * The text to send to GitHub for a message that was edited, or null when there is nothing
 * to save: the text is empty, or it is what the message already says.
 */
export function messageEdit(before: string, text: string): string | null {
  const was = splitHidden(before);
  const now = String(text ?? '').trim();
  if (!now || now === was.text) return null;
  return joinHidden(now, was.hidden);
}

/** What an edit changes on a topic: its title, the text that starts it, or both. */
export interface TopicEdit {
  title?: string;
  body?: string;
}

/** What is wrong with a topic's edited title or text, or null. GitHub wants both. */
export function topicEditProblem(title: string, text: string): 'title' | 'body' | null {
  const one = topicTitle(title);
  if (!one || one.length > MAX_TITLE) return 'title';
  if (!String(text ?? '').trim()) return 'body';
  return null;
}

/**
 * What to send to GitHub for a topic that was edited: only what changed. Null when nothing
 * did, or when the title or the text is not valid.
 */
export function topicEdit(before: { title: string; body: string }, title: string, text: string): TopicEdit | null {
  if (topicEditProblem(title, text)) return null;
  const change: TopicEdit = {};
  const one = topicTitle(title);
  if (one !== before.title) change.title = one;
  const body = messageEdit(before.body, text);
  if (body !== null) change.body = body;
  return change.title === undefined && change.body === undefined ? null : change;
}

/**
 * A thread with one message or one reply replaced by what GitHub saved. The replies under a
 * message, and whatever else the thread knows about it, stay as they are.
 */
export function withEdited<C extends { id: string }, M extends C & { replies: C[] }>(messages: M[], saved: C): M[] {
  return messages.map((m) => {
    if (m.id === saved.id) return { ...m, ...saved };
    if (!m.replies.some((r) => r.id === saved.id)) return m;
    return { ...m, replies: m.replies.map((r) => (r.id === saved.id ? { ...r, ...saved } : r)) };
  });
}

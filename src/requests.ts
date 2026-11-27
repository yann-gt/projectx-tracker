// Requests to Claude: a message a teammate writes on a task for Claude to analyse.
// Each one is its own GitHub issue, carrying the label below and a footer that points at
// its task. It is never added to the project board, so it is not a task on the map.
// Plain functions with no browser dependency: the page, the scripts and `npm test` share them.

/** The label that makes an issue a request to Claude. Created once by `npm run requests -- setup`. */
export const REQUEST_LABEL = 'demande-claude';
export const REQUEST_LABEL_COLOR = 'c2410c';
export const REQUEST_LABEL_DESCRIPTION = 'Demande adressée à Claude depuis une tâche / Request to Claude written on a task';

const RULE = '\n\n---\n';
const MARK = /<!--\s*tracker:claude-request\s+task="([^"]*)"\s+number="(\d+)"\s*-->/;

export interface RequestTask {
  id: string;
  number: number;
  title: string;
}

/**
 * The issue body for a request: what the person wrote, then a footer. The "#12" in the
 * footer is what makes GitHub show the request on the task's own page; the comment after
 * it is what the tracker reads, so the link survives a change of wording.
 */
export function requestBody(task: RequestTask, text: string): string {
  return (
    `${text.trim()}${RULE}` +
    `Demande à Claude sur la tâche #${task.number} · Request to Claude about task #${task.number}\n` +
    `<!-- tracker:claude-request task="${task.id}" number="${task.number}" -->`
  );
}

/** A short issue title: where it comes from and how it starts. */
export function requestTitle(task: RequestTask, text: string): string {
  const first = text.trim().split(/\r?\n/)[0].replace(/\s+/g, ' ').trim();
  const start = first.length > 70 ? `${first.slice(0, 69).trimEnd()}…` : first;
  return `[Claude] #${task.number} ${start}`;
}

/** What a request says and which task it is about. A body edited by hand on GitHub is still read as far as possible. */
export function parseRequest(body: string): { text: string; taskId: string | null; taskNumber: number | null } {
  const raw = body ?? '';
  const mark = MARK.exec(raw);
  const cut = raw.lastIndexOf(RULE);
  const footer = cut > -1 ? raw.slice(cut + RULE.length) : '';
  const isFooter = cut > -1 && (MARK.test(footer) || /#\d+/.test(footer));
  const text = (isFooter ? raw.slice(0, cut) : raw.replace(MARK, '')).trim();
  const loose = /#(\d+)/.exec(footer);
  return {
    text,
    taskId: mark ? mark[1] || null : null,
    taskNumber: mark ? Number(mark[2]) : loose && isFooter ? Number(loose[1]) : null,
  };
}

/** Whether a request is about this task: by the task's GitHub ID, or by its number when the ID was lost. */
export function isAbout(request: { taskId: string | null; taskNumber: number | null }, task: { id: string; number: number }): boolean {
  if (request.taskId) return request.taskId === task.id;
  return request.taskNumber === task.number;
}

/** True when an issue's labels make it a request rather than a task. */
export function hasRequestLabel(labels: { name: string }[]): boolean {
  return labels.some((l) => l.name.toLowerCase() === REQUEST_LABEL);
}

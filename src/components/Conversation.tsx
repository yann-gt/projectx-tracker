import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { formatWhen, type Lang, type T } from '../i18n.ts';
import { mergePeople, splitMentions } from '../mentions.ts';
import type { Comment, CommentPage, Person, Task } from '../types.ts';
import { Avatar } from './bits.tsx';
import { MentionBox } from './MentionBox.tsx';

const REFRESH_MS = 30_000;

// A message being written survives closing the panel or looking at another task.
// It lives in memory only: reloading the page clears it.
const drafts = new Map<string, string>();

interface Props {
  task: Task;
  /** Shown or not: the thread keeps its place, and keeps refreshing, behind the other tab. */
  hidden: boolean;
  me: Person | null;
  /** People already known for the task's repository; GitHub's own list is added to them. */
  people: Person[];
  /** Pick up other people's messages without a reload. Off in the demo, where nobody else writes. */
  live: boolean;
  lang: Lang;
  t: T;
  load: (task: Task, earlier?: string | null) => Promise<CommentPage>;
  loadMentionable: (task: Task) => Promise<Person[]>;
  send: (task: Task, body: string) => Promise<Comment>;
  /** Told whenever the number of messages on the task is known to have changed. */
  onTotal: (task: Task, total: number) => void;
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Markdown to safe HTML, with links opening in a new tab and mentions of known people marked. */
export function renderMessage(body: string, known: ReadonlySet<string>, me: string | null): string {
  const box = document.createElement('template');
  box.innerHTML = DOMPurify.sanitize(marked.parse(body, { gfm: true, breaks: true, async: false }) as string);
  for (const a of box.content.querySelectorAll('a[href]')) {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noreferrer');
  }
  const walker = document.createTreeWalker(box.content, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeValue?.includes('@') && !n.parentElement?.closest('code, pre, a')) found.push(n as Text);
  }
  for (const node of found) {
    const parts = splitMentions(node.data, known);
    if (!parts.some((p) => typeof p !== 'string')) continue;
    const piece = document.createDocumentFragment();
    for (const p of parts) {
      if (typeof p === 'string') {
        piece.append(p);
      } else {
        const tag = document.createElement('span');
        tag.className = me && p.login.toLowerCase() === me ? 'mention mention--me' : 'mention';
        tag.textContent = `@${p.login}`;
        piece.append(tag);
      }
    }
    node.replaceWith(piece);
  }
  return box.innerHTML;
}

function Message({ c, known, me, lang, t }: { c: Comment; known: ReadonlySet<string>; me: string | null; lang: Lang; t: T }) {
  const body = useMemo(() => renderMessage(c.body, known, me), [c.body, known, me]);
  const when = <time dateTime={c.createdAt}>{formatWhen(c.createdAt, lang)}</time>;
  return (
    <li className={c.mine ? 'msg msg--mine' : 'msg'}>
      <div className="msg__who">
        {c.author && <Avatar person={c.author} size={20} />}
        <b>{c.author?.login ?? '—'}</b>
        {c.mine && <span className="msg__you">{t('convYou')}</span>}
        {c.url ? (
          <a href={c.url} target="_blank" rel="noreferrer" title={t('convOpenMessage')}>
            {when}
          </a>
        ) : (
          when
        )}
      </div>
      <div className="prose" dangerouslySetInnerHTML={{ __html: body }} />
    </li>
  );
}

/** Put the newest page on top of what is already shown: edits replace, new messages join, deleted ones go. */
function withLatest(shown: Comment[] | null, page: CommentPage): Comment[] {
  if (!shown || page.comments.length === 0) return page.comments;
  const oldest = page.comments[0].createdAt;
  const fresh = new Set(page.comments.map((c) => c.id));
  return [...shown.filter((c) => c.createdAt < oldest && !fresh.has(c.id)), ...page.comments];
}

export function Conversation({ task, hidden, me, people, live, lang, t, load, loadMentionable, send, onTotal }: Props) {
  const [thread, setThread] = useState<Comment[] | null>(null);
  const [total, setTotal] = useState(task.commentCount);
  const [earlier, setEarlier] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [mentionable, setMentionable] = useState<Person[]>([]);

  const [draft, setDraftState] = useState(() => drafts.get(task.id) ?? '');
  // Counts the changes made here, so an answer that left GitHub before one of them is not shown over it.
  const changes = useRef(0);
  const alive = useRef(true);
  const lastLoad = useRef(0);
  const inFlight = useRef(false);
  const first = useRef(true);

  const setDraft = (value: string) => {
    setDraftState(value);
    if (value) drafts.set(task.id, value);
    else drafts.delete(task.id);
  };

  // The newest functions and task from the panel, without restarting the timer below each time it redraws.
  const now = useRef({ task, load, onTotal });
  now.current = { task, load, onTotal };

  const refresh = useCallback(async (quiet: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const seen = changes.current;
    try {
      const page = await now.current.load(now.current.task);
      if (!alive.current || seen !== changes.current) return;
      lastLoad.current = Date.now();
      // Only the first page says where "earlier" starts; later refreshes sit on top of what is shown.
      if (first.current) setEarlier(page.earlier);
      first.current = false;
      setThread((shown) => withLatest(shown, page));
      setTotal(page.total);
      setLoadError(null);
    } catch (e) {
      // A missed background refresh is not worth a message: the next one will do.
      if (alive.current && !quiet) setLoadError(text(e));
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh(false);
    loadMentionable(task).then(
      (list) => alive.current && setMentionable(list),
      () => {
        /* the menu still offers the people the page already knows */
      },
    );
    return () => {
      alive.current = false;
    };
    // The panel mounts this component afresh for each task, so this runs once per task opened.
  }, []);

  useEffect(() => {
    if (!live) return;
    const tick = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current >= REFRESH_MS - 1000) refresh(true);
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [live, refresh]);

  const loaded = thread !== null;
  useEffect(() => {
    if (loaded) now.current.onTotal(now.current.task, total);
  }, [loaded, total]);

  const showEarlier = async () => {
    if (!earlier || busy) return;
    setBusy(true);
    try {
      const page = await load(task, earlier);
      if (!alive.current) return;
      setThread((shown) => {
        const have = new Set((shown ?? []).map((c) => c.id));
        return [...page.comments.filter((c) => !have.has(c.id)), ...(shown ?? [])];
      });
      setEarlier(page.earlier);
      setTotal(page.total);
      setLoadError(null);
    } catch (e) {
      if (alive.current) setLoadError(text(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const submit = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setSendError(null);
    try {
      const c = await send(task, body);
      changes.current++;
      if (!alive.current) return;
      setThread((shown) => [...(shown ?? []).filter((x) => x.id !== c.id), c]);
      setTotal((n) => n + 1);
      setDraft('');
    } catch (e) {
      if (alive.current) setSendError(text(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  // ----- @mentions -----
  const meLogin = me?.login.toLowerCase() ?? null;
  const candidates = useMemo(
    () => mergePeople([mentionable, people, task.assignees, (thread ?? []).map((c) => c.author)], me?.login),
    [mentionable, people, task.assignees, thread, me?.login],
  );
  const known = useMemo(() => new Set(candidates.map((p) => p.login.toLowerCase())), [candidates]);

  const listId = `mention-list-${task.number}`;
  const notShown = earlier ? Math.max(0, total - (thread?.length ?? 0)) : 0;

  return (
    <div className="conv" hidden={hidden} role="tabpanel" id="panel-talk" aria-labelledby="tab-talk">
      {thread === null && !loadError && <p className="muted">{t('loading')}</p>}
      {loadError && (
        <p className="problem" role="alert">
          {t('convLoadFailed')} {loadError}{' '}
          <button className="btn" onClick={() => refresh(false)}>
            {t('convRetry')}
          </button>
        </p>
      )}
      {thread !== null && thread.length === 0 && !loadError && <p className="muted">{t('convEmpty')}</p>}
      {earlier && (
        <button className="btn conv__earlier" disabled={busy} onClick={showEarlier}>
          {t('convEarlier', notShown)}
        </button>
      )}
      <ul className="conv__thread" aria-live="polite">
        {(thread ?? []).map((c) => (
          <Message key={c.id} c={c} known={known} me={meLogin} lang={lang} t={t} />
        ))}
      </ul>

      <form
        className="conv__box"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <MentionBox
          value={draft}
          onChange={setDraft}
          people={candidates}
          listId={listId}
          listLabel={t('convMentionList')}
          placeholder={t('convPlaceholder')}
          onSubmit={submit}
        />
        <div className="conv__foot">
          <span className="muted">{t(live ? 'convHint' : 'convHintDemo')}</span>
          <button className="btn btn--primary" disabled={busy || !draft.trim()}>
            {t('convSend')}
          </button>
        </div>
      </form>
      {sendError && (
        <p className="problem" role="alert">
          {t('convSendFailed')} {sendError}
        </p>
      )}
    </div>
  );
}

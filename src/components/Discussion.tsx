import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MAX_TITLE, forumUrl, startCategory, topicProblem, withLatestPage, withLatestTopics, withMoreTopics, type TopicInput } from '../discussions.ts';
import { formatWhen, type Lang, type T } from '../i18n.ts';
import { mergePeople } from '../mentions.ts';
import type { Comment, Forum, ForumCategory, Person, ProjectData, Topic, TopicMessage, TopicPage } from '../types.ts';
import { renderMessage } from './Conversation.tsx';
import { Dialog } from './Meetings.tsx';
import { MentionBox } from './MentionBox.tsx';
import { Avatar } from './bits.tsx';

const REFRESH_MS = 30_000;

// The category being looked at and the topic that is open stay as they were when coming back
// from the map or the calendar. A message being written survives looking at another topic.
// All of it lives in memory only: reloading the page clears it.
const last = new Map<string, { category: string | null; open: Topic | null }>();
const drafts = new Map<string, string>();

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const byActivity = (a: Topic, b: Topic) => b.updatedAt.localeCompare(a.updatedAt);

interface Props {
  project: ProjectData;
  me: Person | null;
  /** People the page already knows; GitHub's own list for the repository is added to them. */
  people: Person[];
  demo: boolean;
  lang: Lang;
  t: T;
  /** Goes up each time the board is refreshed: the discussion is then read again from GitHub. */
  stamp: number;
  load: (categoryId: string | null, after?: string | null) => Promise<Forum>;
  loadTopic: (topic: Topic, earlier?: string | null) => Promise<TopicPage>;
  loadMentionable: (where: { repo: string }) => Promise<Person[]>;
  create: (input: TopicInput) => Promise<Topic>;
  send: (topic: Topic, body: string, replyTo: string | null) => Promise<Comment>;
}

function CategoryName({ c }: { c: ForumCategory }) {
  return (
    <>
      {c.emoji && (
        <span className="forum__emoji" aria-hidden="true">
          {c.emoji}
        </span>
      )}
      {c.name}
    </>
  );
}

/** Who wrote something and when, then what they wrote. */
function Post({ c, known, me, lang, t, tag, children }: { c: Comment | Topic; known: ReadonlySet<string>; me: string | null; lang: Lang; t: T; tag?: ReactNode; children?: ReactNode }) {
  const body = useMemo(() => renderMessage(c.body, known, me), [c.body, known, me]);
  const when = <time dateTime={c.createdAt}>{formatWhen(c.createdAt, lang)}</time>;
  return (
    <>
      <div className="msg__who">
        {c.author && <Avatar person={c.author} size={20} />}
        <b>{c.author?.login ?? '—'}</b>
        {c.mine && <span className="msg__you">{t('convYou')}</span>}
        {tag}
        {c.url ? (
          <a href={c.url} target="_blank" rel="noreferrer" title={t('convOpenMessage')}>
            {when}
          </a>
        ) : (
          when
        )}
      </div>
      <div className="prose" dangerouslySetInnerHTML={{ __html: body }} />
      {children}
    </>
  );
}

interface ThreadProps {
  topic: Topic;
  category: ForumCategory | null;
  me: Person | null;
  people: Person[];
  live: boolean;
  lang: Lang;
  t: T;
  stamp: number;
  load: (topic: Topic, earlier?: string | null) => Promise<TopicPage>;
  send: (topic: Topic, body: string, replyTo: string | null) => Promise<Comment>;
  /** Told whenever the topic is known to have changed: a new title, another message. */
  onTopic: (topic: Topic) => void;
  onClose: () => void;
}

/** One topic: what was written to start it, the messages and their replies, and the box to write one. */
function Thread({ topic, category, me, people, live, lang, t, stamp, load, send, onTopic, onClose }: ThreadProps) {
  const [messages, setMessages] = useState<TopicMessage[] | null>(null);
  const [total, setTotal] = useState(topic.answers);
  const [earlier, setEarlier] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [draft, setDraftState] = useState(() => drafts.get(topic.id) ?? '');
  const pane = useRef<HTMLElement>(null);
  // Counts the changes made here, so an answer that left GitHub before one of them is not shown over it.
  const changes = useRef(0);
  const alive = useRef(true);
  const lastLoad = useRef(0);
  const inFlight = useRef(false);
  const first = useRef(true);

  const setDraft = (value: string) => {
    setDraftState(value);
    if (value) drafts.set(topic.id, value);
    else drafts.delete(topic.id);
  };

  // The newest functions and topic from the view, without restarting the timer below each time it redraws.
  const now = useRef({ topic, load, onTopic });
  now.current = { topic, load, onTopic };

  const refresh = useCallback(async (quiet: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const seen = changes.current;
    try {
      const page = await now.current.load(now.current.topic);
      if (!alive.current || seen !== changes.current) return;
      lastLoad.current = Date.now();
      // Only the first page says where "earlier" starts; later refreshes sit on top of what is shown.
      if (first.current) setEarlier(page.earlier);
      first.current = false;
      setMessages((shown) => withLatestPage(shown, page.messages));
      setTotal(page.total);
      setLoadError(null);
      now.current.onTopic(page.topic);
    } catch (e) {
      // A missed background refresh is not worth a message: the next one will do.
      if (alive.current && !quiet) setLoadError(text(e));
    } finally {
      inFlight.current = false;
    }
  }, []);

  const seenStamp = useRef(stamp);
  useEffect(() => {
    alive.current = true;
    // the first reading, and one more each time the board is refreshed
    refresh(seenStamp.current !== stamp);
    seenStamp.current = stamp;
    return () => {
      alive.current = false;
    };
    // The view mounts this component afresh for each topic.
  }, [stamp]);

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

  const showEarlier = async () => {
    if (!earlier || busy) return;
    setBusy(true);
    try {
      const page = await load(topic, earlier);
      if (!alive.current) return;
      setMessages((shown) => {
        const have = new Set((shown ?? []).map((m) => m.id));
        return [...page.messages.filter((m) => !have.has(m.id)), ...(shown ?? [])];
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

  const target = replyTo ? ((messages ?? []).find((m) => m.id === replyTo) ?? null) : null;

  const submit = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setSendError(null);
    try {
      const under = target?.id ?? null;
      const c = await send(topic, body, under);
      changes.current++;
      if (!alive.current) return;
      if (under) {
        setMessages((shown) => (shown ?? []).map((m) => (m.id === under ? { ...m, replies: [...m.replies.filter((r) => r.id !== c.id), c] } : m)));
      } else {
        setMessages((shown) => [...(shown ?? []).filter((m) => m.id !== c.id), { ...c, replies: [], moreReplies: 0, answer: false }]);
        setTotal((n) => n + 1);
      }
      onTopic({ ...topic, updatedAt: c.createdAt > topic.updatedAt ? c.createdAt : topic.updatedAt, answers: topic.answers + (under ? 0 : 1) });
      setDraft('');
      setReplyTo(null);
    } catch (e) {
      if (alive.current) setSendError(text(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const answer = (id: string) => {
    setReplyTo(id);
    window.requestAnimationFrame(() => {
      const form = pane.current?.querySelector<HTMLElement>('.thread__box');
      form?.scrollIntoView({ block: 'nearest' });
      form?.querySelector('textarea')?.focus({ preventScroll: true });
    });
  };

  const meLogin = me?.login.toLowerCase() ?? null;
  const candidates = useMemo(
    () => mergePeople([people, [topic.author], (messages ?? []).flatMap((m) => [m.author, ...m.replies.map((r) => r.author)])], me?.login),
    [people, topic.author, messages, me?.login],
  );
  const known = useMemo(() => new Set(candidates.map((p) => p.login.toLowerCase())), [candidates]);
  const notShown = earlier ? Math.max(0, total - (messages?.length ?? 0)) : 0;

  return (
    <article className="thread" ref={pane} aria-label={topic.title}>
      <header className="thread__head">
        <button className="btn btn--quiet thread__back" onClick={onClose}>
          ‹ {t('forumTopics')}
        </button>
        {category && (
          <span className="thread__cat">
            <CategoryName c={category} />
          </span>
        )}
        {topic.closed && <span className="thread__tag">{t('forumClosed')}</span>}
        {topic.locked && <span className="thread__tag">{t('forumLocked')}</span>}
        <span className="detail__spacer" />
        {topic.url && (
          <a className="btn btn--quiet" href={topic.url} target="_blank" rel="noreferrer">
            {t('openOnGitHub')}
          </a>
        )}
        <button className="btn btn--quiet thread__close" onClick={onClose} aria-label={t('close')} title={t('close')}>
          ✕
        </button>
      </header>
      <div className="thread__body">
        <h2>{topic.title}</h2>
        <div className={topic.mine ? 'msg msg--mine thread__first' : 'msg thread__first'}>
          <Post c={topic} known={known} me={meLogin} lang={lang} t={t} />
        </div>

        {messages === null && !loadError && <p className="muted">{t('loading')}</p>}
        {loadError && (
          <p className="problem" role="alert">
            {t('forumTopicFailed')} {loadError}{' '}
            <button className="btn" onClick={() => refresh(false)}>
              {t('convRetry')}
            </button>
          </p>
        )}
        {messages !== null && messages.length === 0 && !loadError && <p className="muted thread__none">{t('forumNoAnswer')}</p>}
        {earlier && (
          <button className="btn conv__earlier" disabled={busy} onClick={showEarlier}>
            {t('convEarlier', notShown)}
          </button>
        )}
        <ul className="conv__thread thread__msgs" aria-live="polite">
          {(messages ?? []).map((m) => (
            <li key={m.id} className={[m.mine ? 'msg msg--mine' : 'msg', replyTo === m.id ? 'is-target' : ''].join(' ')}>
              <Post c={m} known={known} me={meLogin} lang={lang} t={t} tag={m.answer ? <span className="request__label">{t('reqAnswer')}</span> : null}>
                {m.replies.length > 0 && (
                  <ul className="thread__replies">
                    {m.replies.map((r) => (
                      <li key={r.id} className={r.mine ? 'msg msg--mine' : 'msg'}>
                        <Post c={r} known={known} me={meLogin} lang={lang} t={t} />
                      </li>
                    ))}
                  </ul>
                )}
                <div className="thread__under">
                  {m.moreReplies > 0 && m.url && (
                    <a className="muted" href={m.url} target="_blank" rel="noreferrer">
                      {t('forumMoreReplies', m.moreReplies)}
                    </a>
                  )}
                  {!topic.locked && (
                    <button className="linkish" onClick={() => answer(m.id)}>
                      {t('forumReply')}
                    </button>
                  )}
                </div>
              </Post>
            </li>
          ))}
        </ul>

      </div>
      <footer className="thread__write">
        {topic.locked ? (
          <p className="muted thread__locked">{t('forumLockedNote')}</p>
        ) : (
          <form
            className="conv__box thread__box"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {target && (
              <p className="thread__to">
                <span>
                  {t('forumReplyingTo')} <b>{target.author?.login ?? '—'}</b>
                </span>
                <button type="button" className="linkish" onClick={() => setReplyTo(null)}>
                  {t('forumReplyCancel')}
                </button>
              </p>
            )}
            <MentionBox
              value={draft}
              onChange={setDraft}
              people={candidates}
              listId={`topic-mentions-${topic.number}`}
              listLabel={t('convMentionList')}
              placeholder={t('convPlaceholder')}
              onSubmit={submit}
            />
            <div className="conv__foot">
              <span className="muted">{t(live ? 'forumHint' : 'convHintDemo')}</span>
              <button className="btn btn--primary" disabled={busy || !draft.trim()}>
                {t(target ? 'forumReply' : 'convSend')}
              </button>
            </div>
          </form>
        )}
        {sendError && (
          <p className="problem" role="alert">
            {t('convSendFailed')} {sendError}
          </p>
        )}
      </footer>
    </article>
  );
}

interface FormProps {
  categories: ForumCategory[];
  lookingAt: string | null;
  people: Person[];
  demo: boolean;
  t: T;
  onPost: (input: TopicInput) => Promise<void>;
  onClose: () => void;
}

/** The form for a new topic. */
function TopicForm({ categories, lookingAt, people, demo, t, onPost, onClose }: FormProps) {
  const open = categories.filter((c) => c.canPost);
  const [categoryId, setCategoryId] = useState(() => startCategory(categories, lookingAt));
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = { categoryId, title, body };
  const good = !topicProblem(input);
  const about = open.find((c) => c.id === categoryId)?.description;

  const submit = async () => {
    if (!good || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await onPost(input);
      onClose();
    } catch (e) {
      setProblem(text(e));
      setBusy(false);
    }
  };

  const label = t('forumNew');
  return (
    <Dialog label={label} onClose={onClose} onSubmit={submit}>
      <h2>{label}</h2>
      <label>
        {t('forumCategory')}
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
          {open.map((c) => (
            <option key={c.id} value={c.id}>
              {c.emoji ? `${c.emoji} ` : ''}
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {about && <p className="muted meeting__note">{about}</p>}
      <label>
        {t('title')}
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={MAX_TITLE} />
      </label>
      <div className="dialog__field">
        <span>{t('forumBody')}</span>
        <MentionBox
          value={body}
          onChange={setBody}
          people={people}
          listId="new-topic-mentions"
          listLabel={t('convMentionList')}
          placeholder={t('forumBodyHint')}
          rows={7}
          onSubmit={submit}
        />
      </div>
      <p className="muted meeting__note">{t(demo ? 'forumPostNoteDemo' : 'forumPostNote')}</p>
      {problem && (
        <p className="problem" role="alert">
          {t('forumPostFailed')} {problem}
        </p>
      )}
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('cancel')}
        </button>
        <button className="btn btn--primary" disabled={busy || !good}>
          {t('forumPost')}
        </button>
      </div>
    </Dialog>
  );
}

/** The group discussion: categories across the top, topics on the left, the open topic on the right. */
export function Discussion(p: Props) {
  const { project, me, demo, lang, t } = p;
  const kept = last.get(project.id);
  const [forum, setForum] = useState<Forum | null>(null);
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [more, setMore] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [category, setCategoryState] = useState<string | null>(kept?.category ?? null);
  const [open, setOpenState] = useState<Topic | null>(kept?.open ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const [mentionable, setMentionable] = useState<Person[]>([]);
  const alive = useRef(true);
  const lastLoad = useRef(0);
  const inFlight = useRef(false);
  // Goes up when another category is chosen, so an answer about the one before is not shown.
  const turn = useRef(0);
  // True once "show more" was used: later refreshes then leave the place it reached alone.
  const deep = useRef(false);
  const now = useRef({ load: p.load, category });
  now.current = { load: p.load, category };

  const remember = (next: { category?: string | null; open?: Topic | null }) =>
    last.set(project.id, { category, open, ...last.get(project.id), ...next });
  const setCategory = (id: string | null) => {
    if (id === category) return;
    turn.current++;
    deep.current = false;
    remember({ category: id });
    setCategoryState(id);
    setTopics(null);
    setMore(null);
  };
  const setOpen = (next: Topic | null) => {
    remember({ open: next });
    setOpenState(next);
  };

  const read = useCallback(async (quiet: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const mine = turn.current;
    try {
      const f = await now.current.load(now.current.category);
      if (!alive.current) return;
      if (mine !== turn.current) return;
      lastLoad.current = Date.now();
      setForum(f);
      setTopics((shown) => withLatestTopics(shown, f.topics, !f.more && !deep.current));
      if (!deep.current) setMore(f.more);
      setTotal(f.total);
      setLoadError(null);
      // the open topic, when this page has it, is shown as it is now
      setOpenState((cur) => (cur ? (f.topics.find((x) => x.id === cur.id) ?? cur) : cur));
    } catch (e) {
      if (alive.current && !quiet) setLoadError(text(e));
    } finally {
      inFlight.current = false;
      // a category chosen while this answer was on its way is read now
      if (alive.current && mine !== turn.current) read(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    read(false);
    return () => {
      alive.current = false;
    };
    // The app mounts this component afresh for each project.
  }, [p.stamp, category]);

  const live = !demo;
  useEffect(() => {
    if (!live) return;
    const tick = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current >= REFRESH_MS - 1000) read(true);
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [live, read]);

  const repo = forum?.repo ?? null;
  useEffect(() => {
    if (!repo) return;
    let on = true;
    p.loadMentionable({ repo }).then(
      (list) => on && setMentionable(list),
      () => {
        /* the menu still offers the people the page already knows */
      },
    );
    return () => {
      on = false;
    };
  }, [repo]);

  const showMore = async () => {
    if (!more || busy) return;
    setBusy(true);
    const mine = turn.current;
    try {
      const f = await p.load(category, more);
      if (!alive.current || mine !== turn.current) return;
      deep.current = true;
      setTopics((shown) => withMoreTopics(shown ?? [], f.topics));
      setMore(f.more);
      setTotal(f.total);
      setLoadError(null);
    } catch (e) {
      if (alive.current) setLoadError(text(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  // A topic that changed (a message was added, its title was edited on GitHub) takes its place again.
  const keep = useCallback((next: Topic) => {
    setTopics((shown) => (shown && shown.some((x) => x.id === next.id) ? shown.map((x) => (x.id === next.id ? next : x)).sort(byActivity) : shown));
    setOpenState((cur) => (cur?.id === next.id ? next : cur));
  }, []);

  const post = async (input: TopicInput) => {
    const made = await p.create(input);
    if (!alive.current) return;
    if (category && category !== made.categoryId) {
      // the new topic is in another category than the one shown: show the one it went to
      setCategory(made.categoryId);
    } else {
      setTopics((shown) => [made, ...(shown ?? []).filter((x) => x.id !== made.id)]);
      setTotal((n) => n + 1);
    }
    setOpen(made);
  };

  const categories = forum?.categories ?? [];
  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [forum]);
  const people = useMemo(() => mergePeople([mentionable, p.people], me?.login), [mentionable, p.people, me?.login]);
  const canPost = categories.some((c) => c.canPost);
  const notShown = more ? Math.max(0, total - (topics?.length ?? 0)) : 0;
  const ready = forum?.ready ?? false;

  return (
    <section className={`forum ${open ? 'has-open' : ''}`} aria-label={t('discussion')}>
      <header className="forum__bar">
        <h2>{t('discussion')}</h2>
        {ready && categories.length > 0 && (
          <div className="forum__cats" role="group" aria-label={t('forumCategory')}>
            <button className={`chip chip--plain ${category === null ? 'is-on' : ''}`} aria-pressed={category === null} onClick={() => setCategory(null)}>
              {t('forumAll')}
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                className={`chip chip--plain ${category === c.id ? 'is-on' : ''}`}
                aria-pressed={category === c.id}
                title={c.description || undefined}
                onClick={() => setCategory(c.id)}
              >
                <CategoryName c={c} />
              </button>
            ))}
          </div>
        )}
        <span className="top__spacer" />
        {ready && repo && !demo && (
          <a className="btn btn--quiet" href={forumUrl(repo)} target="_blank" rel="noreferrer">
            {t('openOnGitHub')}
          </a>
        )}
        <button className="btn btn--primary" disabled={!ready || !canPost} onClick={() => setWriting(true)}>
          {t('forumNew')}
        </button>
      </header>

      {loadError && (
        <p className="problem forum__note" role="alert">
          {t('forumLoadFailed')} {loadError}{' '}
          <button className="btn" onClick={() => read(false)}>
            {t('convRetry')}
          </button>
        </p>
      )}
      {forum !== null && !ready && (
        <p className="problem forum__note" role="status">
          {t('forumNotReady')}
        </p>
      )}
      {ready && !canPost && (
        <p className="problem forum__note" role="status">
          {t('forumNoCategory')}
        </p>
      )}

      {ready && (
        <div className="forum__panes">
          <nav className="forum__list" aria-label={t('forumTopics')}>
            {topics === null && !loadError && <p className="muted">{t('loading')}</p>}
            {topics !== null && topics.length === 0 && <p className="muted">{t(category ? 'forumEmptyCat' : 'forumEmpty')}</p>}
            <ul>
              {(topics ?? []).map((x) => {
                const c = x.categoryId ? byId.get(x.categoryId) : null;
                return (
                  <li key={x.id}>
                    <button className={`topic ${open?.id === x.id ? 'is-on' : ''}`} aria-current={open?.id === x.id ? 'true' : undefined} onClick={() => setOpen(x)}>
                      <span className="topic__title">{x.title}</span>
                      <span className="topic__meta">
                        {x.closed && <span className="thread__tag">{t('forumClosed')}</span>}
                        {c && (
                          <span className="topic__cat">
                            <CategoryName c={c} />
                          </span>
                        )}
                        <span>{x.author?.login ?? '—'}</span>
                        <time dateTime={x.updatedAt}>{formatWhen(x.updatedAt, lang)}</time>
                      </span>
                      <span className="topic__n" title={t('forumAnswers', x.answers)} aria-label={t('forumAnswers', x.answers)}>
                        {x.answers}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {more && (
              <button className="btn forum__more" disabled={busy} onClick={showMore}>
                {t('forumMore', notShown)}
              </button>
            )}
          </nav>
          {open ? (
            <Thread
              key={open.id}
              topic={open}
              category={open.categoryId ? (byId.get(open.categoryId) ?? null) : null}
              me={me}
              people={people}
              live={live}
              lang={lang}
              t={t}
              stamp={p.stamp}
              load={p.loadTopic}
              send={p.send}
              onTopic={keep}
              onClose={() => setOpen(null)}
            />
          ) : (
            <p className="muted forum__pick">{t('forumPick')}</p>
          )}
        </div>
      )}

      {writing && (
        <TopicForm categories={categories} lookingAt={category} people={people} demo={demo} t={t} onPost={post} onClose={() => setWriting(false)} />
      )}
    </section>
  );
}

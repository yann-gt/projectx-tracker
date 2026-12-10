import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  MAX_TITLE,
  forumUrl,
  messageEdit,
  splitHidden,
  startCategory,
  topicEdit,
  topicEditProblem,
  topicProblem,
  withEdited,
  withLatestPage,
  withLatestTopics,
  withMoreTopics,
  type TopicEdit,
  type TopicInput,
} from '../discussions.ts';
import {
  PICKER,
  REACTION_EMOJI,
  branchBody,
  branchNote,
  branchOf,
  branchTo,
  isUnread,
  messageUrl,
  newPollUrl,
  pollCategory,
  quote,
  share,
  taskBody,
  taskNote,
  titleFrom,
  toggleReaction,
  unreadCounts,
  withVote,
  type Poll,
  type ReactionCount,
  type ReactionKind,
  type ReadState,
} from '../forum.ts';
import { formatWhen, type Lang, type T } from '../i18n.ts';
import { mergePeople } from '../mentions.ts';
import type { Decision, Forum, ForumCategory, Person, ProjectData, Task, Topic, TopicComment, TopicMessage, TopicPage } from '../types.ts';
import { renderMessage } from './Conversation.tsx';
import { Dialog } from './Meetings.tsx';
import { MentionBox } from './MentionBox.tsx';
import { Avatar } from './bits.tsx';

const REFRESH_MS = 30_000;
const SEARCH_WAIT_MS = 400;

// The category being looked at and the topic that is open stay as they were when coming back
// from the map or the calendar. A message being written survives looking at another topic.
// All of it lives in memory only: reloading the page clears it.
const last = new Map<string, { category: string | null; open: Topic | null }>();
const drafts = new Map<string, string>();

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const byActivity = (a: Topic, b: Topic) => b.updatedAt.localeCompare(a.updatedAt);
const topicAddress = (repo: string, n: number) => `https://github.com/${repo}/discussions/${n}`;

/** A topic as the unread badges know it. */
export interface KnownTopic {
  id: string;
  updatedAt: string;
  categoryId: string | null;
}

/** What a task made from a message starts with, and what is done once it exists. */
export interface TaskPreset {
  title: string;
  body: string;
  repo: string | null;
  after: (task: Task) => Promise<void>;
}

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
  load: (categoryId: string | null, after?: string | null, answered?: boolean) => Promise<Forum>;
  loadTopic: (topic: Topic, earlier?: string | null) => Promise<TopicPage>;
  loadMentionable: (where: { repo: string }) => Promise<Person[]>;
  create: (input: TopicInput) => Promise<Topic>;
  send: (topic: Topic, body: string, replyTo: string | null) => Promise<TopicComment>;
  /** A topic's title or opening text changed, and a message or a reply changed. GitHub says who may. */
  edit: (topic: Topic, change: TopicEdit) => Promise<Topic>;
  editMessage: (message: TopicComment, body: string) => Promise<TopicComment>;
  vote: (topic: Topic, optionId: string) => Promise<void>;
  react: (subjectId: string, content: ReactionKind, on: boolean) => Promise<ReactionCount[] | null>;
  decide: (topic: Topic, messageId: string, on: boolean) => Promise<Decision | null>;
  search: (words: string) => Promise<Topic[]>;
  /** The topics the unread badges know (read for the badge, and the ones loaded here). */
  known: KnownTopic[];
  onKnown: (topics: KnownTopic[]) => void;
  read: ReadState;
  markRead: (topics: KnownTopic[]) => void;
  /** Whether the signed-in person can write on a repository of the board (tasks can be made there). */
  canWrite: (repo: string) => boolean;
  makeTask: (preset: TaskPreset) => void;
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

interface PostProps {
  c: TopicComment | Topic | Decision['message'];
  known: ReadonlySet<string>;
  me: string | null;
  lang: Lang;
  t: T;
  tag?: ReactNode;
  /** Shown in place of the text while it is being changed. */
  editor?: ReactNode;
  children?: ReactNode;
}

/** Who wrote something and when, then what they wrote. */
function Post({ c, known, me, lang, t, tag, editor, children }: PostProps) {
  const body = useMemo(() => renderMessage(c.body, known, me), [c.body, known, me]);
  const when = <time dateTime={c.createdAt}>{formatWhen(c.createdAt, lang)}</time>;
  const editedAt = 'editedAt' in c ? c.editedAt : null;
  return (
    <>
      <div className="msg__who">
        {c.author && <Avatar person={c.author} size={20} />}
        <b>{c.author?.login ?? '—'}</b>
        {c.mine && <span className="msg__you">{t('convYou')}</span>}
        {tag}
        {editedAt && (
          <span className="msg__edited" title={`${t('forumEditedOn')} ${formatWhen(editedAt, lang)}`}>
            {t('forumEdited')}
          </span>
        )}
        {c.url ? (
          <a href={c.url} target="_blank" rel="noreferrer" title={t('convOpenMessage')}>
            {when}
          </a>
        ) : (
          when
        )}
      </div>
      {editor ?? <div className="prose" dangerouslySetInnerHTML={{ __html: body }} />}
      {children}
    </>
  );
}

/** What is being changed: a message or a reply by its id, or the topic itself (then with its title). */
interface Editing {
  id: string;
  title: string | null; // null for a message: only a topic has a title
  text: string;
}

interface EditorProps {
  editing: Editing;
  people: Person[];
  busy: boolean;
  problem: string | null;
  t: T;
  onChange: (next: Editing) => void;
  onSave: () => void;
  onCancel: () => void;
}

/** The box a message, a reply or a topic is changed in, where its text was. */
function Editor({ editing, people, busy, problem, t, onChange, onSave, onCancel }: EditorProps) {
  const good = editing.title === null ? !!editing.text.trim() : !topicEditProblem(editing.title, editing.text);
  const form = useRef<HTMLFormElement>(null);
  // The box opens with the cursor at the end of the text, and in view. Done as the box
  // appears, not a moment later, so nothing typed straight away lands in the wrong place.
  useLayoutEffect(() => {
    const box = form.current?.querySelector('textarea');
    if (!box) return;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
    form.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <form
      ref={form}
      className="msg__edit"
      aria-label={t(editing.title === null ? 'forumEditMessage' : 'forumEditTopic')}
      onSubmit={(e) => {
        e.preventDefault();
        if (good) onSave();
      }}
    >
      {editing.title !== null && (
        <label className="msg__edit-title">
          {t('title')}
          <input value={editing.title} maxLength={MAX_TITLE} required onChange={(e) => onChange({ ...editing, title: e.target.value })} />
        </label>
      )}
      <MentionBox
        value={editing.text}
        onChange={(text) => onChange({ ...editing, text })}
        people={people}
        listId={`edit-mentions-${editing.id}`}
        listLabel={t('convMentionList')}
        placeholder={t('convPlaceholder')}
        rows={editing.title === null ? 3 : 6}
        onSubmit={() => {
          if (good && !busy) onSave();
        }}
      />
      {problem && (
        <p className="problem" role="alert">
          {t('forumEditFailed')} {problem}
        </p>
      )}
      <div className="msg__edit-foot">
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>
          {t('cancel')}
        </button>
        <button className="btn btn--primary" disabled={busy || !good}>
          {t('forumEditSave')}
        </button>
      </div>
    </form>
  );
}

/** The reactions on something written, and the picker to add one's own. A click toggles one's own reaction. */
function Reactions({ groups, canReact, t, onToggle }: { groups: ReactionCount[]; canReact: boolean; t: T; onToggle: (content: ReactionKind) => void }) {
  const [open, setOpen] = useState(false);
  if (!groups.length && !canReact) return null;
  const label = (g: ReactionCount) => `${t(`react_${g.content}`)} ${g.count}${g.mine ? `, ${t('reactYours')}` : ''}`;
  return (
    <div className="reacts" role="group" aria-label={t('reactLabel')}>
      {groups.map((g) => (
        <button
          key={g.content}
          type="button"
          className={g.mine ? 'react is-mine' : 'react'}
          aria-pressed={g.mine}
          aria-label={label(g)}
          title={label(g)}
          disabled={!canReact}
          onClick={() => onToggle(g.content)}
        >
          <span aria-hidden="true">{REACTION_EMOJI[g.content]}</span> {g.count}
        </button>
      ))}
      {canReact && (
        <span className="reacts__add">
          <button type="button" className="react react--add" aria-expanded={open} aria-label={t('reactAdd')} title={t('reactAdd')} onClick={() => setOpen((o) => !o)}>
            <span aria-hidden="true">☺+</span>
          </button>
          {open && (
            <span className="reacts__menu" role="menu" aria-label={t('reactAdd')}>
              {PICKER.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={groups.some((g) => g.content === c && g.mine)}
                  aria-label={t(`react_${c}`)}
                  title={t(`react_${c}`)}
                  onClick={() => {
                    setOpen(false);
                    onToggle(c);
                  }}
                >
                  {REACTION_EMOJI[c]}
                </button>
              ))}
            </span>
          )}
        </span>
      )}
    </div>
  );
}

/** A topic's poll: the question, each option with its votes and a bar, and the total. Options are buttons while the person can vote. */
function PollView({ poll, busy, t, onVote }: { poll: Poll; busy: boolean; t: T; onVote: (optionId: string) => void }) {
  const can = poll.canVote && !poll.voted;
  return (
    <section className="poll" aria-label={t('pollLabel')}>
      <h3 className="poll__q">
        <span aria-hidden="true">📊 </span>
        {poll.question}
      </h3>
      <ul className="poll__opts">
        {poll.options.map((o) => {
          const pct = share(o.votes, poll.total);
          const inner = (
            <>
              <span className="poll__bar" style={{ width: `${pct}%` }} aria-hidden="true" />
              <span className="poll__opt">{o.option}</span>
              {o.mine && <span className="poll__mine">{t('pollMine')}</span>}
              <span className="poll__n">
                {o.votes} · {pct} %
              </span>
            </>
          );
          return (
            <li key={o.id} className={o.mine ? 'is-mine' : ''}>
              {can ? (
                <button type="button" className="poll__row" disabled={busy} aria-label={`${t('pollVote')}: ${o.option}`} onClick={() => onVote(o.id)}>
                  {inner}
                </button>
              ) : (
                <div className="poll__row">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted poll__total">
        {t('pollTotal', poll.total)}
        {!poll.canVote && !poll.voted ? ` · ${t('pollClosed')}` : ''}
      </p>
    </section>
  );
}

/** A message's own actions: change it, continue it in a new topic, make it a task, choose it as the decision. */
interface Acts {
  edit?: () => void;
  branch?: () => void;
  task?: () => void;
  mark?: () => void;
  unmark?: () => void;
}

function Actions({ acts, busy, t }: { acts: Acts; busy: boolean; t: T }) {
  if (!acts.edit && !acts.branch && !acts.task && !acts.mark && !acts.unmark) return null;
  return (
    <div className="thread__acts">
      {acts.edit && (
        <button type="button" className="linkish" onClick={acts.edit}>
          {t('forumEdit')}
        </button>
      )}
      {acts.branch && (
        <button type="button" className="linkish" onClick={acts.branch}>
          {t('forumBranch')}
        </button>
      )}
      {acts.task && (
        <button type="button" className="linkish" onClick={acts.task}>
          {t('forumMakeTask')}
        </button>
      )}
      {acts.mark && (
        <button type="button" className="linkish" disabled={busy} onClick={acts.mark}>
          {t('forumMarkDecision')}
        </button>
      )}
      {acts.unmark && (
        <button type="button" className="linkish" disabled={busy} onClick={acts.unmark}>
          {t('forumUnmarkDecision')}
        </button>
      )}
    </div>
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
  canWrite: boolean;
  load: (topic: Topic, earlier?: string | null) => Promise<TopicPage>;
  send: (topic: Topic, body: string, replyTo: string | null) => Promise<TopicComment>;
  edit: (topic: Topic, change: TopicEdit) => Promise<Topic>;
  editMessage: (message: TopicComment, body: string) => Promise<TopicComment>;
  vote: (topic: Topic, optionId: string) => Promise<void>;
  react: (subjectId: string, content: ReactionKind, on: boolean) => Promise<ReactionCount[] | null>;
  decide: (topic: Topic, messageId: string, on: boolean) => Promise<Decision | null>;
  /** Continue a message in a new topic; `parent` is the message a reply sits under (the note goes there). */
  onBranch: (topic: Topic, message: TopicComment, parent: string) => void;
  onTask: (topic: Topic, message: TopicComment, parent: string) => void;
  /** Opens a topic of the page by its number; false when the page does not have it (the link then goes to GitHub). */
  openNumber: (n: number) => boolean;
  /** Told whenever the topic is known to have changed: a new title, another message. */
  onTopic: (topic: Topic) => void;
  onClose: () => void;
}

/** One topic: what was written to start it, the messages and their replies, and the box to write one. */
function Thread({ topic, category, me, people, live, lang, t, stamp, canWrite, load, send, edit, editMessage, vote, react, decide, onBranch, onTask, openNumber, onTopic, onClose }: ThreadProps) {
  const [messages, setMessages] = useState<TopicMessage[] | null>(null);
  const [total, setTotal] = useState(topic.answers);
  const [earlier, setEarlier] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [draft, setDraftState] = useState(() => drafts.get(topic.id) ?? '');
  // What is being changed, if anything: one thing at a time. It is kept apart from the
  // messages, so the refresh every half minute does not take the text being typed.
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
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
        // whether it may be chosen as the decision is read with the next refresh
        setMessages((shown) => [...(shown ?? []).filter((m) => m.id !== c.id), { ...c, replies: [], moreReplies: 0, answer: false, canMarkAnswer: false, canUnmarkAnswer: false }]);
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

  // ----- changing a message, a reply or the topic: GitHub says who may; its refusal is shown as it is -----
  const startEdit = (c: { id: string; body: string }, title: string | null) => {
    setEditError(null);
    setEditing({ id: c.id, title, text: splitHidden(c.body).text });
  };
  const stopEdit = () => {
    setEditing(null);
    setEditError(null);
  };
  const saveEdit = async () => {
    if (!editing || saving) return;
    const about = now.current.topic;
    const isTopic = editing.id === about.id;
    const found = isTopic ? null : (messages ?? []).flatMap((m) => [m as TopicComment, ...m.replies]).find((c) => c.id === editing.id);
    const change = isTopic ? topicEdit(about, editing.title ?? about.title, editing.text) : null;
    const body = found ? messageEdit(found.body, editing.text) : null;
    // nothing changed (or the message is gone from GitHub): there is nothing to send
    if (isTopic ? !change : !body) {
      stopEdit();
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      if (isTopic) {
        const saved = await edit(about, change!);
        changes.current++;
        if (!alive.current) return;
        onTopic(saved);
      } else {
        const saved = await editMessage(found!, body!);
        changes.current++;
        if (!alive.current) return;
        setMessages((shown) => withEdited(shown ?? [], saved));
        // the list shows the decision's words: they follow the message
        const decision = now.current.topic.decision;
        if (decision?.message.id === saved.id) onTopic({ ...now.current.topic, decision: { ...decision, message: { ...decision.message, body: saved.body } } });
      }
      setEditing(null);
    } catch (e) {
      if (alive.current) setEditError(text(e));
    } finally {
      if (alive.current) setSaving(false);
    }
  };
  const editorFor = (id: string) =>
    editing?.id === id ? (
      <Editor editing={editing} people={candidates} busy={saving} problem={editError} t={t} onChange={setEditing} onSave={saveEdit} onCancel={stopEdit} />
    ) : undefined;

  // ----- reactions: shown at once, put back if GitHub refuses -----
  const setReactions = (id: string, groups: ReactionCount[]) => {
    if (id === topic.id) {
      onTopic({ ...now.current.topic, reactions: groups });
      return;
    }
    const swap = <C extends TopicComment>(c: C): C => (c.id === id ? { ...c, reactions: groups } : c);
    setMessages((shown) => (shown ?? []).map((m) => ({ ...swap(m), replies: m.replies.map(swap) })));
  };
  const toggle = async (subject: { id: string; reactions: ReactionCount[] }, content: ReactionKind) => {
    const before = subject.reactions;
    const { groups, added } = toggleReaction(before, content);
    changes.current++;
    setActError(null);
    setReactions(subject.id, groups);
    try {
      const after = await react(subject.id, content, added);
      if (alive.current && after) setReactions(subject.id, after);
    } catch (e) {
      if (!alive.current) return;
      setReactions(subject.id, before);
      setActError(`${t('reactFailed')} ${text(e)}`);
    }
  };

  // ----- the poll: the vote shown at once, then the counts read again -----
  const castVote = async (optionId: string) => {
    const poll = topic.poll;
    if (!poll || busy) return;
    setBusy(true);
    setActError(null);
    changes.current++;
    onTopic({ ...topic, poll: withVote(poll, optionId) });
    try {
      await vote(topic, optionId);
      if (alive.current) refresh(true);
    } catch (e) {
      if (!alive.current) return;
      onTopic({ ...now.current.topic, poll });
      setActError(`${t('pollFailed')} ${text(e)}`);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  // ----- the decision: GitHub says who may choose it; its refusal is shown as it is -----
  const setDecision = async (m: TopicMessage, on: boolean) => {
    if (busy) return;
    setBusy(true);
    setActError(null);
    try {
      const decision = await decide(topic, m.id, on);
      changes.current++;
      if (!alive.current) return;
      // one decision per topic: shown at once, then what GitHub now allows is read again
      setMessages((shown) => (shown ?? []).map((x) => ({ ...x, answer: on && x.id === m.id })));
      onTopic({ ...now.current.topic, decision });
      refresh(true);
    } catch (e) {
      if (alive.current) setActError(`${t('forumDecisionFailed')} ${text(e)}`);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const meLogin = me?.login.toLowerCase() ?? null;
  const candidates = useMemo(
    () => mergePeople([people, [topic.author], (messages ?? []).flatMap((m) => [m.author, ...m.replies.map((r) => r.author)])], me?.login),
    [people, topic.author, messages, me?.login],
  );
  const known = useMemo(() => new Set(candidates.map((p) => p.login.toLowerCase())), [candidates]);
  const notShown = earlier ? Math.max(0, total - (messages?.length ?? 0)) : 0;
  const from = branchOf(topic.body);
  const writable = !topic.locked;
  const goTo = (n: number) => (e: MouseEvent) => {
    if (openNumber(n)) e.preventDefault();
  };
  const actsFor = (c: TopicComment, parent: string, top: TopicMessage | null): Acts => ({
    ...(c.canEdit ? { edit: () => startEdit(c, null) } : {}),
    ...(writable ? { branch: () => onBranch(topic, c, parent) } : {}),
    ...(writable && canWrite ? { task: () => onTask(topic, c, parent) } : {}),
    ...(top && category?.answerable && !top.answer && top.canMarkAnswer ? { mark: () => setDecision(top, true) } : {}),
    ...(top && category?.answerable && top.answer && top.canUnmarkAnswer ? { unmark: () => setDecision(top, false) } : {}),
  });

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
        {editing?.id !== topic.id && <h2>{topic.title}</h2>}
        {from && (
          <p className="thread__from">
            {t('forumBranchedFrom')}{' '}
            <a href={messageUrl(topicAddress(topic.repo, from.topic), from.comment)} target="_blank" rel="noreferrer" onClick={goTo(from.topic)}>
              #{from.topic}
            </a>
          </p>
        )}
        <div className={topic.mine ? 'msg msg--mine thread__first' : 'msg thread__first'}>
          <Post c={topic} known={known} me={meLogin} lang={lang} t={t} editor={editorFor(topic.id)}>
            <Reactions groups={topic.reactions} canReact={topic.canReact} t={t} onToggle={(c) => toggle(topic, c)} />
            {editing?.id !== topic.id && <Actions acts={topic.canEdit ? { edit: () => startEdit(topic, topic.title) } : {}} busy={busy} t={t} />}
          </Post>
        </div>
        {topic.poll && <PollView poll={topic.poll} busy={busy} t={t} onVote={castVote} />}
        {topic.decision && (
          <p className="thread__decision">
            <span className="request__label">{t('forumDecision')}</span> {t('forumDecisionBy')} <b>{topic.decision.by ?? '—'}</b>
            {topic.decision.at && (
              <>
                {' · '}
                <time dateTime={topic.decision.at}>{formatWhen(topic.decision.at, lang)}</time>
              </>
            )}
          </p>
        )}
        {actError && (
          <p className="problem thread__problem" role="alert">
            {actError}
          </p>
        )}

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
          {(messages ?? []).map((m) => {
            const branches = [...new Set(m.replies.map((r) => branchTo(r.body)).filter((n): n is number => n !== null))];
            return (
              <li key={m.id} className={[m.mine ? 'msg msg--mine' : 'msg', replyTo === m.id ? 'is-target' : ''].join(' ')}>
                <Post c={m} known={known} me={meLogin} lang={lang} t={t} tag={m.answer ? <span className="request__label">{t('reqAnswer')}</span> : null} editor={editorFor(m.id)}>
                  <Reactions groups={m.reactions} canReact={m.canReact} t={t} onToggle={(c) => toggle(m, c)} />
                  {editing?.id !== m.id && <Actions acts={actsFor(m, m.id, m)} busy={busy} t={t} />}
                  {branches.length > 0 && (
                    <p className="thread__branches">
                      {t('forumBranchedTo')}{' '}
                      {branches.map((n, i) => (
                        <span key={n}>
                          {i > 0 && ', '}
                          <a href={topicAddress(topic.repo, n)} target="_blank" rel="noreferrer" onClick={goTo(n)}>
                            #{n}
                          </a>
                        </span>
                      ))}
                    </p>
                  )}
                  {m.replies.length > 0 && (
                    <ul className="thread__replies">
                      {m.replies.map((r) => (
                        <li key={r.id} className={r.mine ? 'msg msg--mine' : 'msg'}>
                          <Post c={r} known={known} me={meLogin} lang={lang} t={t} editor={editorFor(r.id)}>
                            <Reactions groups={r.reactions} canReact={r.canReact} t={t} onToggle={(c) => toggle(r, c)} />
                            {editing?.id !== r.id && <Actions acts={actsFor(r, m.id, null)} busy={busy} t={t} />}
                          </Post>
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
            );
          })}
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

/** What the form for a new topic starts with, when a message is continued in a new topic. */
interface TopicPreset {
  categoryId: string;
  title: string;
  body: string;
}

interface FormProps {
  categories: ForumCategory[];
  lookingAt: string | null;
  people: Person[];
  demo: boolean;
  t: T;
  preset: TopicPreset | null;
  onPost: (input: TopicInput) => Promise<void>;
  onClose: () => void;
}

/** The form for a new topic. */
function TopicForm({ categories, lookingAt, people, demo, t, preset, onPost, onClose }: FormProps) {
  const open = categories.filter((c) => c.canPost);
  const [categoryId, setCategoryId] = useState(() => startCategory(categories, preset?.categoryId ?? lookingAt));
  const [title, setTitle] = useState(preset?.title ?? '');
  const [body, setBody] = useState(preset?.body ?? '');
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

  const label = t(preset ? 'forumBranch' : 'forumNew');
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
      <p className="muted meeting__note">{t(demo ? 'forumPostNoteDemo' : preset ? 'forumBranchNote' : 'forumPostNote')}</p>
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

/** A decision as the list shows it: the chosen message in a few words, who chose it and when. All as text. */
function DecisionLine({ d, lang, t }: { d: Decision; lang: Lang; t: T }) {
  const words = d.message.body.replace(/<!--[\s\S]*?-->/g, '').replace(/[#>*_`~[\]]/g, '').replace(/\s+/g, ' ').trim();
  return (
    <span className="topic__decision">
      <span className="topic__said">“{words.length > 140 ? `${words.slice(0, 139)}…` : words}”</span>
      <span className="topic__chosen">
        {t('forumDecisionBy')} {d.by ?? '—'}
        {d.at && (
          <>
            {' · '}
            <time dateTime={d.at}>{formatWhen(d.at, lang)}</time>
          </>
        )}
      </span>
    </span>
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
  const [decisions, setDecisionsState] = useState(false);
  const [open, setOpenState] = useState<Topic | null>(kept?.open ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState<{ preset: TopicPreset | null; after: ((made: Topic) => Promise<void>) | null } | null>(null);
  const [mentionable, setMentionable] = useState<Person[]>([]);
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Topic[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  // goes up to read the open topic again, once a note was posted under one of its messages from here
  const [poke, setPoke] = useState(0);
  const alive = useRef(true);
  const lastLoad = useRef(0);
  const inFlight = useRef(false);
  // Goes up when another category is chosen, so an answer about the one before is not shown.
  const turn = useRef(0);
  // True once "show more" was used: later refreshes then leave the place it reached alone.
  const deep = useRef(false);
  const now = useRef({ load: p.load, category, decisions, onKnown: p.onKnown });
  now.current = { load: p.load, category, decisions, onKnown: p.onKnown };

  const remember = (next: { category?: string | null; open?: Topic | null }) =>
    last.set(project.id, { category, open, ...last.get(project.id), ...next });
  const setCategory = (id: string | null) => {
    if (id === category && !decisions) return;
    turn.current++;
    deep.current = false;
    remember({ category: id });
    setCategoryState(id);
    setDecisionsState(false);
    setTopics(null);
    setMore(null);
  };
  const setDecisions = (on: boolean) => {
    if (on === decisions) return;
    turn.current++;
    deep.current = false;
    if (on) {
      remember({ category: null });
      setCategoryState(null);
    }
    setDecisionsState(on);
    setTopics(null);
    setMore(null);
  };
  const setOpen = (next: Topic | null) => {
    remember({ open: next });
    setOpenState(next);
  };

  const known = (list: Topic[]) => list.map((x) => ({ id: x.id, updatedAt: x.updatedAt, categoryId: x.categoryId }));

  const read = useCallback(async (quiet: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const mine = turn.current;
    try {
      const f = await now.current.load(now.current.category, null, now.current.decisions);
      if (!alive.current) return;
      if (mine !== turn.current) return;
      lastLoad.current = Date.now();
      setForum(f);
      setTopics((shown) => withLatestTopics(shown, f.topics, !f.more && !deep.current));
      if (!deep.current) setMore(f.more);
      setTotal(f.total);
      setLoadError(null);
      now.current.onKnown(known(f.topics));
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
  }, [p.stamp, category, decisions]);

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

  // The open topic is read: its latest activity, as shown, is marked as seen.
  const { markRead } = p;
  useEffect(() => {
    if (open) markRead([{ id: open.id, updatedAt: open.updatedAt, categoryId: open.categoryId }]);
  }, [open?.id, open?.updatedAt]);

  // ----- search: results replace the list until the box is cleared -----
  const searchTurn = useRef(0);
  useEffect(() => {
    const asked = words.trim();
    const mine = ++searchTurn.current;
    if (asked.length < 2) {
      setFound(null);
      setSearching(false);
      setSearchError(null);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const list = await p.search(asked);
        if (alive.current && mine === searchTurn.current) {
          setFound(list);
          setSearchError(null);
        }
      } catch (e) {
        if (alive.current && mine === searchTurn.current) setSearchError(text(e));
      } finally {
        if (alive.current && mine === searchTurn.current) setSearching(false);
      }
    }, SEARCH_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [words]);

  const showMore = async () => {
    if (!more || busy) return;
    setBusy(true);
    const mine = turn.current;
    try {
      const f = await p.load(category, more, decisions);
      if (!alive.current || mine !== turn.current) return;
      deep.current = true;
      setTopics((shown) => withMoreTopics(shown ?? [], f.topics));
      setMore(f.more);
      setTotal(f.total);
      setLoadError(null);
      p.onKnown(known(f.topics));
    } catch (e) {
      if (alive.current) setLoadError(text(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  // A topic that changed (a message was added, its title was edited on GitHub) takes its place again.
  const keep = useCallback((next: Topic) => {
    setTopics((shown) => (shown && shown.some((x) => x.id === next.id) ? shown.map((x) => (x.id === next.id ? next : x)).sort(byActivity) : shown));
    setFound((shown) => (shown ? shown.map((x) => (x.id === next.id ? next : x)) : shown));
    setOpenState((cur) => (cur?.id === next.id ? next : cur));
  }, []);

  const post = async (input: TopicInput) => {
    const made = await p.create(input);
    const after = writing?.after ?? null;
    if (!alive.current) return;
    setDecisionsState(false);
    if (category && category !== made.categoryId) {
      // the new topic is in another category than the one shown: show the one it went to
      setCategory(made.categoryId);
    } else {
      setTopics((shown) => [made, ...(shown ?? []).filter((x) => x.id !== made.id)]);
      setTotal((n) => n + 1);
    }
    setOpen(made);
    if (after) {
      try {
        await after(made);
      } catch (e) {
        if (alive.current) setNotice(`${t('forumBranchNoteFailed')} ${text(e)}`);
      }
    }
  };

  // ----- a message continued in a new topic, or made into a task; the note goes under it -----
  const branch = (from: Topic, m: TopicComment, parent: string) => {
    setNotice(null);
    const body =
      m.databaseId && m.databaseId > 0
        ? branchBody({ text: m.body, url: m.url || messageUrl(from.url, m.databaseId), topic: from.number, comment: m.databaseId, from: t('forumBranchFrom') })
        : `${quote(m.body)}\n\n${t('forumBranchFrom')} #${from.number}`;
    setWriting({
      preset: { categoryId: from.categoryId ?? '', title: titleFrom(m.body), body },
      after: async (made) => {
        await p.send(from, branchNote(made.number), parent);
      },
    });
  };
  const task = (from: Topic, m: TopicComment, parent: string) => {
    setNotice(null);
    p.makeTask({
      title: titleFrom(m.body),
      body: taskBody({ text: m.body, url: m.url || from.url, from: t('forumTaskFrom') }),
      repo: from.repo,
      after: async (made) => {
        try {
          await p.send(from, taskNote(made.number), parent);
          if (alive.current) setPoke((n) => n + 1);
        } catch (e) {
          if (alive.current) setNotice(`${t('forumTaskNoteFailed')} ${text(e)}`);
        }
      },
    });
  };

  const categories = forum?.categories ?? [];
  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [forum]);
  const people = useMemo(() => mergePeople([mentionable, p.people], me?.login), [mentionable, p.people, me?.login]);
  const canPost = categories.some((c) => c.canPost);
  const notShown = more ? Math.max(0, total - (topics?.length ?? 0)) : 0;
  const ready = forum?.ready ?? false;
  const polls = pollCategory(categories);
  const counts = useMemo(() => unreadCounts(p.read, [...p.known, ...known(topics ?? [])]), [p.read, p.known, topics]);
  const listed = found ?? topics;
  const openNumber = (n: number) => {
    const hit = [...(topics ?? []), ...(found ?? [])].find((x) => x.number === n);
    if (hit) setOpen(hit);
    return !!hit;
  };
  const unreadAttr = (n: number | undefined) => (n ? { 'data-unread': String(n), title: t('forumUnread', n) } : {});

  return (
    <section className={`forum ${open ? 'has-open' : ''}`} aria-label={t('discussion')}>
      <header className="forum__bar">
        <h2>{t('discussion')}</h2>
        {ready && categories.length > 0 && (
          <div className="forum__cats" role="group" aria-label={t('forumCategory')}>
            <button
              className={`chip chip--plain ${category === null && !decisions ? 'is-on' : ''}`}
              aria-pressed={category === null && !decisions}
              {...unreadAttr(counts.all)}
              onClick={() => setCategory(null)}
            >
              {t('forumAll')}
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                className={`chip chip--plain ${category === c.id && !decisions ? 'is-on' : ''}`}
                aria-pressed={category === c.id && !decisions}
                title={c.description || undefined}
                data-unread={counts.byCategory.get(c.id) || undefined}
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
        <button className="btn btn--primary" disabled={!ready || !canPost} onClick={() => setWriting({ preset: null, after: null })}>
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
      {notice && (
        <p className="problem forum__note forum__notice" role="alert">
          {notice}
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
            <div className="forum__tools">
              <form
                className="forum__search"
                role="search"
                onSubmit={(e) => e.preventDefault()}
              >
                <input
                  type="search"
                  value={words}
                  aria-label={t('forumSearch')}
                  placeholder={t('forumSearchHint')}
                  onChange={(e) => setWords(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && words && (e.stopPropagation(), setWords(''))}
                />
                {words && (
                  <button type="button" className="btn btn--quiet forum__clear" aria-label={t('forumSearchClear')} title={t('forumSearchClear')} onClick={() => setWords('')}>
                    ✕
                  </button>
                )}
              </form>
              <div className="forum__filters">
                <button className={`chip chip--plain forum__decisions ${decisions ? 'is-on' : ''}`} aria-pressed={decisions} onClick={() => setDecisions(!decisions)}>
                  <span aria-hidden="true">✓ </span>
                  {t('forumDecisions')}
                </button>
                <button className="linkish forum__readall" disabled={counts.all === 0} onClick={() => p.markRead([...p.known, ...known(topics ?? [])])}>
                  {t('forumMarkAllRead')}
                </button>
                {polls && repo && !demo && (
                  <a className="linkish forum__poll" href={newPollUrl(repo, polls.slug)} target="_blank" rel="noreferrer" title={t('forumNewPollHint')}>
                    {t('forumNewPoll')}
                  </a>
                )}
              </div>
            </div>
            {found !== null && (
              <p className="muted forum__found" role="status">
                {t('forumFound', found.length)}
              </p>
            )}
            {searching && found === null && <p className="muted forum__found">{t('forumSearching')}</p>}
            {searchError && (
              <p className="problem forum__found" role="alert">
                {t('forumSearchFailed')} {searchError}
              </p>
            )}
            {listed === null && !loadError && <p className="muted">{t('loading')}</p>}
            {found === null && topics !== null && topics.length === 0 && (
              <p className="muted">{t(decisions ? 'forumDecisionsEmpty' : category ? 'forumEmptyCat' : 'forumEmpty')}</p>
            )}
            <ul>
              {(listed ?? []).map((x) => {
                const c = x.categoryId ? byId.get(x.categoryId) : null;
                const unread = isUnread(p.read, x) && open?.id !== x.id;
                return (
                  <li key={x.id}>
                    <button
                      className={`topic ${open?.id === x.id ? 'is-on' : ''} ${unread ? 'is-unread' : ''}`}
                      aria-current={open?.id === x.id ? 'true' : undefined}
                      title={unread ? t('forumUnreadTopic') : undefined}
                      onClick={() => setOpen(x)}
                    >
                      <span className="topic__title">{x.title}</span>
                      <span className="topic__meta">
                        {x.closed && <span className="thread__tag">{t('forumClosed')}</span>}
                        {x.poll && (
                          <span className="topic__poll" title={t('forumPollMark')} aria-label={t('forumPollMark')}>
                            📊
                          </span>
                        )}
                        {c && (
                          <span className="topic__cat">
                            <CategoryName c={c} />
                          </span>
                        )}
                        <span>{x.author?.login ?? '—'}</span>
                        <time dateTime={x.updatedAt}>{formatWhen(x.updatedAt, lang)}</time>
                      </span>
                      {decisions && x.decision && <DecisionLine d={x.decision} lang={lang} t={t} />}
                      <span className="topic__n" title={t('forumAnswers', x.answers)} aria-label={t('forumAnswers', x.answers)}>
                        {x.answers}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {more && found === null && (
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
              stamp={p.stamp + poke}
              canWrite={p.canWrite(open.repo)}
              load={p.loadTopic}
              send={p.send}
              edit={p.edit}
              editMessage={p.editMessage}
              vote={p.vote}
              react={p.react}
              decide={p.decide}
              onBranch={branch}
              onTask={task}
              openNumber={openNumber}
              onTopic={keep}
              onClose={() => setOpen(null)}
            />
          ) : (
            <p className="muted forum__pick">{t('forumPick')}</p>
          )}
        </div>
      )}

      {writing && (
        <TopicForm
          categories={categories}
          lookingAt={category}
          people={people}
          demo={demo}
          t={t}
          preset={writing.preset}
          onPost={post}
          onClose={() => setWriting(null)}
        />
      )}
    </section>
  );
}

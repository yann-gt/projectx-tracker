import { useEffect, useMemo, useRef, useState } from 'react';
import { formatWhen, type Lang, type T } from '../i18n.ts';
import { isAbout, REQUEST_LABEL } from '../requests.ts';
import type { ClaudeRequest, RequestList, Task } from '../types.ts';
import { renderMessage } from './Conversation.tsx';
import { Avatar } from './bits.tsx';

// A request being written survives closing the panel or looking at another task, until the page is reloaded.
const drafts = new Map<string, string>();
const NOBODY: ReadonlySet<string> = new Set();

interface Props {
  task: Task;
  /** Shown or not: the panel keeps its place behind the other tab. */
  hidden: boolean;
  demo: boolean;
  lang: Lang;
  t: T;
  load: (task: Task, fresh?: boolean) => Promise<RequestList>;
  send: (task: Task, text: string) => Promise<ClaudeRequest>;
  /** Told how many requests this task has, for the tab's label. */
  onCount: (n: number) => void;
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Prose({ body }: { body: string }) {
  const html = useMemo(() => renderMessage(body, NOBODY, null), [body]);
  return <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
}

function Who({ person, at, url, lang, t, you }: { person: ClaudeRequest['author']; at: string; url: string; lang: Lang; t: T; you: boolean }) {
  const when = <time dateTime={at}>{formatWhen(at, lang)}</time>;
  return (
    <>
      {person && <Avatar person={person} size={20} />}
      <b>{person?.login ?? '—'}</b>
      {you && <span className="msg__you">{t('convYou')}</span>}
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title={t('reqOpen')}>
          {when}
        </a>
      ) : (
        when
      )}
    </>
  );
}

export function Requests({ task, hidden, demo, lang, t, load, send, onCount }: Props) {
  const [list, setList] = useState<ClaudeRequest[] | null>(null);
  const [ready, setReady] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [draft, setDraftState] = useState(() => drafts.get(task.id) ?? '');
  const alive = useRef(true);
  const now = useRef({ task, load, onCount });
  now.current = { task, load, onCount };

  const setDraft = (value: string) => {
    setDraftState(value);
    if (value) drafts.set(task.id, value);
    else drafts.delete(task.id);
  };

  const read = async (fresh: boolean) => {
    try {
      const all = await now.current.load(now.current.task, fresh);
      if (!alive.current) return;
      setReady(all.ready);
      // oldest first, like the conversation: the box to write in sits under the latest one
      setList(all.requests.filter((r) => isAbout(r, now.current.task)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      setLoadError(null);
    } catch (e) {
      if (alive.current) setLoadError(text(e));
    }
  };

  // Read when the task opens, and again each time the tab is shown. The data source keeps a
  // copy for half a minute, so flipping between tabs does not ask GitHub every time.
  useEffect(() => {
    alive.current = true;
    if (!hidden || list === null) read(false);
    return () => {
      alive.current = false;
    };
    // The panel mounts this component afresh for each task.
  }, [hidden]);

  const count = list?.length ?? 0;
  useEffect(() => {
    if (list !== null) now.current.onCount(count);
  }, [list, count]);

  const submit = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setSendError(null);
    try {
      const made = await send(task, body);
      if (!alive.current) return;
      setList((shown) => [...(shown ?? []).filter((r) => r.id !== made.id), made]);
      setDraft('');
    } catch (e) {
      if (alive.current) setSendError(text(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return (
    <div className="req" hidden={hidden} role="tabpanel" id="panel-claude" aria-labelledby="tab-claude">
      <p className="muted req__intro">{t(demo ? 'reqIntroDemo' : 'reqIntro')}</p>

      {list === null && !loadError && <p className="muted">{t('loading')}</p>}
      {loadError && (
        <p className="problem" role="alert">
          {t('reqLoadFailed')} {loadError}{' '}
          <button className="btn" onClick={() => read(true)}>
            {t('convRetry')}
          </button>
        </p>
      )}
      {list !== null && !ready && (
        <p className="problem" role="status">
          {t('reqNotReady')} <code>{REQUEST_LABEL}</code>
        </p>
      )}
      {list !== null && ready && list.length === 0 && !loadError && <p className="muted">{t('reqEmpty')}</p>}

      <ul className="req__list">
        {(list ?? []).map((r) => (
          <li key={r.id} className={r.open ? 'request' : 'request request--handled'}>
            <div className="msg__who">
              <Who person={r.author} at={r.createdAt} url={r.url} lang={lang} t={t} you={r.mine} />
            </div>
            <Prose body={r.text} />
            <span className={`state state--${r.open ? 'doing' : 'done'} request__state`}>
              <i aria-hidden="true" />
              {t(r.open ? 'reqWaiting' : 'reqHandled')}
              {r.number > 0 && !demo ? ` · #${r.number}` : ''}
            </span>
            {r.answers.length > 0 && (
              <ul className="request__answers">
                {r.answers.map((a) => (
                  <li key={a.id}>
                    <div className="msg__who">
                      <span className="request__label">{t('reqAnswer')}</span>
                      <Who person={a.author} at={a.createdAt} url={a.url} lang={lang} t={t} you={false} />
                    </div>
                    <Prose body={a.body} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      {ready && (
        <form
          className="conv__box"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="conv__field">
            <textarea
              value={draft}
              rows={3}
              placeholder={t('reqPlaceholder')}
              aria-label={t('reqPlaceholder')}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
          </div>
          <div className="conv__foot">
            <span className="muted">{t('reqHint')}</span>
            <button className="btn btn--primary" disabled={busy || !draft.trim()}>
              {t('reqSend')}
            </button>
          </div>
        </form>
      )}
      {sendError && (
        <p className="problem" role="alert">
          {t('reqSendFailed')} {sendError}
        </p>
      )}
    </div>
  );
}

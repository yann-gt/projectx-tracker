import { useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { GraphInfo } from '../graph.ts';
import type { Lang, T } from '../i18n.ts';
import type { ClaudeRequest, Comment, CommentPage, Person, ProjectData, RepoActivity, RequestList, Task } from '../types.ts';
import { Avatar, Checks, StateTag } from './bits.tsx';
import { Conversation } from './Conversation.tsx';
import { Requests } from './Requests.tsx';

export interface DetailActions {
  select: (id: string) => void;
  close: () => void;
  setStatus: (task: Task, optionId: string) => void;
  setDate: (task: Task, which: 'start' | 'due', date: string | null) => void;
  setOpen: (task: Task, open: boolean) => void;
  link: (blockedId: string, blockerId: string) => void;
  unlink: (blockedId: string, blockerId: string) => void;
  assign: (task: Task, person: Person, on: boolean) => void;
  loadComments: (task: Task, earlier?: string | null) => Promise<CommentPage>;
  loadMentionable: (task: Task) => Promise<Person[]>;
  addComment: (task: Task, body: string) => Promise<Comment>;
  setCommentCount: (task: Task, total: number) => void;
  loadRequests: (task: Task, fresh?: boolean) => Promise<RequestList>;
  createRequest: (task: Task, text: string) => Promise<ClaudeRequest>;
  createBranch: (task: Task, name: string) => Promise<string>;
}

interface Props {
  task: Task;
  project: ProjectData;
  info: GraphInfo;
  repo: RepoActivity | null;
  me: Person | null;
  demo: boolean;
  lang: Lang;
  t: T;
  actions: DetailActions;
}

function html(md: string): string {
  return DOMPurify.sanitize(marked.parse(md, { gfm: true, async: false }) as string);
}

type TalkTab = 'talk' | 'claude';
// The tab last used stays the one shown when another task is opened.
let lastTab: TalkTab = 'talk';

function slug(task: Task): string {
  const s = task.title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return `${task.number}-${s}`;
}

export function Detail({ task, project, info, repo, me, demo, lang, t, actions }: Props) {
  const m = info.metrics.get(task.id)!;
  const byId = useMemo(() => new Map(project.tasks.map((x) => [x.id, x])), [project.tasks]);
  const panel = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [branch, setBranch] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTabState] = useState<TalkTab>(lastTab);
  const [asked, setAsked] = useState<number | null>(null);
  const setTab = (next: TalkTab) => {
    lastTab = next;
    setTabState(next);
  };

  useEffect(() => {
    setBranch(null);
    setProblem(null);
    setAsked(null);
  }, [task.id]);

  // The conversation sits at the end of a long panel: one click goes there, ready to write.
  const toConversation = () => {
    setTab('talk');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // after the tab has been drawn, so the box exists to take the focus
    window.requestAnimationFrame(() => {
      const section = panel.current?.querySelector('.talk');
      section?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      section?.querySelector<HTMLTextAreaElement>('.conv textarea')?.focus({ preventScroll: true });
    });
  };

  const blockers = task.blockedBy.map((id) => byId.get(id)).filter((x): x is Task => !!x);
  const blocked = (info.children.get(task.id) ?? []).map((id) => byId.get(id)).filter((x): x is Task => !!x);
  const candidates = project.tasks.filter(
    (x) => x.id !== task.id && !task.blockedBy.includes(x.id) && !m.descendants.has(x.id),
  );
  const people = repo?.people ?? [];
  const unassigned = people.filter((p) => !task.assignees.some((a) => a.id === p.id));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const TaskLink = ({ x }: { x: Task }) => (
    <button className="tasklink" onClick={() => actions.select(x.id)}>
      <StateTag state={info.metrics.get(x.id)!.state} t={t} />
      <span>{x.title}</span>
    </button>
  );

  return (
    <aside className="detail" aria-label={t('task')} ref={panel}>
      <header className="detail__head">
        <div className="detail__top">
          <span className="detail__num">
            {task.milestone ? `${t('milestone')} ` : ''}#{task.number}
          </span>
          <button
            className="btn btn--quiet detail__talk"
            onClick={toConversation}
            title={t('conversation')}
            aria-label={`${t('conversation')} (${task.commentCount})`}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
              <path
                d="M2.5 2.5h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H8l-3.5 3v-3h-2a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            {task.commentCount}
          </button>
          <span className="detail__spacer" />
          {task.url && (
            <a className="btn btn--quiet" href={task.url} target="_blank" rel="noreferrer">
              {t('openOnGitHub')}
            </a>
          )}
          <button className="btn btn--quiet" onClick={actions.close} aria-label={t('close')}>
            ✕
          </button>
        </div>
        <h2>{task.title}</h2>
        <div className="detail__state">
          <StateTag state={m.state} t={t} />
          <button className="btn" onClick={() => actions.setOpen(task, !task.open)}>
            {task.open ? t('markDone') : t('reopen')}
          </button>
        </div>
      </header>

      <p className="detail__summary">
        {m.state === 'done'
          ? t('sumDone')
          : m.upstreamOpen.length > 0
            ? t('sumWaiting', m.upstreamOpen.length)
            : m.state === 'flagged'
              ? t('sumFlagged')
              : t('sumReady')}{' '}
        {m.state !== 'done' &&
          (m.downstream.length > 0
            ? `${t('sumFrees', m.downstream.length)} ${m.directBlocks.length > 0 && m.downstream.length > m.directBlocks.length ? t('sumDirect', m.directBlocks.length) : ''}`
            : t('sumFreesNone'))}{' '}
        {m.critical && <strong>{t('onCritical')}</strong>}
      </p>

      <dl className="fields">
        <dt>{t('status')}</dt>
        <dd>
          {project.fields.status ? (
            <select
              value={task.statusOptionId ?? ''}
              onChange={(e) => actions.setStatus(task, e.target.value)}
              aria-label={t('status')}
            >
              {!task.statusOptionId && <option value="">—</option>}
              {project.fields.status.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          ) : (
            <span>{task.open ? t('st_ready') : t('st_done')}</span>
          )}
        </dd>

        <dt>{t('owners')}</dt>
        <dd className="owners">
          {task.assignees.length === 0 && <span className="muted">{t('nobody')}</span>}
          {task.assignees.map((p) => (
            <span className="owner" key={p.id}>
              <Avatar person={p} />
              {p.name || p.login}
              <button aria-label={`${t('removeLink')} ${p.login}`} onClick={() => actions.assign(task, p, false)}>
                ✕
              </button>
            </span>
          ))}
          {unassigned.length > 0 && (
            <select
              value=""
              aria-label={t('assign')}
              onChange={(e) => {
                const p = people.find((x) => x.id === e.target.value);
                if (p) actions.assign(task, p, true);
              }}
            >
              <option value="">{t('assign')}</option>
              {unassigned.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || p.login}
                </option>
              ))}
            </select>
          )}
        </dd>

        {(project.fields.start || project.fields.due) && (
          <>
            <dt>
              {t('start')} / {t('due')}
            </dt>
            <dd className="dates">
              {project.fields.start && (
                <input
                  type="date"
                  aria-label={t('start')}
                  value={task.start ?? ''}
                  onChange={(e) => actions.setDate(task, 'start', e.target.value || null)}
                />
              )}
              {project.fields.due && (
                <input
                  type="date"
                  aria-label={t('due')}
                  value={task.due ?? ''}
                  onChange={(e) => actions.setDate(task, 'due', e.target.value || null)}
                />
              )}
            </dd>
          </>
        )}

        {task.phase && (
          <>
            <dt>{t('phase')}</dt>
            <dd>{task.phase}</dd>
          </>
        )}
        {task.deliverable && (
          <>
            <dt>{t('deliverable')}</dt>
            <dd>{task.deliverable}</dd>
          </>
        )}
      </dl>

      <section>
        <h3>
          {t('waitingOn')} <span className="tally">{blockers.length + task.externalBlockedBy.length}</span>
        </h3>
        {blockers.length + task.externalBlockedBy.length === 0 && <p className="muted">{t('none')}</p>}
        <ul className="links">
          {blockers.map((x) => (
            <li key={x.id}>
              <TaskLink x={x} />
              <button className="links__x" aria-label={t('removeLink')} title={t('removeLink')} onClick={() => actions.unlink(task.id, x.id)}>
                ✕
              </button>
            </li>
          ))}
          {task.externalBlockedBy.map((x) => (
            <li key={x.id}>
              <a className="tasklink" href={x.url} target="_blank" rel="noreferrer">
                <span className={`state state--${x.open ? 'waiting' : 'done'}`}>
                  <i aria-hidden="true" />
                  {x.repo}#{x.number}
                </span>
                <span>
                  {x.title} <em className="muted">({t('outsideProject')})</em>
                </span>
              </a>
            </li>
          ))}
        </ul>
        {candidates.length > 0 && (
          <select
            className="wide"
            value=""
            aria-label={t('addBlocker')}
            onChange={(e) => e.target.value && actions.link(task.id, e.target.value)}
          >
            <option value="">{t('addBlocker')}</option>
            {candidates.map((x) => (
              <option key={x.id} value={x.id}>
                #{x.number} {x.title}
              </option>
            ))}
          </select>
        )}
      </section>

      <section>
        <h3>
          {t('holdingUp')} <span className="tally">{blocked.length}</span>
        </h3>
        {blocked.length === 0 && <p className="muted">{t('none')}</p>}
        <ul className="links">
          {blocked.map((x) => (
            <li key={x.id}>
              <TaskLink x={x} />
            </li>
          ))}
        </ul>
      </section>

      {!demo && (
        <section>
          <h3>{t('development')}</h3>
          {task.prs.length === 0 && task.branches.length === 0 && <p className="muted">{t('noPrs')}</p>}
          <ul className="links">
            {task.prs.map((pr) => (
              <li key={pr.id}>
                <a className="tasklink" href={pr.url} target="_blank" rel="noreferrer">
                  <span className={`pr pr--${pr.state.toLowerCase()}`}>
                    {pr.isDraft ? t('draft') : pr.state.toLowerCase()} #{pr.number}
                  </span>
                  <span>{pr.title}</span>
                </a>
                <Checks state={pr.checks} t={t} />
              </li>
            ))}
            {[...task.branches, ...(branch && !task.branches.includes(branch) ? [branch] : [])].map((b) => (
              <li key={b}>
                <code>{b}</code>
              </li>
            ))}
          </ul>
          {repo?.canPush && repo.headOid && task.open && !branch && task.branches.length === 0 && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => run(async () => setBranch(await actions.createBranch(task, slug(task))))}
            >
              {t('createBranch')}
            </button>
          )}
          {problem && <p className="problem">{problem}</p>}
        </section>
      )}

      <section>
        <h3>{t('notes')}</h3>
        {task.body.trim() ? (
          <div className="prose" dangerouslySetInnerHTML={{ __html: html(task.body) }} />
        ) : (
          <p className="muted">{t('noNotes')}</p>
        )}
      </section>

      <section className="talk">
        <div className="tabs" role="tablist">
          <button
            role="tab"
            id="tab-talk"
            aria-controls="panel-talk"
            aria-selected={tab === 'talk'}
            className={tab === 'talk' ? 'is-on' : ''}
            onClick={() => setTab('talk')}
          >
            {t('conversation')} <span className="tally">{task.commentCount}</span>
          </button>
          <button
            role="tab"
            id="tab-claude"
            aria-controls="panel-claude"
            aria-selected={tab === 'claude'}
            className={tab === 'claude' ? 'is-on' : ''}
            onClick={() => setTab('claude')}
          >
            {t('reqTab')} {asked !== null && <span className="tally">{asked}</span>}
          </button>
        </div>
        <Conversation
          key={task.id}
          task={task}
          hidden={tab !== 'talk'}
          me={me}
          people={people}
          live={!demo}
          lang={lang}
          t={t}
          load={actions.loadComments}
          loadMentionable={actions.loadMentionable}
          send={actions.addComment}
          onTotal={actions.setCommentCount}
        />
        <Requests
          key={`claude-${task.id}`}
          task={task}
          hidden={tab !== 'claude'}
          demo={demo}
          lang={lang}
          t={t}
          load={actions.loadRequests}
          send={actions.createRequest}
          onCount={setAsked}
        />
      </section>
    </aside>
  );
}

import { useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { GraphInfo } from '../graph.ts';
import { formatDate, type Lang, type T } from '../i18n.ts';
import type { Comment, Person, ProjectData, RepoActivity, Task } from '../types.ts';
import { Avatar, Checks, StateTag } from './bits.tsx';

export interface DetailActions {
  select: (id: string) => void;
  close: () => void;
  setStatus: (task: Task, optionId: string) => void;
  setDate: (task: Task, which: 'start' | 'due', date: string | null) => void;
  setOpen: (task: Task, open: boolean) => void;
  link: (blockedId: string, blockerId: string) => void;
  unlink: (blockedId: string, blockerId: string) => void;
  assign: (task: Task, person: Person, on: boolean) => void;
  loadComments: (task: Task) => Promise<Comment[]>;
  addComment: (task: Task, body: string) => Promise<Comment>;
  createBranch: (task: Task, name: string) => Promise<string>;
}

interface Props {
  task: Task;
  project: ProjectData;
  info: GraphInfo;
  repo: RepoActivity | null;
  demo: boolean;
  lang: Lang;
  t: T;
  actions: DetailActions;
}

function html(md: string): string {
  return DOMPurify.sanitize(marked.parse(md, { gfm: true, async: false }) as string);
}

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

export function Detail({ task, project, info, repo, demo, lang, t, actions }: Props) {
  const m = info.metrics.get(task.id)!;
  const byId = useMemo(() => new Map(project.tasks.map((x) => [x.id, x])), [project.tasks]);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [branch, setBranch] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    setComments(null);
    setDraft('');
    setBranch(null);
    setProblem(null);
  }, [task.id]);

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
    <aside className="detail" aria-label={t('task')}>
      <header className="detail__head">
        <div className="detail__top">
          <span className="detail__num">
            {task.milestone ? `${t('milestone')} ` : ''}#{task.number}
          </span>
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

      <section>
        <h3>{t('comments')}</h3>
        {comments === null && task.commentCount > 0 && (
          <button className="btn" disabled={busy} onClick={() => run(async () => setComments(await actions.loadComments(task)))}>
            {t('loadComments', task.commentCount)}
          </button>
        )}
        <ul className="comments">
          {(comments ?? []).map((c) => (
            <li key={c.id}>
              <div className="comments__who">
                {c.author && <Avatar person={c.author} size={18} />}
                <b>{c.author?.login ?? '—'}</b>
                <time>{formatDate(c.createdAt, lang)}</time>
              </div>
              <div className="prose" dangerouslySetInnerHTML={{ __html: html(c.body) }} />
            </li>
          ))}
        </ul>
        <form
          className="commentbox"
          onSubmit={(e) => {
            e.preventDefault();
            const body = draft.trim();
            if (!body) return;
            run(async () => {
              const c = await actions.addComment(task, body);
              setComments((prev) => [...(prev ?? []), c]);
              setDraft('');
            });
          }}
        >
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('addComment')} rows={2} />
          <button className="btn btn--primary" disabled={busy || !draft.trim()}>
            {t('send')}
          </button>
        </form>
        {problem && <p className="problem">{problem}</p>}
      </section>
    </aside>
  );
}

import type { GraphInfo } from '../graph.ts';
import { formatDate, type Lang, type T } from '../i18n.ts';
import type { Person, ProjectData, RepoActivity, Task } from '../types.ts';
import { Avatar, Checks, phaseColor, type Theme } from './bits.tsx';

export interface Filters {
  phase: string | null; // option id
  person: string | null; // person id
}

interface Props {
  project: ProjectData;
  info: GraphInfo;
  people: Person[];
  filters: Filters;
  matches: (t: Task) => boolean;
  tab: 'plan' | 'code';
  showCritical: boolean;
  repos: (RepoActivity | { error: string; name: string })[] | null;
  demo: boolean;
  lang: Lang;
  theme: Theme;
  t: T;
  setTab: (tab: 'plan' | 'code') => void;
  setFilters: (f: Filters) => void;
  setShowCritical: (on: boolean) => void;
  select: (id: string) => void;
}

export function Rail(p: Props) {
  const { project, info, t } = p;
  const tasks = project.tasks;
  const done = tasks.filter((x) => info.metrics.get(x.id)!.state === 'done').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const phases = project.fields.phase?.options ?? [];

  const shown = tasks.filter(p.matches);
  const ready = shown
    .filter((x) => ['ready', 'doing'].includes(info.metrics.get(x.id)!.state))
    .sort((a, b) => info.metrics.get(b.id)!.downstream.length - info.metrics.get(a.id)!.downstream.length);
  const blockers = shown
    .filter((x) => info.metrics.get(x.id)!.state !== 'done' && info.metrics.get(x.id)!.downstream.length > 0)
    .sort((a, b) => info.metrics.get(b.id)!.downstream.length - info.metrics.get(a.id)!.downstream.length)
    .slice(0, 6);
  const max = blockers.length ? info.metrics.get(blockers[0].id)!.downstream.length : 1;

  const Row = ({ x, right }: { x: Task; right: string }) => (
    <li>
      <button className="row" onClick={() => p.select(x.id)}>
        <span className={`dot dot--${info.metrics.get(x.id)!.state}`} aria-hidden="true" />
        <span className="row__title">{x.title}</span>
        <span className="row__right">{right}</span>
      </button>
    </li>
  );

  return (
    <nav className="rail">
      <div className="tabs" role="tablist">
        {(['plan', 'code'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={p.tab === k} className={p.tab === k ? 'is-on' : ''} onClick={() => p.setTab(k)}>
            {t(k)}
          </button>
        ))}
      </div>

      {p.tab === 'plan' ? (
        <div className="rail__body">
          <section>
            <h3>{t('progress')}</h3>
            <p className="bignum">
              {done}
              <small>
                /{tasks.length} {t('doneOf')}
              </small>
            </p>
            <div className="bar" role="img" aria-label={`${pct}%`}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <ul className="phases">
              {phases.map((ph, i) => {
                const mine = tasks.filter((x) => x.phaseOptionId === ph.id);
                const d = mine.filter((x) => info.metrics.get(x.id)!.state === 'done').length;
                const on = p.filters.phase === ph.id;
                return (
                  <li key={ph.id}>
                    <button
                      className={`phase ${on ? 'is-on' : ''}`}
                      aria-pressed={on}
                      onClick={() => p.setFilters({ ...p.filters, phase: on ? null : ph.id })}
                    >
                      <i style={{ background: phaseColor(i, p.theme) }} aria-hidden="true" />
                      <span>{ph.name}</span>
                      <span className="phase__n">
                        {d}/{mine.length}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {p.people.length > 0 && (
              <div className="people">
                {p.people.map((who) => {
                  const on = p.filters.person === who.id;
                  return (
                    <button
                      key={who.id}
                      className={`chip ${on ? 'is-on' : ''}`}
                      aria-pressed={on}
                      onClick={() => p.setFilters({ ...p.filters, person: on ? null : who.id })}
                    >
                      <Avatar person={who} size={18} />
                      {who.name || who.login}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section>
            <h3>
              {t('canStart')} <span className="tally">{ready.length}</span>
            </h3>
            {ready.length === 0 ? (
              <p className="muted">{t('canStartEmpty')}</p>
            ) : (
              <ul className="rows">
                {ready.map((x) => {
                  const n = info.metrics.get(x.id)!.downstream.length;
                  return <Row key={x.id} x={x} right={n ? t('frees', n) : ''} />;
                })}
              </ul>
            )}
          </section>

          <section>
            <h3>{t('topBlockers')}</h3>
            {blockers.length === 0 ? (
              <p className="muted">{t('topBlockersEmpty')}</p>
            ) : (
              <ul className="rows rows--bars">
                {blockers.map((x) => {
                  const n = info.metrics.get(x.id)!.downstream.length;
                  return (
                    <li key={x.id}>
                      <button className="row row--bar" onClick={() => p.select(x.id)}>
                        <span className="row__title">{x.title}</span>
                        <span className="row__right">{n}</span>
                        <span className="row__meter" style={{ width: `${(n / max) * 100}%` }} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section>
            <h3>{t('longestChain')}</h3>
            <p className="chain">
              <b>{t('steps', info.criticalPath.length)}</b>
              <button className="btn" aria-pressed={p.showCritical} onClick={() => p.setShowCritical(!p.showCritical)}>
                {p.showCritical ? t('hideChain') : t('showChain')}
              </button>
            </p>
          </section>

          {project.drafts > 0 && <p className="muted rail__note">{t('drafts', project.drafts)}</p>}
        </div>
      ) : (
        <div className="rail__body">
          {p.demo && <p className="muted">{t('codeDemo')}</p>}
          {!p.demo && p.repos === null && <p className="muted">{t('loading')}</p>}
          {!p.demo &&
            (p.repos ?? []).map((r) =>
              'error' in r ? (
                <section key={r.name}>
                  <h3>{r.name}</h3>
                  <p className="problem">{r.error}</p>
                </section>
              ) : (
                <section key={r.repo.id}>
                  <h3>
                    <a href={r.repo.url} target="_blank" rel="noreferrer">
                      {r.repo.nameWithOwner}
                    </a>
                  </h3>
                  <h4>{t('openPulls')}</h4>
                  {r.pulls.length === 0 && <p className="muted">{t('noPulls')}</p>}
                  <ul className="rows">
                    {r.pulls.map((pr) => {
                      const linked = project.tasks.filter((x) => pr.closes.includes(x.id));
                      return (
                        <li key={pr.id} className="pull">
                          <a href={pr.url} target="_blank" rel="noreferrer">
                            #{pr.number} {pr.title}
                          </a>
                          <div className="pull__meta">
                            {pr.isDraft && <span className="pr pr--draft">{t('draft')}</span>}
                            <Checks state={pr.checks} t={t} />
                            <span className="muted">{pr.author}</span>
                          </div>
                          {linked.map((x) => (
                            <button key={x.id} className="pull__task" onClick={() => p.select(x.id)}>
                              {t('closesTask')} #{x.number} {x.title}
                            </button>
                          ))}
                        </li>
                      );
                    })}
                  </ul>
                  <h4>
                    {t('recentCommits')} {r.defaultBranch && <code>{r.defaultBranch}</code>}
                  </h4>
                  {r.commits.length === 0 && <p className="muted">{t('noCommits')}</p>}
                  <ul className="rows">
                    {r.commits.map((c) => (
                      <li key={c.oid} className="pull">
                        <a href={c.url} target="_blank" rel="noreferrer">
                          {c.message}
                        </a>
                        <div className="pull__meta">
                          <Checks state={c.checks} t={t} />
                          <span className="muted">
                            {c.author} {formatDate(c.date, p.lang)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ),
            )}
        </div>
      )}
    </nav>
  );
}

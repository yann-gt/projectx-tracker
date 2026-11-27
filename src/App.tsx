import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar } from './components/Calendar.tsx';
import { Detail, type DetailActions } from './components/Detail.tsx';
import { Discussion } from './components/Discussion.tsx';
import { LangSwitch, Login, ThemeSwitch } from './components/Login.tsx';
import { MapView } from './components/MapView.tsx';
import { NewTaskDialog } from './components/NewTask.tsx';
import { Rail, type Filters } from './components/Rail.tsx';
import { Avatar, phaseColor, type Theme } from './components/bits.tsx';
import { DemoSource } from './demo.ts';
import {
  beginSignIn,
  completeSignIn,
  devCliSession,
  loadConfig,
  readSession,
  saveSession,
  TOKEN_SIGN_IN,
  type AppConfig,
  type Session,
} from './github/auth.ts';
import { GitHubSource, SignedOutError } from './github/source.ts';
import { analyse, statusCategory, wouldLoop } from './graph.ts';
import { initialLang, rememberLang, translator, type Lang } from './i18n.ts';
import type { DataSource, NewTask, Person, ProjectData, ProjectRef, RepoActivity, Task } from './types.ts';

type RepoResult = RepoActivity | { error: string; name: string };

const LAST_PROJECT = 'pxh.project';
const LAST_VIEW = 'pxh.view';
const VIEWS = ['map', 'calendar', 'discussion'] as const;
type View = (typeof VIEWS)[number];

function initialView(): View {
  try {
    const saved = localStorage.getItem(LAST_VIEW);
    return VIEWS.find((v) => v === saved) ?? 'map';
  } catch {
    return 'map';
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [lang, setLangState] = useState<Lang>(initialLang);
  const t = useMemo(() => translator(lang), [lang]);
  const [source, setSource] = useState<DataSource | null>(null);
  const [me, setMe] = useState<Person | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectRef[] | null>(null);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>({ phase: null, person: null });
  const [showCritical, setShowCritical] = useState(false);
  const [tab, setTab] = useState<'plan' | 'code'>('plan');
  const [repos, setRepos] = useState<RepoResult[] | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [view, setViewState] = useState<View>(initialView);
  // goes up each time the board is read from GitHub, so the calendar and the discussion read theirs again too
  const [stamp, setStamp] = useState(0);
  const projectRef = useRef<ProjectData | null>(null);
  projectRef.current = project;

  const [theme, setThemeState] = useState<Theme>(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'));
  const setTheme = (next: Theme) => {
    setThemeState(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('pxh.theme', next);
    } catch {
      /* ignore */
    }
  };

  const setView = (next: View) => {
    setViewState(next);
    try {
      localStorage.setItem(LAST_VIEW, next);
    } catch {
      /* ignore */
    }
  };

  const setLang = (l: Lang) => {
    setLangState(l);
    rememberLang(l);
  };
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const flash = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 6000);
  }, []);

  const reset = useCallback(() => {
    setSource(null);
    setMe(null);
    setProjects(null);
    setProject(null);
    setRepos(null);
    setSelectedId(null);
    setError(null);
  }, []);

  const openProject = useCallback(async (src: DataSource, ref: ProjectRef) => {
    setLoading(true);
    setError(null);
    try {
      const data = await src.loadProject(ref);
      setProject(data);
      setStamp((n) => n + 1);
      setSelectedId((cur) => (cur && data.tasks.some((x) => x.id === cur) ? cur : null));
      try {
        localStorage.setItem(LAST_PROJECT, ref.id);
      } catch {
        /* ignore */
      }
      setRepos(null);
      Promise.all(
        data.repos.map((r) =>
          src.loadRepo(r).catch((e): RepoResult => ({ error: message(e), name: r.nameWithOwner })),
        ),
      ).then(setRepos);
    } catch (e) {
      if (!(e instanceof SignedOutError)) setError(message(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const connect = useCallback(
    async (src: DataSource, cfg: AppConfig) => {
      setSource(src);
      setAuthError(null);
      setLoading(true);
      try {
        setMe(await src.viewer());
        const list = await src.listProjects();
        setProjects(list);
        let last: string | null = null;
        try {
          last = localStorage.getItem(LAST_PROJECT);
        } catch {
          /* ignore */
        }
        const preferred =
          list.find((p) => p.id === last) ??
          list.find((p) => p.owner === cfg.defaultProject?.owner && p.number === cfg.defaultProject?.number) ??
          list[0];
        if (preferred) await openProject(src, preferred);
      } catch (e) {
        if (src.kind === 'github') saveSession(null);
        reset();
        setAuthError(message(e));
      } finally {
        setLoading(false);
      }
    },
    [openProject, reset],
  );

  const github = useCallback(
    (cfg: AppConfig, session: Session) =>
      new GitHubSource(cfg, session, () => {
        reset();
        setAuthError('Your GitHub session ended. Sign in again.');
      }),
    [reset],
  );

  // Boot: read config, finish a sign-in if GitHub just redirected back, or resume a saved session.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      const cfg = await loadConfig();
      setConfig(cfg);
      document.title = cfg.appName;
      let session: Session | null = null;
      try {
        session = await completeSignIn(cfg);
      } catch (e) {
        setAuthError(message(e));
      }
      // The GitHub CLI's sign-in is asked for afresh each time, so a stale copy is never reused.
      session ??= (await devCliSession()) ?? readSession();
      if (session) await connect(github(cfg, session), cfg);
    })();
  }, [connect, github]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creating) setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [creating]);

  const info = useMemo(() => (project ? analyse(project.tasks) : null), [project]);
  const selected = project?.tasks.find((x) => x.id === selectedId) ?? null;

  const people = useMemo(() => {
    const m = new Map<string, Person>();
    project?.tasks.forEach((x) => x.assignees.forEach((a) => m.set(a.id, a)));
    return [...m.values()].sort((a, b) => a.login.localeCompare(b.login));
  }, [project]);

  // everyone the page knows for this board: the owners of its tasks and the people who can own one
  const everyone = useMemo(() => {
    const m = new Map<string, Person>(people.map((x) => [x.login.toLowerCase(), x]));
    repos?.forEach((r) => 'people' in r && r.people.forEach((x) => m.has(x.login.toLowerCase()) || m.set(x.login.toLowerCase(), x)));
    return [...m.values()];
  }, [people, repos]);

  const matches = useCallback(
    (x: Task) =>
      (!filters.phase || x.phaseOptionId === filters.phase) &&
      (!filters.person || x.assignees.some((a) => a.id === filters.person)),
    [filters],
  );
  const phaseIds = useMemo(() => (project?.fields.phase?.options ?? []).map((o) => o.id), [project]);
  const colorOf = useCallback((x: Task) => phaseColor(x.phaseOptionId ? phaseIds.indexOf(x.phaseOptionId) : -1, theme), [phaseIds, theme]);
  const lanes = useMemo(
    () => [
      ...(project?.fields.phase?.options ?? []).map((o, i) => ({ key: o.id, label: o.name, color: phaseColor(i, theme) })),
      { key: '', label: '—', color: phaseColor(-1, theme) },
    ],
    [project, theme],
  );
  const laneOf = useCallback((x: Task) => (x.phaseOptionId && phaseIds.includes(x.phaseOptionId) ? x.phaseOptionId : ''), [phaseIds]);

  // Apply a change on screen right away, send it to GitHub, and put things back if GitHub refuses.
  const commit = useCallback(
    async (change: (x: Task) => Task, ids: string[], remote: () => Promise<void>) => {
      const before = projectRef.current?.tasks;
      if (!before) return;
      setProject((p) => p && { ...p, tasks: p.tasks.map((x) => (ids.includes(x.id) ? change(x) : x)) });
      try {
        await remote();
      } catch (e) {
        if (e instanceof SignedOutError) return;
        setProject((p) => p && { ...p, tasks: before });
        flash(`${t('failed')} ${message(e)}`);
      }
    },
    [flash, t],
  );

  if (!config) return <div className="boot">{t('loading')}</div>;

  if (!source) {
    return (
      <Login
        config={config}
        lang={lang}
        t={t}
        error={authError}
        setLang={setLang}
        theme={theme}
        setTheme={setTheme}
        signIn={() => beginSignIn(config)}
        useToken={(token) => {
          if (!TOKEN_SIGN_IN) return;
          const session: Session = { token, via: 'token' };
          saveSession(session);
          connect(github(config, session), config);
        }}
        openDemo={() => connect(new DemoSource(), config)}
      />
    );
  }

  const demo = source.kind === 'demo';
  const repoOf = (task: Task): RepoActivity | null =>
    (repos?.find((r) => 'repo' in r && r.repo.id === task.repoId) as RepoActivity | undefined) ?? null;

  const link = (blockedId: string, blockerId: string) => {
    const p = projectRef.current;
    if (!p) return;
    const blocked = p.tasks.find((x) => x.id === blockedId);
    const blocker = p.tasks.find((x) => x.id === blockerId);
    if (!blocked || !blocker || blocked.blockedBy.includes(blockerId)) return;
    if (wouldLoop(p.tasks, blockedId, blockerId)) return flash(t('loopError'));
    commit((x) => ({ ...x, blockedBy: [...x.blockedBy, blockerId] }), [blockedId], () =>
      source.addDependency(blocked, blocker),
    );
  };

  const unlink = (blockedId: string, blockerId: string) => {
    const p = projectRef.current;
    const blocked = p?.tasks.find((x) => x.id === blockedId);
    const blocker = p?.tasks.find((x) => x.id === blockerId);
    if (!blocked || !blocker) return;
    commit((x) => ({ ...x, blockedBy: x.blockedBy.filter((id) => id !== blockerId) }), [blockedId], () =>
      source.removeDependency(blocked, blocker),
    );
  };

  const actions: DetailActions = {
    select: setSelectedId,
    close: () => setSelectedId(null),
    link,
    unlink,
    setStatus: (task, optionId) => {
      const p = projectRef.current!;
      const option = p.fields.status?.options.find((o) => o.id === optionId);
      if (!option) return;
      const done = statusCategory(option.name) === 'done';
      commit(
        (x) => ({ ...x, statusOptionId: option.id, statusName: option.name, open: !done }),
        [task.id],
        async () => {
          await source.setStatus(p, task, optionId);
          if (done === task.open) await source.setOpen(task, !done);
        },
      );
    },
    setOpen: (task, open) => {
      const p = projectRef.current!;
      const options = p.fields.status?.options ?? [];
      const target = open
        ? statusCategory(task.statusName) === 'done'
          ? options.find((o) => statusCategory(o.name) === 'todo')
          : undefined
        : options.find((o) => statusCategory(o.name) === 'done');
      commit(
        (x) => ({ ...x, open, ...(target ? { statusOptionId: target.id, statusName: target.name } : {}) }),
        [task.id],
        async () => {
          await source.setOpen(task, open);
          if (target && task.itemId) await source.setStatus(p, task, target.id);
        },
      );
    },
    setDate: (task, which, date) =>
      commit((x) => ({ ...x, [which]: date }), [task.id], () => source.setDate(projectRef.current!, task, which, date)),
    assign: (task, who, on) =>
      commit(
        (x) => ({ ...x, assignees: on ? [...x.assignees, who] : x.assignees.filter((a) => a.id !== who.id) }),
        [task.id],
        () => source.assign(task, who, on),
      ),
    loadComments: (task, earlier) => source.loadComments(task, earlier),
    loadMentionable: (task) => source.loadMentionable(task),
    addComment: (task, body) => source.addComment(task, body),
    setCommentCount: (task, total) =>
      setProject((p) =>
        p && p.tasks.some((x) => x.id === task.id && x.commentCount !== total)
          ? { ...p, tasks: p.tasks.map((x) => (x.id === task.id ? { ...x, commentCount: total } : x)) }
          : p,
      ),
    loadRequests: (task, fresh) => source.loadRequests(task, fresh),
    createRequest: (task, text) => source.createRequest(task, text),
    createBranch: async (task, name) => {
      const repo = repoOf(task);
      if (!repo) throw new Error(t('loading'));
      const made = await source.createBranch(task, repo, name);
      setProject((p) => p && { ...p, tasks: p.tasks.map((x) => (x.id === task.id ? { ...x, branches: [...x.branches, made] } : x)) });
      return made;
    },
  };

  const createTask = async (input: NewTask) => {
    const p = projectRef.current!;
    const task = await source.createTask(p, input);
    setProject((cur) => cur && { ...cur, tasks: [...cur.tasks, task] });
    setSelectedId(task.id);
  };

  return (
    <div className={`app ${selected ? 'has-detail' : ''}`}>
      <header className="top">
        <strong className="brand">{config.appName}</strong>
        {projects && projects.length > 0 && (
          <select
            className="top__project"
            aria-label={t('project')}
            value={project?.id ?? ''}
            onChange={(e) => {
              const ref = projects.find((p) => p.id === e.target.value);
              if (ref) {
                setFilters({ phase: null, person: null });
                openProject(source, ref);
              }
            }}
          >
            {!project && <option value="">—</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {demo ? p.title : `${p.owner} / ${p.title}`}
              </option>
            ))}
          </select>
        )}
        {project && (
          <>
            <button className="btn" disabled={loading} onClick={() => openProject(source, project)}>
              {loading ? t('loading') : t('refresh')}
            </button>
            <button className="btn btn--primary" disabled={project.repos.length === 0} onClick={() => setCreating(true)}>
              {t('newTask')}
            </button>
          </>
        )}
        {project && (
          <div className="lang views" role="group" aria-label={t('viewSwitch')}>
            {VIEWS.map((v) => (
              <button key={v} className={view === v ? 'is-on' : ''} aria-pressed={view === v} onClick={() => setView(v)}>
                {t(v)}
              </button>
            ))}
          </div>
        )}
        <span className="top__spacer" />
        <ThemeSwitch theme={theme} setTheme={setTheme} t={t} />
        <LangSwitch lang={lang} setLang={setLang} />
        {me && !demo && <Avatar person={me} size={26} />}
        <button
          className="btn btn--quiet"
          onClick={() => {
            if (!demo) saveSession(null);
            reset();
          }}
        >
          {demo ? t('leaveDemo') : t('signOut')}
        </button>
      </header>

      {demo && <div className="banner">{t('demoBanner')}</div>}
      {error && <div className="banner banner--bad">{error}</div>}

      {project && info ? (
        <div className={view === 'discussion' ? 'work work--talk' : 'work'}>
          <Rail
            project={project}
            info={info}
            people={people}
            filters={filters}
            matches={matches}
            tab={tab}
            showCritical={showCritical}
            repos={repos}
            demo={demo}
            lang={lang}
            theme={theme}
            t={t}
            setTab={setTab}
            setFilters={setFilters}
            setShowCritical={setShowCritical}
            select={setSelectedId}
          />
          {view === 'discussion' ? (
            <Discussion
              key={project.id}
              project={project}
              me={me}
              people={everyone}
              demo={demo}
              lang={lang}
              t={t}
              stamp={stamp}
              load={(categoryId, after) => source.loadForum(project, categoryId, after)}
              loadTopic={(topic, earlier) => source.loadTopic(topic, earlier)}
              loadMentionable={(where) => source.loadMentionable(where)}
              create={(input) => source.createTopic(project, input)}
              send={(topic, body, replyTo) => source.addTopicMessage(topic, body, replyTo)}
            />
          ) : view === 'calendar' ? (
            <Calendar
              key={project.id}
              project={project}
              info={info}
              selectedId={selectedId}
              matches={matches}
              colorOf={colorOf}
              demo={demo}
              lang={lang}
              t={t}
              stamp={stamp}
              onSelect={setSelectedId}
              load={(fresh) => source.loadMeetings(project, fresh)}
              create={(input) => source.createMeeting(project, input)}
              update={(meeting, input) => source.updateMeeting(meeting, input)}
              setCancelled={(meeting, cancelled) => source.setMeetingCancelled(meeting, cancelled)}
            />
          ) : (
            <MapView
              key={project.id}
              lanes={lanes}
              laneOf={laneOf}
              theme={theme}
              tasks={project.tasks}
              info={info}
              selectedId={selectedId}
              showCritical={showCritical}
              matches={matches}
              colorOf={colorOf}
              t={t}
              onSelect={setSelectedId}
              onLink={link}
              onUnlink={unlink}
            />
          )}
          {selected && (
            <Detail
              task={selected}
              project={project}
              info={info}
              repo={repoOf(selected)}
              me={me}
              demo={demo}
              lang={lang}
              t={t}
              actions={actions}
            />
          )}
        </div>
      ) : (
        <div className="boot">
          {loading ? t('loading') : projects && projects.length === 0 ? t('noProjects') : ''}
        </div>
      )}

      {creating && project && (
        <NewTaskDialog
          project={project}
          t={t}
          presetBlocker={null}
          onCreate={createTask}
          onClose={() => setCreating(false)}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

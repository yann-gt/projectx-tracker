import { useEffect, useMemo, useRef, useState } from 'react';
import type { GraphInfo } from '../graph.ts';
import type { Lang, T } from '../i18n.ts';
import { dayKey, endInstant, entriesByDay, isGoogleMeet, MEETING_LABEL, monthWeeks, type DayEntry, type MeetingInput } from '../meetings.ts';
import type { Meeting, MeetingList, ProjectData, Task } from '../types.ts';
import { clock, MeetingCard, MeetingForm } from './Meetings.tsx';

// How many entries a day shows before the rest goes behind "+ n more".
const ROOM = 4;

type Show = { meetings: boolean; due: boolean; start: boolean };
// What the calendar shows and the month it is on stay as they were when coming back from the map.
let lastShow: Show = { meetings: true, due: true, start: false };
const lastMonth = new Map<string, { year: number; month: number }>();

interface Props {
  project: ProjectData;
  info: GraphInfo;
  selectedId: string | null;
  matches: (t: Task) => boolean;
  colorOf: (t: Task) => string;
  demo: boolean;
  lang: Lang;
  t: T;
  /** Goes up each time the board is refreshed: the meetings are then read again from GitHub. */
  stamp: number;
  onSelect: (id: string) => void;
  load: (fresh?: boolean) => Promise<MeetingList>;
  create: (input: MeetingInput) => Promise<Meeting>;
  update: (meeting: Meeting, input: MeetingInput) => Promise<Meeting>;
  setCancelled: (meeting: Meeting, cancelled: boolean) => Promise<void>;
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const locale = (lang: Lang) => (lang === 'fr' ? 'fr-CA' : 'en-CA');
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const middayOf = (day: string) => new Date(`${day}T12:00:00`);

export function Calendar(p: Props) {
  const { project, info, lang, t } = p;
  const now = new Date();
  const today = dayKey(now);
  const [at, setAtState] = useState(() => lastMonth.get(project.id) ?? { year: now.getFullYear(), month: now.getMonth() });
  const [show, setShowState] = useState<Show>(lastShow);
  const [list, setList] = useState<MeetingList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ meeting: Meeting | null; day: string | null } | null>(null);
  const [wide, setWide] = useState<string | null>(null); // the day whose "+ n more" was opened
  const alive = useRef(true);
  const load = useRef(p.load);
  load.current = p.load;

  const setAt = (next: { year: number; month: number }) => {
    const d = new Date(next.year, next.month, 1);
    const tidy = { year: d.getFullYear(), month: d.getMonth() };
    lastMonth.set(project.id, tidy);
    setAtState(tidy);
    setWide(null);
  };
  const setShow = (next: Show) => {
    lastShow = next;
    setShowState(next);
  };

  const read = async (fresh: boolean) => {
    try {
      const all = await load.current(fresh);
      if (!alive.current) return;
      setList(all);
      setLoadError(null);
    } catch (e) {
      if (alive.current) setLoadError(text(e));
    }
  };

  const seen = useRef<number | null>(null);
  useEffect(() => {
    alive.current = true;
    // the first reading may use the copy kept in memory; after a refresh of the board, ask GitHub again
    read(seen.current !== null && seen.current !== p.stamp);
    seen.current = p.stamp;
    return () => {
      alive.current = false;
    };
    // The app mounts this component afresh for each project.
  }, [p.stamp]);

  const meetings = list?.meetings ?? [];
  const byId = useMemo(() => new Map(project.tasks.map((x) => [x.id, x])), [project.tasks]);
  const meetingById = useMemo(() => new Map(meetings.map((m) => [m.id, m])), [list]);
  const days = useMemo(() => entriesByDay(project.tasks, meetings, show), [project.tasks, list, show]);
  const weeks = useMemo(() => monthWeeks(at.year, at.month, lang === 'fr' ? 1 : 0), [at, lang]);
  const monthPrefix = `${at.year}-${String(at.month + 1).padStart(2, '0')}-`;
  const title = capital(new Date(at.year, at.month, 1).toLocaleDateString(locale(lang), { month: 'long', year: 'numeric' }));
  const upcoming = useMemo(
    () =>
      meetings
        .filter((m) => m.start && !m.cancelled && new Date(endInstant(m.start, m.minutes)).getTime() > Date.now())
        .sort((a, b) => a.start!.localeCompare(b.start!))[0] ?? null,
    [list],
  );
  const undated = meetings.filter((m) => !m.start);
  const opened = openId ? (meetingById.get(openId) ?? null) : null;
  const shownInMonth = weeks.flat().some((d) => d.startsWith(monthPrefix) && (days.get(d)?.length ?? 0) > 0);

  const dayLabel = (day: string, long = false) =>
    middayOf(day).toLocaleDateString(locale(lang), long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });

  const keep = (made: Meeting) =>
    setList((cur) => cur && { ...cur, meetings: [...cur.meetings.filter((m) => m.id !== made.id), made] });

  const save = async (input: MeetingInput) => {
    const before = form?.meeting ?? null;
    const made = before ? await p.update(before, input) : await p.create(input);
    if (!alive.current) return;
    keep(made);
    if (made.start) {
      const d = new Date(made.start);
      setAt({ year: d.getFullYear(), month: d.getMonth() });
    }
  };

  const entry = (e: DayEntry) => {
    const key = `${e.kind}-${e.id}`;
    if (e.kind === 'meeting') {
      const m = meetingById.get(e.id);
      if (!m) return null;
      return (
        <li key={key}>
          <button
            className={`cal__item cal__item--meeting ${m.cancelled ? 'is-off' : ''}`}
            onClick={() => setOpenId(m.id)}
            title={`${t('calMeeting')} ${clock(e.at, lang)} · ${m.title}`}
          >
            <time dateTime={e.at}>{clock(e.at, lang)}</time>
            <span>{m.title}</span>
          </button>
        </li>
      );
    }
    const x = byId.get(e.id);
    if (!x) return null;
    const state = info.metrics.get(x.id)!.state;
    const late = e.kind === 'due' && state !== 'done' && x.due! < today;
    const what = t(e.milestone ? 'milestone' : e.kind === 'due' ? 'due' : 'start');
    return (
      <li key={key}>
        <button
          className={[
            'cal__item',
            `cal__item--${e.kind}`,
            e.milestone ? 'cal__item--milestone' : '',
            state === 'done' ? 'is-done' : '',
            late ? 'is-late' : '',
            p.matches(x) ? '' : 'is-muted',
            p.selectedId === x.id ? 'is-selected' : '',
          ].join(' ')}
          style={{ ['--phase' as string]: p.colorOf(x) }}
          onClick={() => p.onSelect(x.id)}
          title={`${what}${late ? ` (${t('calLate')})` : ''} · ${x.title}`}
        >
          <i className={`dot dot--${state}`} aria-hidden="true" />
          <span>
            {e.kind === 'start' && <b className="cal__tag">{t('calStarts')} </b>}
            {x.title}
          </span>
        </button>
      </li>
    );
  };

  return (
    <section className="cal" aria-label={t('calendar')}>
      <header className="cal__bar">
        <div className="cal__nav">
          <button className="btn" onClick={() => setAt({ year: at.year, month: at.month - 1 })} aria-label={t('calPrev')} title={t('calPrev')}>
            ‹
          </button>
          <button className="btn" onClick={() => setAt({ year: now.getFullYear(), month: now.getMonth() })}>
            {t('calToday')}
          </button>
          <button className="btn" onClick={() => setAt({ year: at.year, month: at.month + 1 })} aria-label={t('calNext')} title={t('calNext')}>
            ›
          </button>
        </div>
        <h2 aria-live="polite">{title}</h2>
        <span className="top__spacer" />
        <div className="cal__show" role="group" aria-label={t('calShow')}>
          {(['meetings', 'due', 'start'] as const).map((k) => (
            <button key={k} className={`chip chip--plain ${show[k] ? 'is-on' : ''}`} aria-pressed={show[k]} onClick={() => setShow({ ...show, [k]: !show[k] })}>
              {t(`calShow_${k}`)}
            </button>
          ))}
        </div>
        <button className="btn btn--primary" disabled={!list?.ready} onClick={() => setForm({ meeting: null, day: null })}>
          {t('calNew')}
        </button>
      </header>

      {loadError && (
        <p className="problem cal__note" role="alert">
          {t('calLoadFailed')} {loadError}{' '}
          <button className="btn" onClick={() => read(true)}>
            {t('convRetry')}
          </button>
        </p>
      )}
      {list !== null && !list.ready && (
        <p className="problem cal__note" role="status">
          {t('calNotReady')} <code>{MEETING_LABEL}</code>
        </p>
      )}
      {upcoming && (
        <p className="cal__next">
          <span className="meeting__kind">{t('calNextMeeting')}</span>
          <button className="linkish" onClick={() => setOpenId(upcoming.id)}>
            <b>
              {dayLabel(dayKey(new Date(upcoming.start!)))}, {clock(upcoming.start!, lang)}
            </b>{' '}
            · {upcoming.title}
          </button>
          {list?.meetUrl && (
            <a className="btn" href={list.meetUrl} target="_blank" rel="noreferrer">
              {t(isGoogleMeet(list.meetUrl) ? 'calJoinMeet' : 'calJoin')}
            </a>
          )}
        </p>
      )}
      {undated.length > 0 && (
        <p className="cal__next cal__next--odd">
          <span>{t('calUndated', undated.length)}</span>
          {undated.map((m) => (
            <button key={m.id} className="linkish" onClick={() => setOpenId(m.id)}>
              {m.title}
            </button>
          ))}
        </p>
      )}

      <div className="cal__grid" role="table" aria-label={title}>
        <div className="cal__week cal__week--head" role="row">
          {weeks[0].map((d) => (
            <div key={d} role="columnheader">
              {capital(middayOf(d).toLocaleDateString(locale(lang), { weekday: 'short' }))}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} className="cal__week" role="row">
            {week.map((d) => {
              const entries = days.get(d) ?? [];
              const open = wide === d;
              const shown = open || entries.length <= ROOM ? entries : entries.slice(0, ROOM - 1);
              const outside = !d.startsWith(monthPrefix);
              return (
                <div
                  key={d}
                  role="cell"
                  data-day={d}
                  className={['cal__day', outside ? 'is-outside' : '', d === today ? 'is-today' : '', entries.length ? '' : 'is-empty'].join(' ')}
                >
                  <div className="cal__date">
                    <span className="cal__num" aria-hidden="true">
                      {Number(d.slice(8))}
                    </span>
                    <span className="cal__full">{capital(dayLabel(d, true))}</span>
                    <button
                      className="cal__add"
                      disabled={!list?.ready}
                      onClick={() => setForm({ meeting: null, day: d })}
                      aria-label={`${t('calNewOn')} ${dayLabel(d, true)}`}
                      title={`${t('calNewOn')} ${dayLabel(d, true)}`}
                    >
                      +
                    </button>
                  </div>
                  {entries.length > 0 && (
                    <ul className="cal__items">
                      {shown.map(entry)}
                    </ul>
                  )}
                  {entries.length > shown.length && (
                    <button className="cal__more" onClick={() => setWide(d)}>
                      {t('calMore', entries.length - shown.length)}
                    </button>
                  )}
                  {open && entries.length > ROOM && (
                    <button className="cal__more" onClick={() => setWide(null)}>
                      {t('calLess')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        {!shownInMonth && <p className="muted cal__empty">{t('calEmptyMonth')}</p>}
      </div>

      {opened && !form && (
        <MeetingCard
          meeting={opened}
          meetUrl={list?.meetUrl ?? null}
          demo={p.demo}
          lang={lang}
          t={t}
          onEdit={() => setForm({ meeting: opened, day: null })}
          onCancelled={async (cancelled) => {
            await p.setCancelled(opened, cancelled);
            if (alive.current) keep({ ...opened, cancelled });
          }}
          onClose={() => setOpenId(null)}
        />
      )}
      {form && (
        <MeetingForm
          meeting={form.meeting}
          day={form.day}
          today={today}
          demo={p.demo}
          lang={lang}
          t={t}
          onSave={save}
          onClose={() => setForm(null)}
        />
      )}
    </section>
  );
}

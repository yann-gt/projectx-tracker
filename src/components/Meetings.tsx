import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Lang, T } from '../i18n.ts';
import {
  endInstant,
  googleCalendarLink,
  instantFromLocal,
  isGoogleMeet,
  localFromInstant,
  MAX_MINUTES,
  MIN_MINUTES,
  type MeetingInput,
} from '../meetings.ts';
import type { Meeting } from '../types.ts';
import { renderMessage } from './Conversation.tsx';
import { Avatar } from './bits.tsx';

const NOBODY: ReadonlySet<string> = new Set();
const LENGTHS = [15, 30, 45, 60, 90, 120, 180];
// The time and length last chosen are offered again for the next meeting, until the page is reloaded.
let lastTime = '18:00';
let lastMinutes = 60;

const locale = (lang: Lang) => (lang === 'fr' ? 'fr-CA' : 'en-CA');
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function clock(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleTimeString(locale(lang), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

/** "Thursday 3 December 2026, 19:00 – 20:00 (CST)", where the person is. */
export function whenText(start: string, minutes: number, lang: Lang): string {
  const d = new Date(start);
  const day = d.toLocaleDateString(locale(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const zone = new Intl.DateTimeFormat(locale(lang), { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value;
  return `${day}, ${clock(start, lang)} – ${clock(endInstant(start, minutes), lang)}${zone ? ` (${zone})` : ''}`;
}

export function lengthText(minutes: number, t: T): string {
  if (minutes < 60 || minutes % 30 !== 0) return t('calMinutes', minutes);
  return minutes % 60 === 0 ? t('calHours', minutes / 60) : `${Math.floor(minutes / 60)} h 30`;
}

function Prose({ body }: { body: string }) {
  const html = useMemo(() => renderMessage(body, NOBODY, null), [body]);
  return <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A dialog over the page. Escape and a click outside close it; with `onSubmit` it is a form. */
export function Dialog({ label, onClose, children, onSubmit }: { label: string; onClose: () => void; children: ReactNode; onSubmit?: () => void }) {
  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // closes this dialog only: the task panel behind it stays open
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    onClose();
  };
  const props = { className: 'dialog meeting', role: 'dialog', 'aria-modal': true, 'aria-label': label } as const;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={keys}>
      {onSubmit ? (
        <form
          {...props}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
        </form>
      ) : (
        <div {...props} tabIndex={-1} ref={(el) => el && !el.contains(document.activeElement) && el.focus()}>
          {children}
        </div>
      )}
    </div>
  );
}

interface CardProps {
  meeting: Meeting;
  meetUrl: string | null;
  demo: boolean;
  lang: Lang;
  t: T;
  onEdit: () => void;
  onCancelled: (cancelled: boolean) => Promise<void>;
  onClose: () => void;
}

/** One meeting: when it is, how to join, what it is about. */
export function MeetingCard({ meeting, meetUrl, demo, lang, t, onEdit, onCancelled, onClose }: CardProps) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const files = useMemo(() => meeting.files.map((f) => `- ${f}`).join('\n'), [meeting.files]);
  const calendar = useMemo(() => {
    if (!meeting.start) return null;
    // the page's own address is public; it only helps people find their way back
    const page = demo ? null : `${location.origin}${location.pathname}`;
    return googleCalendarLink({ ...meeting, start: meeting.start }, meetUrl, page);
  }, [meeting, meetUrl, demo]);

  const flip = async (cancelled: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      await onCancelled(cancelled);
      setSure(false);
    } catch (e) {
      setProblem(text(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog label={meeting.title} onClose={onClose}>
      <div className="meeting__top">
        <span className="meeting__kind">{t('calMeeting')}</span>
        {meeting.cancelled && <span className="meeting__off">{t('calCancelled')}</span>}
        <span className="detail__spacer" />
        {meeting.url && (
          <a className="btn btn--quiet" href={meeting.url} target="_blank" rel="noreferrer">
            {t('openOnGitHub')}
          </a>
        )}
        <button className="btn btn--quiet" onClick={onClose} aria-label={t('close')}>
          ✕
        </button>
      </div>
      <h2 className={meeting.cancelled ? 'is-off' : ''}>{meeting.title}</h2>
      {meeting.start ? (
        <p className="meeting__when">
          <b>{whenText(meeting.start, meeting.minutes, lang)}</b>
          <span className="muted">{t('calYourTime')}</span>
        </p>
      ) : (
        <p className="problem">{t('calNoDate')}</p>
      )}

      {!meeting.cancelled && (
        <div className="meeting__join">
          {meetUrl ? (
            <a className="btn btn--primary btn--big" href={meetUrl} target="_blank" rel="noreferrer">
              {t(isGoogleMeet(meetUrl) ? 'calJoinMeet' : 'calJoin')}
            </a>
          ) : (
            <p className="muted">{t(demo ? 'calNoLinkDemo' : 'calNoLink')}</p>
          )}
          {calendar && (
            <a className="btn btn--big" href={calendar} target="_blank" rel="noreferrer">
              {t('calAddGoogle')}
            </a>
          )}
        </div>
      )}

      <section>
        <h3>{t('calAgenda')}</h3>
        {meeting.agenda ? <Prose body={meeting.agenda} /> : <p className="muted">{t('calNoAgenda')}</p>}
      </section>
      {meeting.files.length > 0 && (
        <section className="meeting__files">
          <h3>{t('calFiles')}</h3>
          <Prose body={files} />
        </section>
      )}

      {meeting.author && (
        <p className="muted meeting__by">
          <Avatar person={meeting.author} size={18} /> {t('calBy')} {meeting.author.login}
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          {t('failed')} {problem}
        </p>
      )}
      <div className="dialog__actions">
        {meeting.cancelled ? (
          <button className="btn" disabled={busy} onClick={() => flip(false)}>
            {t('calRestore')}
          </button>
        ) : sure ? (
          <>
            <span className="muted">{t('calCancelSure')}</span>
            <button className="btn" disabled={busy} onClick={() => setSure(false)}>
              {t('calKeep')}
            </button>
            <button className="btn btn--danger" disabled={busy} onClick={() => flip(true)}>
              {t('calCancelYes')}
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => setSure(true)}>
              {t('calCancelMeeting')}
            </button>
            <button className="btn btn--primary" onClick={onEdit}>
              {t('calEdit')}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

interface FormProps {
  /** The meeting being changed, or null for a new one. */
  meeting: Meeting | null;
  /** The day a new meeting starts on, when it was begun from a day of the calendar. */
  day: string | null;
  today: string;
  demo: boolean;
  lang: Lang;
  t: T;
  onSave: (input: MeetingInput) => Promise<void>;
  onClose: () => void;
}

/** The form for a new meeting, or for changing one. */
export function MeetingForm({ meeting, day, today, demo, lang, t, onSave, onClose }: FormProps) {
  const was = meeting?.start ? localFromInstant(meeting.start) : null;
  const [title, setTitle] = useState(meeting?.title ?? '');
  const [date, setDate] = useState(was?.date ?? day ?? today);
  const [time, setTime] = useState(was?.time ?? lastTime);
  const [minutes, setMinutes] = useState(meeting?.minutes ?? lastMinutes);
  const [agenda, setAgenda] = useState(meeting?.agenda ?? '');
  const [files, setFiles] = useState((meeting?.files ?? []).join('\n'));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const start = instantFromLocal(date, time);
  const lengths = LENGTHS.includes(minutes) ? LENGTHS : [...LENGTHS, minutes].sort((a, b) => a - b);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const good = !!title.trim() && !!start && minutes >= MIN_MINUTES && minutes <= MAX_MINUTES;

  const submit = async () => {
    if (!good || !start || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await onSave({ title: title.trim(), start, minutes, agenda, files: files.split(/\r?\n/) });
      lastTime = time;
      lastMinutes = minutes;
      onClose();
    } catch (e) {
      setProblem(text(e));
      setBusy(false);
    }
  };

  const label = t(meeting ? 'calEditTitle' : 'calNew');
  return (
    <Dialog label={label} onClose={onClose} onSubmit={submit}>
      <h2>{label}</h2>
      <label>
        {t('calName')}
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
      </label>
      <div className="dialog__three">
        <label>
          {t('calDate')}
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label>
          {t('calTime')}
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        </label>
        <label>
          {t('calLength')}
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {lengths.map((n) => (
              <option key={n} value={n}>
                {lengthText(n, t)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted meeting__note">
        {t('calZoneNote')} <b>{zone}</b>
        {start ? ` · ${whenText(start, minutes, lang)}` : ''}
      </p>
      <label>
        {t('calAgenda')}
        <textarea rows={5} value={agenda} onChange={(e) => setAgenda(e.target.value)} placeholder={t('calAgendaHint')} />
      </label>
      <label>
        {t('calFiles')}
        <textarea rows={3} value={files} onChange={(e) => setFiles(e.target.value)} placeholder={t('calFilesHint')} />
      </label>
      <p className="muted meeting__note">{t(demo ? 'calSaveNoteDemo' : 'calSaveNote')}</p>
      {problem && (
        <p className="problem" role="alert">
          {t('calSaveFailed')} {problem}
        </p>
      )}
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('cancel')}
        </button>
        <button className="btn btn--primary" disabled={busy || !good}>
          {t(meeting ? 'calSave' : 'calSchedule')}
        </button>
      </div>
    </Dialog>
  );
}

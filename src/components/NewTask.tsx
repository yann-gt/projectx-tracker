import { useState } from 'react';
import type { T } from '../i18n.ts';
import type { NewTask, ProjectData } from '../types.ts';

interface Props {
  project: ProjectData;
  t: T;
  presetBlocker: string | null;
  /** What the form starts with, when a task is made from something else (a message of the discussion). */
  preset?: { title: string; body: string; repo: string | null };
  onCreate: (input: NewTask) => Promise<void>;
  onClose: () => void;
}

export function NewTaskDialog({ project, t, presetBlocker, preset, onCreate, onClose }: Props) {
  const [title, setTitle] = useState(preset?.title ?? '');
  const [body, setBody] = useState(preset?.body ?? '');
  const [repoId, setRepoId] = useState(
    () => project.repos.find((r) => preset?.repo && r.nameWithOwner.toLowerCase() === preset.repo.toLowerCase())?.id ?? project.repos[0]?.id ?? '',
  );
  const [phase, setPhase] = useState('');
  const [blockedBy, setBlockedBy] = useState<string[]>(presetBlocker ? [presetBlocker] : []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('newTask')}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim() || !repoId) return;
          setBusy(true);
          setProblem(null);
          try {
            await onCreate({ repoId, title: title.trim(), body, phaseOptionId: phase || null, blockedBy });
            onClose();
          } catch (err) {
            setProblem(err instanceof Error ? err.message : String(err));
            setBusy(false);
          }
        }}
      >
        <h2>{t('newTask')}</h2>
        <label>
          {t('title')}
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <div className="dialog__two">
          <label>
            {t('repository')}
            <select value={repoId} onChange={(e) => setRepoId(e.target.value)} required>
              {project.repos.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameWithOwner}
                </option>
              ))}
            </select>
          </label>
          {project.fields.phase && (
            <label>
              {t('phase')}
              <select value={phase} onChange={(e) => setPhase(e.target.value)}>
                <option value="">—</option>
                {project.fields.phase.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <label>
          {t('waitsOnField')}
          <select
            multiple
            size={5}
            value={blockedBy}
            onChange={(e) => setBlockedBy([...e.target.selectedOptions].map((o) => o.value))}
          >
            {project.tasks.map((x) => (
              <option key={x.id} value={x.id}>
                #{x.number} {x.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('description')}
          <textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        {problem && <p className="problem">{problem}</p>}
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button className="btn btn--primary" disabled={busy || !title.trim() || !repoId}>
            {t('create')}
          </button>
        </div>
      </form>
    </div>
  );
}

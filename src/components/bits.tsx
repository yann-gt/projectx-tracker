import { useState } from 'react';
import type { Derived } from '../graph.ts';
import type { T } from '../i18n.ts';
import type { Person } from '../types.ts';

export type Theme = 'dark' | 'light';

// Phase hues: deeper on the light theme, brighter on the dark one, same order in both.
const PHASE_COLORS: Record<Theme, string[]> = {
  light: ['#2176ae', '#7a4fbf', '#c8553d', '#1f8a5b', '#b7791f', '#0e7c86', '#a23b72', '#5b6c8f'],
  dark: ['#62b6f2', '#b79bf0', '#ff9a76', '#46c98d', '#f7b955', '#4fd1d9', '#f08bc0', '#a9b3d6'],
};

export function phaseColor(index: number, theme: Theme): string {
  if (index < 0) return theme === 'dark' ? '#5f6796' : '#aab0c4';
  return PHASE_COLORS[theme][index % PHASE_COLORS[theme].length];
}

export function initials(p: Person): string {
  const s = (p.name || p.login || '?').trim();
  const parts = s.split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : s.slice(0, 2)).toUpperCase();
}

export function Avatar({ person, size = 22 }: { person: Person; size?: number }) {
  const label = person.name || person.login;
  const [broken, setBroken] = useState(false);
  return person.avatarUrl && !broken ? (
    <img className="avatar" src={person.avatarUrl} alt={label} title={label} width={size} height={size} onError={() => setBroken(true)} />
  ) : (
    <span className="avatar avatar--text" title={label} style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {initials(person)}
    </span>
  );
}

export function StateTag({ state, t }: { state: Derived; t: T }) {
  return (
    <span className={`state state--${state}`}>
      <i aria-hidden="true" />
      {t(`st_${state}`)}
    </span>
  );
}

export function Checks({ state, t }: { state: string | null; t: T }) {
  if (!state) return null;
  const tone = state === 'SUCCESS' ? 'ok' : state === 'FAILURE' || state === 'ERROR' ? 'bad' : 'run';
  return <span className={`checks checks--${tone}`}>{t(`checks_${state}`)}</span>;
}

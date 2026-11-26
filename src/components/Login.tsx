import { useEffect, useState } from 'react';
import { TOKEN_SIGN_IN, type AppConfig } from '../github/auth.ts';
import type { Lang, T } from '../i18n.ts';
import type { Theme } from './bits.tsx';

interface Props {
  config: AppConfig;
  lang: Lang;
  t: T;
  error: string | null;
  setLang: (l: Lang) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  signIn: () => void;
  useToken: (token: string) => void;
  openDemo: () => void;
}

export function Login({ config, lang, t, error, setLang, theme, setTheme, signIn, useToken, openDemo }: Props) {
  const [showToken, setShowToken] = useState(false);
  const [token, setToken] = useState('');
  const ready = !!config.githubClientId && !!config.authProxyUrl;
  // The demo is offered only when the plan file ships with this build (delete public/demo to hide it).
  const [hasDemo, setHasDemo] = useState(false);
  useEffect(() => {
    fetch('./demo/umbrella.plan.json', { method: 'HEAD' })
      .then((r) => setHasDemo(r.ok && !(r.headers.get('content-type') ?? '').includes('text/html')))
      .catch(() => setHasDemo(false));
  }, []);
  return (
    <main className="login">
      <div className="login__lang">
        <ThemeSwitch theme={theme} setTheme={setTheme} t={t} />
        <LangSwitch lang={lang} setLang={setLang} />
      </div>
      <div className="login__card">
        <svg className="login__art" viewBox="0 0 520 150" role="img" aria-label="">
          <path d="M96 40 C150 40 150 75 204 75 M96 110 C150 110 150 75 204 75 M300 75 H348 M444 75 H470" fill="none" style={{ stroke: 'var(--ink-2)' }} strokeWidth="2.5" />
          <rect x="8" y="20" width="88" height="40" rx="10" style={{ fill: 'var(--palm)' }} />
          <rect x="8" y="90" width="88" height="40" rx="10" style={{ fill: 'var(--mango)' }} />
          <rect x="204" y="52" width="96" height="46" rx="10" style={{ fill: 'var(--surface)', stroke: 'var(--sea)' }} strokeWidth="2.5" />
          <rect x="348" y="52" width="96" height="46" rx="10" style={{ fill: 'var(--waiting-bg)', stroke: 'var(--slate)' }} strokeWidth="2.5" strokeDasharray="6 5" />
          <path d="M492 53 L514 75 L492 97 L470 75 Z" style={{ fill: 'var(--solid)' }} />
        </svg>
        <h1>{config.appName}</h1>
        <p className="login__tag">{t('tagline')}</p>
        {error && <p className="problem">{error}</p>}
        <div className="login__actions">
          <button className="btn btn--primary btn--big" disabled={!ready} onClick={signIn}>
            {t('signIn')}
          </button>
          {!ready && <p className="muted">{t('signInMissing')}</p>}
          {hasDemo && (
            <button className="btn btn--big" onClick={openDemo}>
              {t('openDemo')}
            </button>
          )}
          {!TOKEN_SIGN_IN ? null : showToken ? (
            <form
              className="login__token"
              onSubmit={(e) => {
                e.preventDefault();
                if (token.trim()) useToken(token.trim());
              }}
            >
              <label htmlFor="tok">{t('tokenLabel')}</label>
              <div>
                <input id="tok" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
                <button className="btn btn--primary" disabled={!token.trim()}>
                  {t('connect')}
                </button>
              </div>
              <p className="muted">{t('tokenHelp')}</p>
            </form>
          ) : (
            <button className="linkish" onClick={() => setShowToken(true)}>
              {t('useToken')}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}

export function LangSwitch({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div className="lang" role="group" aria-label="Language">
      {(['fr', 'en'] as const).map((l) => (
        <button key={l} className={lang === l ? 'is-on' : ''} aria-pressed={lang === l} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export function ThemeSwitch({ theme, setTheme, t }: { theme: Theme; setTheme: (t: Theme) => void; t: T }) {
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = t(next === 'dark' ? 'toDark' : 'toLight');
  return (
    <button className="themebtn" onClick={() => setTheme(next)} aria-label={label} title={label}>
      <span aria-hidden="true">{next === 'dark' ? '☾' : '☀'}</span>
    </button>
  );
}

// Sign in with GitHub (OAuth authorization-code flow with PKCE).
//
// The browser cannot finish the exchange alone: GitHub's token endpoint needs the
// app's client secret and does not answer cross-origin requests. A small endpoint
// you host (auth/bluehost/token.php or auth/cloudflare/worker.js) holds the secret
// and swaps the one-time code for a token.

export interface AppConfig {
  appName: string;
  githubClientId: string;
  authProxyUrl: string;
  scopes: string;
  apiUrl: string;
  defaultProject?: { owner: string; number: number };
  /** When set, the picker lists only the boards of these owners from the person's own lists (e.g. the organization). */
  projectOwners?: string[];
  /** Boards named one by one, read by owner and number: each is left out quietly when the person cannot read it. */
  teamProjects?: { owner: string; number: number }[];
}

export interface Session {
  token: string;
  refreshToken?: string;
  expiresAt?: number; // epoch ms
  via: 'oauth' | 'token';
}

const SESSION_KEY = 'pxh.session';
const PENDING_KEY = 'pxh.oauth';

const store = {
  get(key: string, area: Storage): string | null {
    try {
      return area.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null, area: Storage) {
    try {
      if (value === null) area.removeItem(key);
      else area.setItem(key, value);
    } catch {
      /* storage unavailable: the session lasts until the tab closes */
    }
  },
};

export async function loadConfig(): Promise<AppConfig> {
  const defaults: AppConfig = {
    appName: 'Project-X Haiti',
    githubClientId: '',
    authProxyUrl: '',
    scopes: 'repo project read:org',
    apiUrl: 'https://api.github.com/graphql',
  };
  try {
    const res = await fetch('./config.json', { cache: 'no-store' });
    if (res.ok) return { ...defaults, ...(await res.json()) };
  } catch {
    /* fall through to defaults */
  }
  return defaults;
}

/**
 * Pasted personal tokens are a development convenience only. The published page accepts
 * nothing but "Sign in with GitHub", which goes through the exchange and its allow list.
 */
export const TOKEN_SIGN_IN = import.meta.env.DEV;

export function readSession(): Session | null {
  const raw = store.get(SESSION_KEY, localStorage);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as Session;
    if (!session?.token || (session.via !== 'oauth' && !TOKEN_SIGN_IN)) return null;
    return session;
  } catch {
    return null;
  }
}

/**
 * `npm run dev:me`: take the sign-in from the GitHub CLI on this computer (see vite.config.ts).
 * Returns null everywhere else, including in the published page.
 */
export async function devCliSession(): Promise<Session | null> {
  if (!TOKEN_SIGN_IN) return null;
  try {
    const res = await fetch('./__dev/github-token', { cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    const data = await res.json();
    return data.token ? { token: data.token, via: 'token' } : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null) {
  store.set(SESSION_KEY, s ? JSON.stringify(s) : null, localStorage);
}

function redirectUri(): string {
  return window.location.origin + window.location.pathname;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function beginSignIn(config: AppConfig) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  store.set(PENDING_KEY, JSON.stringify({ verifier, state }), sessionStorage);
  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', config.githubClientId);
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('scope', config.scopes);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', b64url(new Uint8Array(digest)));
  url.searchParams.set('code_challenge_method', 'S256');
  window.location.assign(url.toString());
}

async function exchange(config: AppConfig, payload: Record<string, string>): Promise<Session> {
  const res = await fetch(config.authProxyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `Sign-in exchange failed (HTTP ${res.status})`);
  }
  return {
    token: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_in ? Date.now() + Number(data.expires_in) * 1000 : undefined,
    via: 'oauth',
  };
}

/** Call once on page load. Finishes a sign-in if GitHub just sent the user back with a code. */
export async function completeSignIn(config: AppConfig): Promise<Session | null> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error_description') || params.get('error');
  if (!code && !error) return null;
  window.history.replaceState({}, '', redirectUri());
  if (error) throw new Error(error);
  const pending = JSON.parse(store.get(PENDING_KEY, sessionStorage) || 'null');
  store.set(PENDING_KEY, null, sessionStorage);
  if (!pending || pending.state !== state) {
    throw new Error('This sign-in link does not match the one this browser started. Sign in again.');
  }
  const session = await exchange(config, {
    code: code!,
    code_verifier: pending.verifier,
    redirect_uri: redirectUri(),
  });
  saveSession(session);
  return session;
}

/** New OAuth apps issue 8-hour tokens with a refresh token; swap it when the token is about to lapse. */
export async function refreshSession(config: AppConfig, session: Session): Promise<Session | null> {
  if (session.via !== 'oauth' || !session.refreshToken || !config.authProxyUrl) return null;
  try {
    const next = await exchange(config, { refresh_token: session.refreshToken });
    saveSession(next);
    return next;
  } catch {
    return null;
  }
}

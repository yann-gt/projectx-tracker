// Where each person's read state of the discussion is kept: this browser's storage, one key
// per GitHub login. Storage can be missing or refuse (a private window, a full disk): then
// nothing is kept and no topic is shown as unread after a reload.
import { readKey, readState, type ReadState } from './forum.ts';

/** The clock as GitHub writes times: to the second, in UTC. */
export function nowStamp(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
}

export function loadRead(login: string): ReadState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(readKey(login));
  } catch {
    /* no storage: a fresh state, kept in memory only */
  }
  const state = readState(raw, nowStamp());
  if (raw === null) saveRead(login, state);
  return state;
}

export function saveRead(login: string, state: ReadState) {
  try {
    localStorage.setItem(readKey(login), JSON.stringify(state));
  } catch {
    /* no storage: the badges last until the page is reloaded */
  }
}

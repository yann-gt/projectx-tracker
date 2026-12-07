// Which boards the picker lists. Plain functions with no browser dependency: the page and
// `npm test` share them.

export interface BoardRef {
  id: string;
  number: number;
  title: string;
  url: string;
  owner: string;
  closed?: boolean;
}

export interface BoardSettings {
  /** When set, only boards of these owners are listed from the person's own lists. Unset keeps every board. */
  projectOwners?: string[];
  /** Boards named one by one: read by owner and number, so people outside the organization still get them. */
  teamProjects?: { owner: string; number: number }[];
  defaultProject?: { owner: string; number: number };
}

/** The owners the picker keeps, lower-cased; null when every owner is kept. */
export function ownerFilter(settings: BoardSettings): Set<string> | null {
  const list = Array.isArray(settings.projectOwners) ? settings.projectOwners.filter((o) => typeof o === 'string' && o.trim()) : [];
  return list.length ? new Set(list.map((o) => o.trim().toLowerCase())) : null;
}

/** The boards named one by one in the settings, each once, the default board first. Bad entries are left out. */
export function namedBoards(settings: BoardSettings): { owner: string; number: number }[] {
  const out: { owner: string; number: number }[] = [];
  const add = (b: unknown) => {
    const x = b as { owner?: unknown; number?: unknown } | null;
    if (!x || typeof x.owner !== 'string' || !x.owner.trim() || !Number.isInteger(x.number) || (x.number as number) <= 0) return;
    const ref = { owner: x.owner.trim(), number: x.number as number };
    if (!out.some((o) => o.owner.toLowerCase() === ref.owner.toLowerCase() && o.number === ref.number)) out.push(ref);
  };
  add(settings.defaultProject);
  if (Array.isArray(settings.teamProjects)) settings.teamProjects.forEach(add);
  return out;
}

/**
 * The picker's list: the person's own boards (theirs and their organizations'), filtered by
 * owner when the settings say so, then the boards named one by one that could be read. Closed
 * boards and boards seen twice are left out.
 */
export function pickBoards(own: (BoardRef | null | undefined)[], named: (BoardRef | null | undefined)[], settings: BoardSettings): BoardRef[] {
  const keep = ownerFilter(settings);
  const seen = new Map<string, BoardRef>();
  const add = (p: BoardRef | null | undefined, filtered: boolean) => {
    if (!p || p.closed || seen.has(p.id)) return;
    if (filtered && keep && !keep.has(p.owner.toLowerCase())) return;
    seen.set(p.id, { id: p.id, number: p.number, title: p.title, url: p.url, owner: p.owner });
  };
  own.forEach((p) => add(p, true));
  named.forEach((p) => add(p, false));
  return [...seen.values()];
}

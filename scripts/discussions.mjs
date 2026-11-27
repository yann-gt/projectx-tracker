#!/usr/bin/env node
// The group discussion, from the project lead's side: what has to exist on GitHub before the
// Discussion view of the tracker can show topics.
//
//   node scripts/discussions.mjs setup        turn GitHub Discussions on in the project's repository (once)
//
// The topics live in the project's own repository, as GitHub Discussions. Turning them on is a
// repository setting: only someone who administers the repository can do it. The categories
// GitHub creates with it can be renamed, added and removed on GitHub, in the repository's
// Discussions tab; the tracker shows whichever exist.
//
// Common options: --title "Projet Umbrella" (the board), --repo owner/name (when the board has several).
// Token: GH_TOKEN or GITHUB_TOKEN, otherwise the GitHub CLI's sign-in. It is never printed.
import { execFileSync } from 'node:child_process';
import * as Q from '../src/github/queries.ts';
import * as L from './lib/queries.mjs';

const [command, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(
  rest.reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const stop = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};
if (command !== 'setup') stop('Usage: node scripts/discussions.mjs setup [--title board] [--repo owner/name]', 2);

const API = process.env.GITHUB_GRAPHQL_URL || 'https://api.github.com/graphql';
let TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!TOKEN) {
  try {
    TOKEN = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
  } catch {
    stop('No GitHub sign-in found. Run: gh auth login', 2);
  }
}
async function gql(query, variables = {}) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'project-x-haiti-discussions' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.message || `GitHub answered HTTP ${res.status}`);
  // Here nothing is half-accepted: an answer that comes with an error is a refusal.
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join(' — '));
  return json.data;
}
const nodes = (c) => (c?.nodes ?? []).filter(Boolean);

let changed = false;
async function main() {
  // ----- the board and its repositories -----
  const listed = (await gql(Q.PROJECTS)).viewer;
  const projects = [...nodes(listed.projectsV2), ...nodes(listed.organizations).flatMap((o) => nodes(o.projectsV2))]
    .filter((p, i, all) => !p.closed && all.findIndex((x) => x.id === p.id) === i);
  const wanted = args.title ?? 'Projet Umbrella';
  const ref = projects.find((p) => p.title === wanted);
  if (!ref) stop(`No board titled "${wanted}". Boards this account can open: ${projects.map((p) => p.title).join('; ') || '(none)'}`);
  const head = (await gql(Q.PROJECT, { id: ref.id, cursor: null })).node;
  let repos = nodes(head.repositories).map((r) => r.nameWithOwner);
  if (args.repo) repos = repos.filter((r) => r === args.repo);
  if (repos.length === 0) stop(args.repo ? `${args.repo} is not a repository of the board "${wanted}".` : `The board "${wanted}" has no repository.`);

  // ----- discussions: on in one repository, the one the page reads its topics from -----
  const states = [];
  for (const repo of repos) {
    const [owner, name] = repo.split('/');
    const r = (await gql(L.FORUM_STATE, { owner, name })).repository;
    if (!r) stop(`${repo} is not visible to this account.`);
    states.push(r);
  }
  let home = states.find((r) => r.hasDiscussionsEnabled);
  if (home) {
    console.log(`${home.nameWithOwner}: discussions are already turned on. Nothing was changed.`);
  } else {
    home = states[0];
    if (home.viewerPermission !== 'ADMIN') {
      stop(`${home.nameWithOwner}: turning discussions on needs an account that administers the repository; this one has "${home.viewerPermission ?? 'no'}" access. Nothing was changed.`);
    }
    const after = (await gql(L.ENABLE_DISCUSSIONS, { repo: home.id })).updateRepository?.repository;
    if (!after?.hasDiscussionsEnabled) stop(`${home.nameWithOwner}: GitHub answered without turning discussions on. Turn them on by hand: Settings, then Features, then Discussions.`);
    changed = true;
    console.log(`${home.nameWithOwner}: turned discussions on. The Discussion view of the tracker can now show topics.`);
  }

  // ----- the categories, as the page will show them -----
  const [owner, name] = home.nameWithOwner.split('/');
  const forum = (await gql(Q.FORUM, { owner, name, category: null, cursor: null })).repository;
  const categories = nodes(forum?.discussionCategories);
  const open = new Set(nodes(forum?.open).map((c) => c.id));
  if (categories.length === 0) {
    console.log(`${home.nameWithOwner}: no category yet. Open the repository's Discussions tab on GitHub once: GitHub creates its usual categories there, and they can then be changed.`);
  } else {
    console.log(
      `${home.nameWithOwner}: ${categories.length} categor${categories.length === 1 ? 'y' : 'ies'}: ` +
        categories.map((c) => `${c.name}${open.has(c.id) ? '' : ' (only maintainers start topics)'}`).join(', ') +
        '. They are renamed, added and removed on GitHub, in the Discussions tab.',
    );
  }
}

try {
  await main();
} catch (e) {
  // GitHub said no, or could not be reached. Say where things were left.
  stop(
    `GitHub refused: ${e instanceof Error ? e.message : e}\n` +
      (changed ? 'Discussions were turned on before this happened. Run the command again to list the categories.' : 'Nothing was changed.'),
  );
}

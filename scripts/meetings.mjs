#!/usr/bin/env node
// Meetings, from the project lead's side: what has to exist on GitHub before the calendar
// of the tracker can schedule one.
//
//   node scripts/meetings.mjs setup                          create the meeting label where it is missing (once)
//   node scripts/meetings.mjs setup --meet-file ../handoff/meet-link.txt
//   node scripts/meetings.mjs setup --meet https://meet.google.com/abc-defg-hij
//                                                            also save the team's standing meeting link
//
// The link is saved in the project's own repository, in .tracker/settings.json, by one commit
// on its default branch. The page reads it from there after sign-in. It is never written in
// the tracker's code, which is public, and this script never prints it.
//
// Common options: --title "Projet Umbrella" (the board), --repo owner/name (when the board has several).
// Token: GH_TOKEN or GITHUB_TOKEN, otherwise the GitHub CLI's sign-in. It is never printed.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import * as Q from '../src/github/queries.ts';
import * as L from './lib/queries.mjs';
import {
  findMeetLink,
  meetLinkFrom,
  MEETING_LABEL,
  MEETING_LABEL_COLOR,
  MEETING_LABEL_DESCRIPTION,
  safeLink,
  SETTINGS_EXPRESSION,
  SETTINGS_PATH,
  settingsWith,
} from '../src/meetings.ts';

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
if (command !== 'setup') stop('Usage: node scripts/meetings.mjs setup [--meet-file file | --meet https://…] [--title board] [--repo owner/name]', 2);

// ----- the link, read before anything is asked of GitHub -----
let link = null;
if (args.meet || args['meet-file']) {
  if (args.meet === true || args['meet-file'] === true) stop('--meet needs an address and --meet-file needs a file.', 2);
  if (args.meet) link = safeLink(args.meet);
  else link = findMeetLink(await readFile(args['meet-file'], 'utf8').catch(() => stop(`${args['meet-file']} cannot be read.`)));
  if (!link) stop(args.meet ? 'The meeting link must be a complete https address.' : `No Google Meet address (https://meet.google.com/…) was found in ${args['meet-file']}. Nothing was changed.`);
}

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
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'project-x-haiti-meetings' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.message || `GitHub answered HTTP ${res.status}`);
  // Here nothing is half-accepted: an answer that comes with an error is a refusal.
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join(' — '));
  return json.data;
}
const nodes = (c) => (c?.nodes ?? []).filter(Boolean);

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

// ----- the label -----
for (const repo of repos) {
  const [owner, name] = repo.split('/');
  const r = (await gql(Q.MEETINGS, { owner, name, label: MEETING_LABEL, settings: SETTINGS_EXPRESSION, cursor: null })).repository;
  if (!r) stop(`${repo} is not visible to this account.`);
  if (r.label) {
    console.log(`${repo}: the "${MEETING_LABEL}" label is already there.`);
    continue;
  }
  await gql(L.CREATE_LABEL, { repo: r.id, name: MEETING_LABEL, color: MEETING_LABEL_COLOR, description: MEETING_LABEL_DESCRIPTION });
  console.log(`${repo}: created the "${MEETING_LABEL}" label. The calendar of the tracker can now schedule meetings.`);
}

// ----- the link: one commit in the first repository of the board -----
if (!link) {
  console.log('No meeting link was given, so none was saved (add --meet-file or --meet to save one).');
  process.exit(0);
}
const home = repos[0];
const [owner, name] = home.split('/');
const r = (await gql(L.SETTINGS_FILE, { owner, name, settings: SETTINGS_EXPRESSION })).repository;
if (!r?.defaultBranchRef?.target?.oid) stop(`${home} has no commit yet, so the settings file cannot be saved there. Add a first file to the repository, then run this again.`);
const before = r.settings?.text ?? null;
if (meetLinkFrom(before) === link) {
  console.log(`${home}: the meeting link in ${SETTINGS_PATH} is already this one. Nothing was changed.`);
  process.exit(0);
}
let next;
try {
  next = settingsWith(before, link);
} catch (e) {
  stop(`${home}: ${SETTINGS_PATH} exists but cannot be read as settings (${e.message}). It was left as it is.`);
}
const made = (
  await gql(L.SAVE_FILE, {
    input: {
      branch: { repositoryNameWithOwner: home, branchName: r.defaultBranchRef.name },
      expectedHeadOid: r.defaultBranchRef.target.oid,
      message: { headline: before === null ? 'Tracker settings: meeting link' : 'Tracker settings: update the meeting link' },
      fileChanges: { additions: [{ path: SETTINGS_PATH, contents: Buffer.from(next, 'utf8').toString('base64') }] },
    },
  })
).createCommitOnBranch.commit;
console.log(`${home}: saved the meeting link in ${SETTINGS_PATH} on ${r.defaultBranchRef.name} (commit ${String(made.oid).slice(0, 7)}). The link itself is not shown here.`);

#!/usr/bin/env node
// Reads a GitHub Project the same way the tracker page does and says what it found.
// Use it after an import to confirm the board is complete before opening the page.
//
//   node scripts/live-check.mjs [--title "Projet Umbrella"] [--expect-tasks 42] [--expect-links 53]
//
// Token: GH_TOKEN or GITHUB_TOKEN, otherwise the GitHub CLI's sign-in. It is never printed.
import { execFileSync } from 'node:child_process';
import * as Q from '../src/github/queries.ts';
import * as L from './lib/queries.mjs';
import { REQUEST_LABEL } from '../src/requests.ts';
import { endInstant, isGoogleMeet, MEETING_LABEL, meetLinkFrom, parseMeeting, SETTINGS_EXPRESSION, SETTINGS_PATH } from '../src/meetings.ts';
import { namedBoards, ownerFilter, pickBoards } from '../src/boards.ts';
import { reactionsFrom } from '../src/forum.ts';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const API = process.env.GITHUB_GRAPHQL_URL || 'https://api.github.com/graphql';
let TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!TOKEN) {
  try {
    TOKEN = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
  } catch {
    console.error('No GitHub sign-in found. Run: gh auth login');
    process.exit(2);
  }
}
async function gql(query, variables = {}) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'project-x-haiti-live-check' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.message || `GitHub answered HTTP ${res.status}`);
  if (json.errors?.length && !json.data) throw new Error(json.errors.map((e) => e.message).join(' — '));
  if (json.errors?.length) console.log(`  (GitHub returned partial data: ${json.errors[0].message})`);
  return json.data;
}
const nodes = (c) => (c?.nodes ?? []).filter(Boolean);

const { viewer } = await gql(Q.VIEWER);
console.log(`Signed in as ${viewer.login}`);

const listed = (await gql(Q.PROJECTS)).viewer;
const projects = [...nodes(listed.projectsV2), ...nodes(listed.organizations).flatMap((o) => nodes(o.projectsV2))]
  .filter((p, i, all) => !p.closed && all.findIndex((x) => x.id === p.id) === i);
console.log(`Boards this account can open: ${projects.map((p) => `${p.owner?.login} / ${p.title}`).join('; ') || '(none)'}`);
{
  // The team's board named in public/config.json, read the way the page reads it for a collaborator.
  const { readFileSync } = await import('node:fs');
  const d = JSON.parse(readFileSync(new URL('../public/config.json', import.meta.url), 'utf8')).defaultProject;
  if (!d?.owner || !(d.number > 0)) console.log('Team board in config.json: not set');
  else {
    const p = (await gql(Q.DEFAULT_PROJECT, { owner: d.owner, number: d.number }))?.repositoryOwner?.projectV2;
    console.log(`Team board in config.json: ${p ? `${p.owner?.login} / ${p.title}` : `${d.owner} #${d.number} not visible to this account`}`);
  }
}
{
  // The boards the picker lists with config.json's projectOwners and teamProjects, read the way the page reads them.
  const { readFileSync } = await import('node:fs');
  const cfg = JSON.parse(readFileSync(new URL('../public/config.json', import.meta.url), 'utf8'));
  const board = (p) => (p ? { id: p.id, number: p.number, title: p.title, url: p.url, owner: p.owner?.login ?? '', closed: !!p.closed } : null);
  const named = [];
  for (const d of namedBoards(cfg)) {
    const p = await gql(Q.DEFAULT_PROJECT, { owner: d.owner, number: d.number }).then((x) => x?.repositoryOwner?.projectV2, () => null);
    named.push(board(p));
  }
  const owners = ownerFilter(cfg);
  const shown = pickBoards(projects.map(board), named, cfg);
  console.log(
    `Boards the picker lists (projectOwners: ${owners ? [...owners].join(', ') : 'not set'}; teamProjects: ${Array.isArray(cfg.teamProjects) ? cfg.teamProjects.length : 'not set'}): ` +
      `${shown.map((p) => `${p.owner} / ${p.title}`).join('; ') || '(none)'}` +
      (named.some((p) => !p) ? ` (${named.filter((p) => !p).length} named board(s) not visible to this account, left out)` : ''),
  );
}
const wanted = args.title ?? 'Projet Umbrella';
const ref = projects.find((p) => p.title === wanted);
if (!ref) {
  console.error(`No board titled "${wanted}".`);
  process.exit(1);
}

let cursor = null;
let head = null;
const issues = [];
let drafts = 0;
do {
  const p = (await gql(Q.PROJECT, { id: ref.id, cursor })).node;
  head ??= p;
  for (const item of nodes(p.items)) {
    if (item.isArchived) continue;
    if (item.content?.__typename === 'Issue') issues.push({ ...item.content, values: nodes(item.fieldValues) });
    else drafts++;
  }
  cursor = p.items.pageInfo.hasNextPage ? p.items.pageInfo.endCursor : null;
} while (cursor);

const fields = nodes(head.fields);
const find = (type, re) => fields.find((f) => f.dataType === type && re.test(String(f.name ?? '')));
const detected = {
  Status: find('SINGLE_SELECT', /^(status|statut|état)$/i),
  Phase: find('SINGLE_SELECT', /phase|étape|stage/i),
  Start: find('DATE', /start|début|debut/i),
  Due: find('DATE', /due|target|end|fin|échéance|echeance/i),
  Deliverable: find('TEXT', /livrable|deliverable|output/i),
};
const ids = new Set(issues.map((i) => i.id));
const links = issues.reduce((n, i) => n + nodes(i.blockedBy).filter((b) => ids.has(b.id)).length, 0);
const count = (fieldId, key) => {
  const out = {};
  for (const i of issues) {
    const v = i.values.find((x) => x.field?.id === fieldId);
    const k = v?.[key] ?? '(not set)';
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};

console.log(`\nBoard: ${head.title}  ${head.url}`);
console.log(`Repositories linked: ${nodes(head.repositories).map((r) => r.nameWithOwner).join(', ') || '(none)'}`);
console.log(`Tasks (issues on the board): ${issues.length}${drafts ? `, plus ${drafts} draft(s) the map does not show` : ''}`);
console.log(`Open: ${issues.filter((i) => i.state !== 'CLOSED').length}, closed: ${issues.filter((i) => i.state === 'CLOSED').length}`);
console.log(`Dependency links between tasks on the board: ${links}`);
console.log(`Tasks with at least one owner: ${issues.filter((i) => nodes(i.assignees).length).length}`);
console.log(`Milestones (label "jalon"): ${issues.filter((i) => nodes(i.labels).some((l) => /^(jalon|milestone)$/i.test(l.name))).length}`);
for (const [name, f] of Object.entries(detected)) {
  console.log(`Field ${name}: ${f ? `"${f.name}"${f.options ? ` [${f.options.map((o) => o.name).join(', ')}]` : ''}` : 'NOT FOUND'}`);
}
if (detected.Status) console.log(`By status: ${JSON.stringify(count(detected.Status.id, 'name'))}`);
if (detected.Phase) console.log(`By phase: ${JSON.stringify(count(detected.Phase.id, 'name'))}`);
if (detected.Due) console.log(`Tasks with a due date: ${issues.filter((i) => i.values.some((v) => v.field?.id === detected.Due.id && v.date)).length}`);

// The task conversation: who can be mentioned, and that a task's messages can be read.
for (const r of nodes(head.repositories)) {
  const [owner, name] = r.nameWithOwner.split('/');
  const users = nodes((await gql(Q.MENTIONABLE, { owner, name })).repository?.mentionableUsers);
  console.log(`People who can be mentioned in ${r.nameWithOwner}: ${users.map((u) => u.login).join(', ') || '(none)'}`);
}
const talked = issues.filter((i) => i.comments?.totalCount > 0);
console.log(`Tasks with at least one message: ${talked.length}`);
const sample = talked.sort((a, b) => b.comments.totalCount - a.comments.totalCount)[0] ?? issues[0];
if (sample) {
  const c = (await gql(Q.COMMENTS, { id: sample.id, before: null })).node?.comments;
  console.log(
    `Conversation on #${sample.number}: ${c?.totalCount ?? '?'} message(s), ${nodes(c).length} read` +
      (c?.pageInfo?.hasPreviousPage ? ', earlier ones behind "show earlier"' : ''),
  );
}

// Requests to Claude: is the label there, and can the requests be read.
for (const r of nodes(head.repositories)) {
  const [owner, name] = r.nameWithOwner.split('/');
  const found = (await gql(Q.REQUESTS, { owner, name, label: REQUEST_LABEL, cursor: null })).repository;
  const asked = nodes(found?.issues);
  console.log(
    `Requests to Claude in ${r.nameWithOwner}: label "${REQUEST_LABEL}" ${found?.label ? 'present' : 'MISSING (run: npm run requests -- setup)'}` +
      `, ${asked.filter((i) => i.state !== 'CLOSED').length} open, ${asked.filter((i) => i.state === 'CLOSED').length} handled` +
      (found?.issues?.pageInfo?.hasNextPage ? ' (first 50)' : ''),
  );
  const onBoard = issues.filter((i) => nodes(i.labels).some((l) => l.name.toLowerCase() === REQUEST_LABEL)).length;
  if (onBoard) console.log(`  ${onBoard} request(s) were added to the board by hand: the map leaves them out`);
}

// Meetings: is the label there, can the meetings be read, is the meeting link saved (it is never printed).
for (const r of nodes(head.repositories)) {
  const [owner, name] = r.nameWithOwner.split('/');
  const found = (await gql(Q.MEETINGS, { owner, name, label: MEETING_LABEL, settings: SETTINGS_EXPRESSION, cursor: null })).repository;
  const all = nodes(found?.issues).map((i) => ({ ...parseMeeting(i.body ?? ''), cancelled: i.state === 'CLOSED' && i.stateReason !== 'COMPLETED' }));
  const live = all.filter((m) => m.start && !m.cancelled);
  const coming = live.filter((m) => new Date(endInstant(m.start, m.minutes)).getTime() > Date.now()).length;
  const link = meetLinkFrom(found?.settings?.text);
  console.log(
    `Meetings in ${r.nameWithOwner}: label "${MEETING_LABEL}" ${found?.label ? 'present' : 'MISSING (run: npm run meetings -- setup)'}` +
      `, ${coming} to come, ${live.length - coming} past, ${all.filter((m) => m.cancelled).length} cancelled, ${all.filter((m) => !m.start && !m.cancelled).length} without a readable date` +
      (found?.issues?.pageInfo?.hasNextPage ? ' (first 50)' : ''),
  );
  const onBoard = issues.filter((i) => nodes(i.labels).some((l) => l.name.toLowerCase() === MEETING_LABEL)).length;
  if (onBoard) console.log(`  ${onBoard} meeting(s) were added to the board by hand: the map leaves them out`);
  console.log(
    `Meeting link in ${r.nameWithOwner}: ${link ? `saved in ${SETTINGS_PATH}${isGoogleMeet(link) ? ' (a Google Meet address)' : ' (not a Google Meet address)'}` : found?.settings ? `${SETTINGS_PATH} exists but holds no usable link` : `NOT SAVED (run: npm run meetings -- setup --meet-file <file>)`}`,
  );
}

// The group discussion: are discussions turned on, which categories exist, can topics and their messages be read.
for (const r of nodes(head.repositories)) {
  const [owner, name] = r.nameWithOwner.split('/');
  const state = (await gql(L.FORUM_STATE, { owner, name })).repository;
  if (!state?.hasDiscussionsEnabled) {
    console.log(`Discussions in ${r.nameWithOwner}: OFF (run: npm run discussions -- setup)`);
    continue;
  }
  const found = (await gql(Q.FORUM, { owner, name, category: null, cursor: null })).repository;
  const cats = nodes(found?.discussionCategories);
  const open = new Set(nodes(found?.open).map((c) => c.id));
  const topics = nodes(found?.discussions);
  console.log(
    `Discussions in ${r.nameWithOwner}: on, ${cats.length} categor${cats.length === 1 ? 'y' : 'ies'}${cats.length ? ` (${cats.map((c) => c.name).join(', ')})` : ''}` +
      `, ${cats.filter((c) => open.has(c.id)).length} open to new topics, ${found?.discussions?.totalCount ?? topics.length} topic(s)` +
      (found?.discussions?.pageInfo?.hasNextPage ? ` (first ${topics.length} read)` : ''),
  );
  // The forum features: polls, reactions, decisions, the unread badge's question and search, all read only.
  const reacted = topics.reduce((n, d) => n + reactionsFrom(d.reactionGroups).reduce((m, g) => m + g.count, 0), 0);
  console.log(`Polls in ${r.nameWithOwner}: ${topics.filter((d) => d.poll).length} of the ${topics.length} topic(s) read have one; ${reacted} reaction(s) on their opening posts`);
  const answered = (await gql(Q.FORUM, { owner, name, category: null, cursor: null, answered: true })).repository?.discussions;
  console.log(
    `Decisions in ${r.nameWithOwner}: ${answered?.totalCount ?? 0} topic(s) with an answer chosen; ` +
      `${cats.filter((c) => c.isAnswerable).length} question-and-answer categor${cats.filter((c) => c.isAnswerable).length === 1 ? 'y' : 'ies'}`,
  );
  const badge = (await gql(Q.FORUM_BADGE, { owner, name })).repository;
  console.log(`Unread badge question in ${r.nameWithOwner}: ${nodes(badge?.discussions).length} topic(s) read`);
  const searched = (await gql(Q.SEARCH_TOPICS, { query: `repo:${r.nameWithOwner}` })).search;
  console.log(`Search in ${r.nameWithOwner}: ${searched?.discussionCount ?? 0} discussion(s) found for the repository alone`);
  const most = [...topics].sort((a, b) => (b.tally?.totalCount ?? 0) - (a.tally?.totalCount ?? 0))[0];
  if (most) {
    const c = (await gql(Q.TOPIC_THREAD, { id: most.id, before: null })).node?.comments;
    const under = nodes(c).reduce((n, m) => n + nodes(m.replies).length, 0);
    console.log(
      `Topic #${most.number}: ${c?.totalCount ?? '?'} message(s), ${nodes(c).length} read, ${under} repl${under === 1 ? 'y' : 'ies'} under them` +
        (c?.pageInfo?.hasPreviousPage ? ', earlier ones behind "show earlier"' : ''),
    );
    // Editing, read only: what GitHub says the signed-in account may change, and what was changed already.
    const written = nodes(c).flatMap((m) => [m, ...nodes(m.replies)]);
    console.log(
      `Editing in ${r.nameWithOwner}: the signed-in account may edit ${topics.filter((d) => d.viewerCanUpdate).length} of the ${topics.length} topic(s) read` +
        ` and ${written.filter((m) => m.viewerCanUpdate).length} of the ${written.length} message(s) and replies read on #${most.number}; ` +
        `${topics.filter((d) => d.lastEditedAt).length} topic(s) and ${written.filter((m) => m.lastEditedAt).length} of those messages were edited`,
    );
  }
}

let bad = 0;
const expect = (label, got, want) => {
  if (want === undefined) return;
  const ok = Number(got) === Number(want);
  if (!ok) bad++;
  console.log(`${ok ? 'OK ' : 'MISMATCH'}  ${label}: ${got} (expected ${want})`);
};
console.log('');
expect('tasks', issues.length, args['expect-tasks']);
expect('dependency links', links, args['expect-links']);
if (Object.values(detected).some((f) => !f)) {
  bad++;
  console.log('MISMATCH  a field the tracker uses was not found on the board');
}
process.exit(bad ? 1 : 0);

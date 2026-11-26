#!/usr/bin/env node
// Turns a plan file (plan/*.plan.json) into a GitHub Project: one issue per step,
// project fields for status, phase, dates and deliverable, and a "blocked by" link
// for every dependency. Safe to re-run: progress is saved next to the plan file and
// anything already created is skipped.
//
//   node scripts/import-plan.mjs --owner <org-or-user> --repo <repo> [--plan plan/umbrella.plan.json]
//                                [--title "Projet Umbrella"] [--create-repo] [--dry-run] [--assign]
//
// --assign: after adding people to plan/team.local.json, run again with this flag to make
// them owners of their steps on the issues that already exist.
//
// Token: GH_TOKEN or GITHUB_TOKEN, otherwise `gh auth token` (needs the repo and project scopes:
// run `gh auth refresh -s project` once if the project step is refused).
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as Q from './lib/queries.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const planPath = args.plan ?? 'plan/umbrella.plan.json';
const statePath = planPath.replace(/\.plan\.json$|\.json$/, '') + '.import.json';
const dry = !!args['dry-run'];
if (!args.owner || !args.repo) {
  console.error('Usage: node scripts/import-plan.mjs --owner <org-or-user> --repo <repo> [--plan file] [--title text] [--create-repo] [--dry-run]');
  process.exit(2);
}

process.on('uncaughtException', (e) => {
  console.error(`\nStopped: ${e.message}`);
  console.error('Nothing is lost: run the same command again and it continues where it stopped.');
  process.exit(1);
});

const plan = JSON.parse(await readFile(planPath, 'utf8'));
// GitHub usernames are kept out of the plan file (which may sit in a public repository):
// plan/team.local.json maps the plan's initials to logins and is never committed.
const teamPath = new URL('../plan/team.local.json', import.meta.url);
if (existsSync(teamPath)) plan.team = { ...plan.team, ...JSON.parse(await readFile(teamPath, 'utf8')) };
const state = existsSync(statePath) ? JSON.parse(await readFile(statePath, 'utf8')) : { issues: {}, links: [] };
const save = () => (dry ? null : writeFile(statePath, JSON.stringify(state, null, 2)));

function token() {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
  } catch {
    console.error('No GitHub token. Set GH_TOKEN, or install the GitHub CLI and run `gh auth login`.');
    process.exit(2);
  }
}
const TOKEN = dry ? '' : token();
const API = process.env.GITHUB_GRAPHQL_URL || 'https://api.github.com/graphql';
const pause = (ms) => new Promise((r) => setTimeout(r, process.env.GITHUB_GRAPHQL_URL ? 0 : ms));

async function gql(query, variables = {}, { tolerate = false } = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'project-x-haiti-import' },
      body: JSON.stringify({ query, variables }),
    });
    if ((res.status === 403 || res.status === 429 || res.status >= 500) && attempt < 5) {
      const wait = Number(res.headers.get('retry-after') ?? 0) * 1000 || attempt * 15000;
      console.log(`  GitHub asked to slow down (HTTP ${res.status}); waiting ${Math.round(wait / 1000)} s…`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) throw new Error(json?.message || `GitHub answered HTTP ${res.status}`);
    if (json.errors?.length) {
      if (tolerate) return { errors: json.errors, ...(json.data ?? {}) };
      throw new Error(json.errors.map((e) => e.message).join(' — '));
    }
    return json.data;
  }
}

const category = (name) => {
  const s = String(name ?? '').toLowerCase();
  if (/done|termin|complet|fini/.test(s)) return 'done';
  if (/block|bloqu/.test(s)) return 'blocked';
  if (/progress|cours|doing/.test(s)) return 'doing';
  return 'todo';
};
const STATUS_COLORS = { todo: 'GRAY', doing: 'YELLOW', blocked: 'RED', done: 'GREEN' };
const PHASE_COLORS = ['BLUE', 'PURPLE', 'ORANGE', 'GREEN', 'YELLOW', 'PINK', 'RED', 'GRAY'];

// ---------- dry run: say what would happen, touch nothing ----------
if (dry) {
  const todo = plan.tasks.filter((t) => !state.issues[t.id]);
  const links = plan.tasks.flatMap((t) => t.blockedBy.map((b) => `${t.id}<-${b}`)).filter((l) => !state.links.includes(l));
  console.log(`Plan: ${plan.title} — ${plan.tasks.length} steps, ${plan.tasks.reduce((n, t) => n + t.blockedBy.length, 0)} dependency links`);
  console.log(`Would create in ${args.owner}/${args.repo}: ${todo.length} issues, ${links.length} links${state.projectId ? '' : ', 1 project with fields Status, Phase, Début, Échéance, Livrable'}`);
  const unmapped = Object.entries(plan.team).filter(([, login]) => !login).map(([k]) => k);
  if (unmapped.length) console.log(`No GitHub login set for ${unmapped.join(', ')} in plan/team.local.json: their steps would be created unassigned.`);
  process.exit(0);
}

// ---------- owner and repository ----------
const { repositoryOwner: owner } = await gql(Q.OWNER, { login: args.owner });
if (!owner) throw new Error(`No GitHub user or organization named ${args.owner}`);
let repo = (await gql(Q.REPO, { owner: args.owner, name: args.repo }, { tolerate: true })).repository;
if (!repo) {
  if (!args['create-repo']) throw new Error(`Repository ${args.owner}/${args.repo} not found. Create it first, or add --create-repo to create it (private).`);
  repo = (await gql(Q.CREATE_REPO, { owner: owner.id, name: args.repo, description: plan.title })).createRepository.repository;
  repo.labels = { nodes: [] };
  console.log(`Created private repository ${repo.nameWithOwner}`);
}
let jalon = repo.labels.nodes.find((l) => l.name.toLowerCase() === 'jalon');
if (!jalon) {
  jalon = (await gql(Q.CREATE_LABEL, { repo: repo.id, name: 'jalon', color: '1b2559', description: 'Jalon / point de décision' })).createLabel.label;
}

// ---------- people ----------
const people = {};
for (const [initials, login] of Object.entries(plan.team)) {
  if (!login) continue;
  const { user } = await gql(Q.USER, { login }, { tolerate: true });
  if (user) people[initials] = user.id;
  else console.log(`  "${login}" (${initials}) is not a GitHub user: their steps stay unassigned.`);
}
const assigneesOf = (ownerKey) => (ownerKey === 'Équipe' ? Object.values(people) : people[ownerKey] ? [people[ownerKey]] : []);

// ---------- project and fields ----------
if (!state.projectId) {
  const { projectV2 } = (await gql(Q.CREATE_PROJECT, { owner: owner.id, title: args.title ?? plan.title, repo: repo.id })).createProjectV2;
  Object.assign(state, { projectId: projectV2.id, projectNumber: projectV2.number, projectUrl: projectV2.url });
  await save();
  console.log(`Created project: ${projectV2.url}`);
}
let fields = (await gql(Q.PROJECT_FIELDS, { id: state.projectId })).node.fields.nodes.filter(Boolean);
const field = (type, re) => fields.find((f) => f.dataType === type && re.test(f.name));

let status = field('SINGLE_SELECT', /^(status|statut)$/i);
if (status && plan.statuses.some((s) => !status.options.some((o) => o.name === s))) {
  // Replace the default Todo / In Progress / Done with the plan's own wording.
  const options = plan.statuses.map((name) => ({ name, color: STATUS_COLORS[category(name)], description: '' }));
  const r = await gql(Q.UPDATE_OPTIONS, { field: status.id, options }, { tolerate: true });
  if (r.errors) console.log(`  Kept GitHub's default status names (${r.errors[0].message}).`);
  else status = r.updateProjectV2Field.projectV2Field;
}
async function ensure(name, type, re, options) {
  const found = field(type, re);
  if (found) return found;
  const made = (await gql(Q.CREATE_FIELD, { project: state.projectId, name, type, options })).createProjectV2Field.projectV2Field;
  fields.push(made);
  return made;
}
const phase = await ensure('Phase', 'SINGLE_SELECT', /phase/i, plan.phases.map((name, i) => ({ name, color: PHASE_COLORS[i % PHASE_COLORS.length], description: '' })));
const start = await ensure('Début', 'DATE', /start|début|debut/i);
const due = await ensure('Échéance', 'DATE', /due|target|fin|échéance|echeance/i);
const deliverable = await ensure('Livrable', 'TEXT', /livrable|deliverable/i);
const statusOption = (name) => status?.options.find((o) => o.name === name) ?? status?.options.find((o) => category(o.name) === category(name));

// ---------- one issue per step ----------
const setField = (item, f, value) => gql(Q.SET_FIELD, { project: state.projectId, item, field: f.id, value });
let made = 0;
for (const t of plan.tasks) {
  const entry = (state.issues[t.id] ??= {});
  if (!entry.id) {
    const body = [
      t.deliverable && !/Livrable/.test(t.body ?? '') ? `**Livrable :** ${t.deliverable}` : null,
      t.body || null,
      `<!-- plan: ${plan.title} · ${t.id} -->`,
    ].filter(Boolean).join('\n\n');
    const { issue } = (await gql(Q.CREATE_ISSUE, {
      repo: repo.id, title: t.title, body,
      labels: t.milestone ? [jalon.id] : null,
      assignees: assigneesOf(t.owner).length ? assigneesOf(t.owner) : null,
    })).createIssue;
    Object.assign(entry, { id: issue.id, number: issue.number, assigned: assigneesOf(t.owner) });
    await save();
    made++;
    console.log(`  #${issue.number} ${t.title}`);
    await pause(900); // GitHub limits how fast content can be created
  }
  if (!entry.itemId) {
    entry.itemId = (await gql(Q.ADD_TO_PROJECT, { project: state.projectId, content: entry.id })).addProjectV2ItemById.item.id;
    await save();
  }
  if (!entry.fieldsSet) {
    const s = statusOption(t.status);
    if (s) await setField(entry.itemId, status, { singleSelectOptionId: s.id });
    const p = phase.options.find((o) => o.name === t.phase);
    if (p) await setField(entry.itemId, phase, { singleSelectOptionId: p.id });
    if (t.start) await setField(entry.itemId, start, { date: t.start });
    if (t.due) await setField(entry.itemId, due, { date: t.due });
    if (t.deliverable) await setField(entry.itemId, deliverable, { text: t.deliverable });
    if (category(t.status) === 'done') await gql(Q.CLOSE_ISSUE, { id: entry.id });
    entry.fieldsSet = true;
    await save();
  }
}

// ---------- owners added to plan/team.local.json after the first import ----------
if (args.assign) {
  let added = 0;
  for (const t of plan.tasks) {
    const entry = state.issues[t.id];
    const want = assigneesOf(t.owner);
    const todo = want.filter((id) => !(entry.assigned ?? []).includes(id));
    if (!entry?.id || todo.length === 0) continue;
    const r = await gql(Q.ASSIGN, { id: entry.id, people: todo }, { tolerate: true });
    if (r.errors) {
      console.log(`  #${entry.number}: ${r.errors[0].message}`);
      continue;
    }
    entry.assigned = [...(entry.assigned ?? []), ...todo];
    await save();
    added++;
    await pause(200);
  }
  console.log(`Owners added on ${added} issues.`);
}

// ---------- dependency links ----------
let linked = 0;
for (const t of plan.tasks) {
  for (const b of t.blockedBy) {
    const key = `${t.id}<-${b}`;
    if (state.links.includes(key)) continue;
    const r = await gql(Q.ADD_BLOCKED_BY, { issue: state.issues[t.id].id, blocker: state.issues[b].id }, { tolerate: true });
    if (r.errors && !/already/i.test(r.errors[0].message)) throw new Error(`Linking ${t.id} to ${b}: ${r.errors[0].message}`);
    state.links.push(key);
    await save();
    linked++;
    await pause(250);
  }
}

console.log(`\nDone: ${made} issues created, ${linked} links added.`);
console.log(`Project: ${state.projectUrl}`);
console.log(`Progress file: ${statePath} (keep it: it is what makes a re-run skip finished work)`);

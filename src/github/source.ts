import type {
  ClaudeRequest,
  Comment,
  CommentPage,
  DataSource,
  Decision,
  ExternalRef,
  FieldOption,
  Forum,
  ForumBadge,
  ForumCategory,
  Meeting,
  MeetingList,
  NewTask,
  Person,
  ProjectData,
  ProjectFields,
  ProjectRef,
  PullRef,
  RepoActivity,
  RepoRef,
  RequestList,
  Task,
  Topic,
  TopicComment,
  TopicMessage,
  TopicPage,
} from '../types.ts';
import { namedBoards, pickBoards, type BoardRef } from '../boards.ts';
import { emojiText, topicProblem, topicTitle, type TopicEdit, type TopicInput } from '../discussions.ts';
import { pollFrom, reactionsFrom, searchQuery, type ReactionCount, type ReactionKind } from '../forum.ts';
import {
  hasMeetingLabel,
  meetingBody,
  meetingName,
  meetingProblem,
  meetingTitle,
  meetLinkFrom,
  MEETING_LABEL,
  parseMeeting,
  SETTINGS_EXPRESSION,
  type MeetingInput,
} from '../meetings.ts';
import { hasRequestLabel, parseRequest, REQUEST_LABEL, requestBody, requestTitle } from '../requests.ts';
import { refreshSession, saveSession, type AppConfig, type Session } from './auth.ts';
import * as Q from './queries.ts';

export class SignedOutError extends Error {}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const nodes = (c: Json): Json[] => (c?.nodes ?? []).filter(Boolean);

function checksOf(pr: Json): string | null {
  return nodes(pr?.commits)[0]?.commit?.statusCheckRollup?.state ?? null;
}

function pull(pr: Json): PullRef {
  return {
    id: pr.id,
    number: pr.number,
    title: pr.title,
    url: pr.url,
    state: pr.state,
    isDraft: !!pr.isDraft,
    checks: checksOf(pr),
  };
}

function person(p: Json): Person {
  return { id: p.id ?? p.login, login: p.login, name: p.name, avatarUrl: p.avatarUrl };
}

function comment(c: Json): Comment {
  return {
    id: c.id,
    body: c.body ?? '',
    createdAt: c.createdAt,
    url: c.url,
    author: c.author ? person(c.author) : null,
    mine: !!c.viewerDidAuthor,
  };
}

function request(i: Json): ClaudeRequest {
  const parsed = parseRequest(i.body ?? '');
  return {
    id: i.id,
    number: i.number,
    url: i.url,
    ...parsed,
    open: i.state !== 'CLOSED',
    createdAt: i.createdAt,
    author: i.author ? person(i.author) : null,
    mine: !!i.viewerDidAuthor,
    answers: nodes(i.comments).map(comment),
  };
}

function meeting(i: Json, repo: string): Meeting {
  return {
    id: i.id,
    number: i.number,
    url: i.url,
    repo: i.repository?.nameWithOwner ?? repo,
    title: meetingName(i.title ?? ''),
    ...parseMeeting(i.body ?? ''),
    // closed as completed is a meeting that was held and tidied away on GitHub: still on the calendar
    cancelled: i.state === 'CLOSED' && i.stateReason !== 'COMPLETED',
    createdAt: i.createdAt,
    author: i.author ? person(i.author) : null,
    mine: !!i.viewerDidAuthor,
  };
}

function decision(d: Json): Decision | null {
  if (!d?.answer?.id) return null;
  return { message: comment(d.answer), at: d.answerChosenAt ?? null, by: d.answerChosenBy?.login ?? null };
}

function topic(d: Json, repo: string): Topic {
  return {
    id: d.id,
    number: d.number,
    url: d.url,
    repo: d.repository?.nameWithOwner ?? repo,
    title: d.title ?? '',
    body: d.body ?? '',
    categoryId: d.category?.id ?? null,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt ?? d.createdAt,
    author: d.author ? person(d.author) : null,
    mine: !!d.viewerDidAuthor,
    answers: d.tally?.totalCount ?? 0,
    closed: !!d.closed,
    locked: !!d.locked,
    poll: pollFrom(d.poll),
    reactions: reactionsFrom(d.reactionGroups),
    canReact: !!d.viewerCanReact,
    canEdit: !!d.viewerCanUpdate,
    editedAt: d.lastEditedAt ?? null,
    decision: decision(d),
  };
}

function topicComment(c: Json): TopicComment {
  return {
    ...comment(c),
    databaseId: c.databaseId ?? null,
    reactions: reactionsFrom(c.reactionGroups),
    canReact: !!c.viewerCanReact,
    canEdit: !!c.viewerCanUpdate,
    editedAt: c.lastEditedAt ?? null,
  };
}

function topicMessage(c: Json): TopicMessage {
  const replies = nodes(c.replies).map(topicComment);
  return {
    ...topicComment(c),
    replies,
    moreReplies: Math.max(0, (c.replies?.totalCount ?? replies.length) - replies.length),
    answer: !!c.isAnswer,
    canMarkAnswer: !!c.viewerCanMarkAsAnswer,
    canUnmarkAnswer: !!c.viewerCanUnmarkAsAnswer,
  };
}

/** Find the project fields this app reads and writes, whatever language they were named in. */
export function detectFields(fieldNodes: Json[]): ProjectFields {
  const find = (type: string, re: RegExp) =>
    fieldNodes.find((f) => f?.dataType === type && re.test(String(f.name ?? '')));
  const opts = (f: Json): FieldOption[] => (f?.options ?? []).map((o: Json) => ({ id: o.id, name: o.name, color: o.color }));
  const status = find('SINGLE_SELECT', /^(status|statut|état)$/i);
  const phase = find('SINGLE_SELECT', /phase|étape|stage/i);
  const start = find('DATE', /start|début|debut/i);
  const due = find('DATE', /due|target|end|fin|échéance|echeance/i);
  const deliverable = find('TEXT', /livrable|deliverable|output/i);
  return {
    status: status ? { id: status.id, options: opts(status) } : null,
    phase: phase ? { id: phase.id, options: opts(phase) } : null,
    start: start ? { id: start.id } : null,
    due: due ? { id: due.id } : null,
    deliverable: deliverable ? { id: deliverable.id } : null,
  };
}

function toTask(issue: Json, item: Json | null, fields: ProjectFields): Task {
  const t: Task = {
    id: issue.id,
    itemId: item?.id ?? null,
    number: issue.number,
    title: issue.title ?? '',
    url: issue.url,
    body: issue.body ?? '',
    open: issue.state !== 'CLOSED',
    repo: issue.repository?.nameWithOwner ?? '',
    repoId: issue.repository?.id ?? '',
    assignees: nodes(issue.assignees).map(person),
    labels: nodes(issue.labels).map((l) => ({ name: l.name, color: l.color })),
    statusOptionId: null,
    statusName: null,
    phaseOptionId: null,
    phase: null,
    start: null,
    due: null,
    deliverable: null,
    milestone: false,
    blockedBy: nodes(issue.blockedBy).map((b) => b.id),
    externalBlockedBy: [],
    prs: nodes(issue.closedByPullRequestsReferences).map(pull),
    branches: nodes(issue.linkedBranches)
      .map((b) => b.ref?.name)
      .filter(Boolean),
    commentCount: issue.comments?.totalCount ?? 0,
  };
  // kept until the whole project is loaded, then split into in-project and external blockers
  (t as Json)._blockers = nodes(issue.blockedBy);
  for (const v of nodes(item?.fieldValues)) {
    const fid = v.field?.id;
    if (!fid) continue;
    if (fid === fields.status?.id) {
      t.statusOptionId = v.optionId;
      t.statusName = v.name;
    } else if (fid === fields.phase?.id) {
      t.phaseOptionId = v.optionId;
      t.phase = v.name;
    } else if (fid === fields.start?.id) t.start = v.date;
    else if (fid === fields.due?.id) t.due = v.date;
    else if (fid === fields.deliverable?.id) t.deliverable = v.text;
  }
  t.milestone =
    /^(jalon|milestone)\b/i.test(t.title) || t.labels.some((l) => /^(jalon|milestone)$/i.test(l.name));
  return t;
}

function splitBlockers(tasks: Task[]) {
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) {
    const raw: Json[] = (t as Json)._blockers ?? [];
    delete (t as Json)._blockers;
    t.blockedBy = raw.filter((b) => ids.has(b.id)).map((b) => b.id);
    t.externalBlockedBy = raw
      .filter((b) => !ids.has(b.id))
      .map(
        (b): ExternalRef => ({
          id: b.id,
          number: b.number,
          title: b.title,
          url: b.url,
          open: b.state !== 'CLOSED',
          repo: b.repository?.nameWithOwner ?? '',
        }),
      );
  }
}

export class GitHubSource implements DataSource {
  kind = 'github' as const;
  private session: Session;

  constructor(
    private config: AppConfig,
    session: Session,
    private onSignedOut: () => void,
  ) {
    this.session = session;
  }

  private async gql(query: string, variables: Record<string, unknown> = {}, retried = false): Promise<Json> {
    if (this.session.expiresAt && this.session.expiresAt - Date.now() < 60_000 && !retried) {
      const next = await refreshSession(this.config, this.session);
      if (next) this.session = next;
    }
    const res = await fetch(this.config.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.session.token}`,
      },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 401) {
      if (!retried) {
        const next = await refreshSession(this.config, this.session);
        if (next) {
          this.session = next;
          return this.gql(query, variables, true);
        }
      }
      saveSession(null);
      this.onSignedOut();
      throw new SignedOutError('Your GitHub session ended. Sign in again.');
    }
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) throw new Error(json?.message || `GitHub answered HTTP ${res.status}`);
    // A failed change comes back as { data: { mutationName: null }, errors: [...] }: never treat that as success.
    const isChange = /^\s*mutation\b/.test(query);
    if (json.errors?.length && (isChange || !json.data)) {
      throw new Error(json.errors.map((e: Json) => e.message).join(' — '));
    }
    if (json.errors?.length) {
      // Partial data: usually one item the signed-in person cannot see. Keep going, surface in the console.
      console.warn('[tracker] GitHub returned partial data:', json.errors);
    }
    return json.data;
  }

  async viewer(): Promise<Person> {
    return person((await this.gql(Q.VIEWER)).viewer);
  }

  async listProjects(): Promise<ProjectRef[]> {
    const { viewer } = await this.gql(Q.PROJECTS);
    const board = (p: Json): BoardRef | null =>
      p ? { id: p.id, number: p.number, title: p.title, url: p.url, owner: p.owner?.login ?? '', closed: !!p.closed } : null;
    const own = [...nodes(viewer.projectsV2), ...nodes(viewer.organizations).flatMap((o) => nodes(o.projectsV2))].map(board);
    // A board shared with this account is not in the lists above: config.json names the team's
    // board (defaultProject) and, for a team of several boards, each of them (teamProjects).
    // One that cannot be read is left out quietly: the person is not on that team.
    const named: (BoardRef | null)[] = [];
    for (const d of namedBoards(this.config)) {
      try {
        const data = await this.gql(Q.DEFAULT_PROJECT, { owner: d.owner, number: d.number });
        named.push(board(data?.repositoryOwner?.projectV2));
      } catch (e) {
        if (e instanceof SignedOutError) throw e;
        console.warn('[tracker] a board named in config.json could not be read:', e);
      }
    }
    return pickBoards(own, named, this.config);
  }

  async loadProject(ref: ProjectRef): Promise<ProjectData> {
    let cursor: string | null = null;
    let fields: ProjectFields | null = null;
    let head: Json = null;
    const tasks: Task[] = [];
    let drafts = 0;
    do {
      const data: Json = await this.gql(Q.PROJECT, { id: ref.id, cursor });
      const p: Json = data.node;
      if (!p) throw new Error('This project is not visible to your GitHub account.');
      head ??= p;
      fields ??= detectFields(nodes(p.fields));
      for (const item of nodes(p.items)) {
        if (item.isArchived) continue;
        if (item.content?.__typename === 'Issue') {
          // A request to Claude or a meeting that someone put on the board by hand is still not a task.
          const labels = nodes(item.content.labels);
          if (hasRequestLabel(labels) || hasMeetingLabel(labels)) continue;
          tasks.push(toTask(item.content, item, fields));
        }
        else if (item.content?.__typename === 'DraftIssue') drafts++;
      }
      cursor = p.items?.pageInfo?.hasNextPage ? p.items.pageInfo.endCursor : null;
    } while (cursor);
    splitBlockers(tasks);

    const repos = new Map<string, RepoRef>();
    for (const r of nodes(head.repositories)) repos.set(r.id, { id: r.id, nameWithOwner: r.nameWithOwner, url: r.url });
    for (const t of tasks) {
      if (t.repoId && !repos.has(t.repoId)) {
        repos.set(t.repoId, { id: t.repoId, nameWithOwner: t.repo, url: `https://github.com/${t.repo}` });
      }
    }
    return {
      id: head.id,
      number: head.number,
      title: head.title,
      url: head.url,
      owner: head.owner?.login ?? ref.owner,
      fields: fields!,
      repos: [...repos.values()],
      tasks,
      drafts,
    };
  }

  async loadRepo(repo: RepoRef): Promise<RepoActivity> {
    const [owner, name] = repo.nameWithOwner.split('/');
    const { repository: r } = await this.gql(Q.REPO, { owner, name });
    if (!r) throw new Error(`${repo.nameWithOwner} is not visible to your GitHub account.`);
    return {
      repo,
      defaultBranch: r.defaultBranchRef?.name ?? null,
      headOid: r.defaultBranchRef?.target?.oid ?? null,
      canPush: ['ADMIN', 'MAINTAIN', 'WRITE'].includes(r.viewerPermission),
      commits: nodes(r.defaultBranchRef?.target?.history).map((c) => ({
        oid: c.oid,
        message: c.messageHeadline,
        date: c.committedDate,
        url: c.url,
        author: c.author?.user?.login ?? c.author?.name ?? '',
        checks: c.statusCheckRollup?.state ?? null,
      })),
      pulls: nodes(r.pullRequests).map((pr) => ({
        ...pull(pr),
        author: pr.author?.login ?? '',
        updatedAt: pr.updatedAt,
        closes: nodes(pr.closingIssuesReferences).map((i) => i.id),
      })),
      people: nodes(r.assignableUsers).map(person),
    };
  }

  async loadComments(task: Task, earlier: string | null = null): Promise<CommentPage> {
    const data = await this.gql(Q.COMMENTS, { id: task.id, before: earlier });
    const c = data.node?.comments;
    const comments = nodes(c).map(comment);
    return {
      comments,
      total: c?.totalCount ?? comments.length,
      earlier: c?.pageInfo?.hasPreviousPage ? (c.pageInfo.startCursor ?? null) : null,
    };
  }

  // Asked once per repository and kept: the list only changes when someone joins the team.
  private mentionable = new Map<string, Promise<Person[]>>();

  loadMentionable(where: { repo: string }): Promise<Person[]> {
    const key = where.repo;
    let list = this.mentionable.get(key);
    if (!list) {
      const [owner, name] = key.split('/');
      list = this.gql(Q.MENTIONABLE, { owner, name }).then((d) => nodes(d.repository?.mentionableUsers).map(person));
      this.mentionable.set(key, list);
      // a failed request is not remembered, so the next task opened asks again
      list.catch(() => this.mentionable.delete(key));
    }
    return list;
  }

  // Requests are read for the whole repository at once and kept for half a minute, so going
  // from task to task does not ask GitHub again each time.
  private requests = new Map<string, { at: number; labelId: string | null; repoId: string; list: Promise<RequestList> }>();

  loadRequests(task: Task, fresh = false): Promise<RequestList> {
    const key = task.repo;
    const kept = this.requests.get(key);
    if (kept && !fresh && Date.now() - kept.at < 30_000) return kept.list;
    const [owner, name] = key.split('/');
    const entry = { at: Date.now(), labelId: null as string | null, repoId: task.repoId, list: Promise.resolve({ ready: false, requests: [] } as RequestList) };
    entry.list = (async () => {
      const requests: ClaudeRequest[] = [];
      let cursor: string | null = null;
      // newest first, four pages at most: older handled requests stay on GitHub
      for (let page = 0; page < 4; page++) {
        const data: Json = await this.gql(Q.REQUESTS, { owner, name, label: REQUEST_LABEL, cursor });
        const r: Json = data.repository;
        if (!r) throw new Error(`${key} is not visible to your GitHub account.`);
        entry.labelId = r.label?.id ?? null;
        entry.repoId = r.id;
        requests.push(...nodes(r.issues).map(request));
        cursor = r.issues?.pageInfo?.hasNextPage ? r.issues.pageInfo.endCursor : null;
        if (!cursor) break;
      }
      return { ready: !!entry.labelId, requests };
    })();
    this.requests.set(key, entry);
    entry.list.catch(() => this.requests.get(key) === entry && this.requests.delete(key));
    return entry.list;
  }

  async createRequest(task: Task, text: string): Promise<ClaudeRequest> {
    await this.loadRequests(task);
    const entry = this.requests.get(task.repo);
    if (!entry?.labelId) throw new Error(`The "${REQUEST_LABEL}" label does not exist in ${task.repo} yet.`);
    const data = await this.gql(Q.CREATE_REQUEST, {
      repo: entry.repoId,
      title: requestTitle(task, text),
      body: requestBody(task, text),
      labels: [entry.labelId],
    });
    const made = request(data.createIssue.issue);
    // the copy in memory is now out of date: the next read asks GitHub
    this.requests.delete(task.repo);
    return made;
  }

  // Meetings are read for every repository of the board at once and kept for half a minute,
  // like the requests. Each repository's label is remembered for when a meeting is created.
  private meetings = new Map<string, { at: number; labels: Map<string, { repoId: string; labelId: string }>; list: Promise<MeetingList> }>();

  loadMeetings(project: ProjectData, fresh = false): Promise<MeetingList> {
    const key = project.id;
    const kept = this.meetings.get(key);
    if (kept && !fresh && Date.now() - kept.at < 30_000) return kept.list;
    const entry = {
      at: Date.now(),
      labels: new Map<string, { repoId: string; labelId: string }>(),
      list: Promise.resolve({ ready: false, meetUrl: null, meetings: [] } as MeetingList),
    };
    entry.list = (async () => {
      const meetings: Meeting[] = [];
      let meetUrl: string | null = null;
      for (const repo of project.repos) {
        const [owner, name] = repo.nameWithOwner.split('/');
        let cursor: string | null = null;
        // newest first, four pages at most: older meetings stay on GitHub
        for (let page = 0; page < 4; page++) {
          const data: Json = await this.gql(Q.MEETINGS, { owner, name, label: MEETING_LABEL, settings: SETTINGS_EXPRESSION, cursor });
          const r: Json = data.repository;
          if (!r) throw new Error(`${repo.nameWithOwner} is not visible to your GitHub account.`);
          if (r.label?.id) entry.labels.set(repo.nameWithOwner, { repoId: r.id, labelId: r.label.id });
          meetUrl ??= meetLinkFrom(r.settings?.text);
          meetings.push(...nodes(r.issues).map((i) => meeting(i, repo.nameWithOwner)));
          cursor = r.issues?.pageInfo?.hasNextPage ? r.issues.pageInfo.endCursor : null;
          if (!cursor) break;
        }
      }
      return { ready: entry.labels.size > 0, meetUrl, meetings };
    })();
    this.meetings.set(key, entry);
    entry.list.catch(() => this.meetings.get(key) === entry && this.meetings.delete(key));
    return entry.list;
  }

  private checked(input: MeetingInput): MeetingInput {
    const problem = meetingProblem(input);
    if (problem) throw new Error(`This meeting cannot be saved: its ${problem} is missing or not valid.`);
    return input;
  }

  async createMeeting(project: ProjectData, input: MeetingInput): Promise<Meeting> {
    this.checked(input);
    await this.loadMeetings(project);
    // the first repository of the board that has the label
    const home = project.repos.map((r) => ({ repo: r.nameWithOwner, at: this.meetings.get(project.id)?.labels.get(r.nameWithOwner) })).find((x) => x.at);
    if (!home?.at) throw new Error(`The "${MEETING_LABEL}" label does not exist in this project's repositories yet.`);
    const data = await this.gql(Q.CREATE_MEETING, {
      repo: home.at.repoId,
      title: meetingTitle(input.title),
      body: meetingBody(input),
      labels: [home.at.labelId],
    });
    this.meetings.delete(project.id);
    return meeting(data.createIssue.issue, home.repo);
  }

  async updateMeeting(before: Meeting, input: MeetingInput): Promise<Meeting> {
    this.checked(input);
    const data = await this.gql(Q.UPDATE_MEETING, { id: before.id, title: meetingTitle(input.title), body: meetingBody(input) });
    this.meetings.clear();
    return meeting(data.updateIssue.issue, before.repo);
  }

  async setMeetingCancelled(target: Meeting, cancelled: boolean) {
    await this.gql(cancelled ? Q.CANCEL_MEETING : Q.REOPEN_ISSUE, { id: target.id });
    this.meetings.clear();
  }

  // The topics live in the first repository of the board that has discussions turned on.
  // It is looked for once per board and remembered, so a refresh asks one question.
  private forums = new Map<string, { repo: string; repoId: string }>();

  async loadForum(project: ProjectData, categoryId: string | null = null, after: string | null = null, answered = false): Promise<Forum> {
    const known = this.forums.get(project.id);
    const places = known ? [known.repo] : project.repos.map((r) => r.nameWithOwner);
    for (const repo of places) {
      const [owner, name] = repo.split('/');
      // `answered` is only sent for the decisions: left out, GitHub lists every topic
      const data: Json = await this.gql(Q.FORUM, { owner, name, category: categoryId, cursor: after, ...(answered ? { answered: true } : {}) });
      const r: Json = data.repository;
      if (!r) throw new Error(`${repo} is not visible to your GitHub account.`);
      if (!r.hasDiscussionsEnabled) {
        // turned off on GitHub since it was found: look again from the start next time
        this.forums.delete(project.id);
        continue;
      }
      this.forums.set(project.id, { repo, repoId: r.id });
      const open = new Set(nodes(r.open).map((c) => c.id));
      const categories = nodes(r.discussionCategories).map(
        (c): ForumCategory => ({
          id: c.id,
          name: c.name ?? '',
          slug: c.slug ?? '',
          emoji: emojiText(c.emojiHTML),
          description: c.description ?? '',
          canPost: open.has(c.id),
          answerable: !!c.isAnswerable,
        }),
      );
      const d: Json = r.discussions;
      const topics = nodes(d).map((x) => topic(x, repo));
      return {
        ready: true,
        repo,
        categories,
        topics,
        total: d?.totalCount ?? topics.length,
        more: d?.pageInfo?.hasNextPage ? (d.pageInfo.endCursor ?? null) : null,
      };
    }
    return { ready: false, repo: null, categories: [], topics: [], total: 0, more: null };
  }

  async loadTopic(of: Topic, earlier: string | null = null): Promise<TopicPage> {
    const data = await this.gql(Q.TOPIC_THREAD, { id: of.id, before: earlier });
    const d: Json = data.node;
    if (!d?.id) throw new Error('This topic can no longer be read. It may have been deleted on GitHub.');
    const c: Json = d.comments;
    const messages = nodes(c).map(topicMessage);
    return {
      topic: topic(d, of.repo),
      messages,
      total: c?.totalCount ?? messages.length,
      earlier: c?.pageInfo?.hasPreviousPage ? (c.pageInfo.startCursor ?? null) : null,
    };
  }

  async createTopic(project: ProjectData, input: TopicInput): Promise<Topic> {
    const problem = topicProblem(input);
    if (problem) throw new Error(`This topic cannot be posted: its ${problem} is missing or not valid.`);
    if (!this.forums.has(project.id)) await this.loadForum(project);
    const home = this.forums.get(project.id);
    if (!home) throw new Error("Discussions are not turned on in this project's repositories yet.");
    const data = await this.gql(Q.CREATE_TOPIC, {
      repo: home.repoId,
      category: input.categoryId,
      title: topicTitle(input.title),
      body: input.body.trim(),
    });
    return topic(data.createDiscussion.discussion, home.repo);
  }

  async addTopicMessage(to: Topic, body: string, replyTo: string | null = null): Promise<TopicComment> {
    const data = await this.gql(Q.ADD_TOPIC_MESSAGE, { topic: to.id, body, replyTo });
    return topicComment(data.addDiscussionComment.comment);
  }

  async editTopic(of: Topic, change: TopicEdit): Promise<Topic> {
    // only what changes is sent: a field left out stays as it is on GitHub
    const input: Json = { discussionId: of.id };
    if (change.title !== undefined) input.title = topicTitle(change.title);
    if (change.body !== undefined) input.body = change.body;
    const data = await this.gql(Q.UPDATE_TOPIC, { input });
    const d: Json = data?.updateDiscussion?.discussion;
    if (!d?.id) throw new Error('GitHub did not save the change to this topic.');
    return topic(d, of.repo);
  }

  async editTopicMessage(message: TopicComment, body: string): Promise<TopicComment> {
    const data = await this.gql(Q.UPDATE_TOPIC_MESSAGE, { id: message.id, body });
    const c: Json = data?.updateDiscussionComment?.comment;
    if (!c?.id) throw new Error('GitHub did not save the change to this message.');
    return topicComment(c);
  }

  async loadForumBadge(project: ProjectData): Promise<ForumBadge | null> {
    const known = this.forums.get(project.id);
    const places = known ? [known.repo] : project.repos.map((r) => r.nameWithOwner);
    for (const repo of places) {
      const [owner, name] = repo.split('/');
      const r: Json = (await this.gql(Q.FORUM_BADGE, { owner, name })).repository;
      if (!r?.hasDiscussionsEnabled) continue;
      return { repo, topics: nodes(r.discussions).map((d) => ({ id: d.id, updatedAt: d.updatedAt, categoryId: d.category?.id ?? null })) };
    }
    return null;
  }

  async votePoll(_topic: Topic, optionId: string): Promise<void> {
    const data = await this.gql(Q.VOTE_POLL, { option: optionId });
    if (!data?.addDiscussionPollVote?.pollOption) throw new Error('GitHub did not record the vote.');
  }

  async react(subjectId: string, content: ReactionKind, on: boolean): Promise<ReactionCount[] | null> {
    const data = await this.gql(on ? Q.ADD_REACTION : Q.REMOVE_REACTION, { subject: subjectId, content });
    const groups = (on ? data?.addReaction : data?.removeReaction)?.reactionGroups;
    return Array.isArray(groups) ? reactionsFrom(groups) : null;
  }

  async setDecision(_topic: Topic, messageId: string, on: boolean): Promise<Decision | null> {
    const data = await this.gql(on ? Q.MARK_DECISION : Q.UNMARK_DECISION, { id: messageId });
    const d = (on ? data?.markDiscussionCommentAsAnswer : data?.unmarkDiscussionCommentAsAnswer)?.discussion;
    return decision(d);
  }

  async searchTopics(project: ProjectData, words: string): Promise<Topic[]> {
    if (!this.forums.has(project.id)) await this.loadForum(project);
    const home = this.forums.get(project.id);
    if (!home) return [];
    const query = searchQuery(home.repo, words);
    if (!query) return [];
    const data = await this.gql(Q.SEARCH_TOPICS, { query });
    return nodes(data?.search)
      .filter((d) => d.__typename === 'Discussion' && d.repository?.nameWithOwner?.toLowerCase() === home.repo.toLowerCase())
      .map((d) => topic(d, home.repo));
  }

  private needItem(task: Task): string {
    if (!task.itemId) throw new Error('This task is not on the project board yet.');
    return task.itemId;
  }

  async setStatus(project: ProjectData, task: Task, optionId: string) {
    if (!project.fields.status) throw new Error('This project has no Status field.');
    await this.gql(Q.SET_FIELD, {
      project: project.id,
      item: this.needItem(task),
      field: project.fields.status.id,
      value: { singleSelectOptionId: optionId },
    });
  }

  async setDate(project: ProjectData, task: Task, which: 'start' | 'due', date: string | null) {
    const field = project.fields[which];
    if (!field) throw new Error('This project has no date field for that. Add one in GitHub Projects.');
    const vars = { project: project.id, item: this.needItem(task), field: field.id };
    if (date) await this.gql(Q.SET_FIELD, { ...vars, value: { date } });
    else await this.gql(Q.CLEAR_FIELD, vars);
  }

  async setOpen(task: Task, open: boolean) {
    await this.gql(open ? Q.REOPEN_ISSUE : Q.CLOSE_ISSUE, { id: task.id });
  }

  async addDependency(blocked: Task, blocker: Task) {
    await this.gql(Q.ADD_BLOCKED_BY, { issue: blocked.id, blocker: blocker.id });
  }

  async removeDependency(blocked: Task, blocker: Task) {
    await this.gql(Q.REMOVE_BLOCKED_BY, { issue: blocked.id, blocker: blocker.id });
  }

  async assign(task: Task, who: Person, on: boolean) {
    await this.gql(on ? Q.ASSIGN : Q.UNASSIGN, { id: task.id, people: [who.id] });
  }

  async addComment(task: Task, body: string): Promise<Comment> {
    const data = await this.gql(Q.ADD_COMMENT, { id: task.id, body });
    return comment(data.addComment.commentEdge.node);
  }

  async createBranch(task: Task, repo: RepoActivity, name: string): Promise<string> {
    if (!repo.headOid) throw new Error('This repository has no commits yet, so there is nothing to branch from.');
    const data = await this.gql(Q.CREATE_BRANCH, { issue: task.id, repo: repo.repo.id, oid: repo.headOid, name });
    const made = data.createLinkedBranch?.linkedBranch?.ref?.name;
    if (!made) throw new Error('GitHub did not create the branch. A branch with that name may already exist.');
    return made;
  }

  async createTask(project: ProjectData, input: NewTask): Promise<Task> {
    const created = await this.gql(Q.CREATE_ISSUE, { repo: input.repoId, title: input.title, body: input.body || null });
    const issue = created.createIssue.issue;
    const added = await this.gql(Q.ADD_TO_PROJECT, { project: project.id, content: issue.id });
    const task = toTask(issue, { id: added.addProjectV2ItemById.item.id, fieldValues: { nodes: [] } }, project.fields);
    delete (task as Json)._blockers;
    if (input.phaseOptionId && project.fields.phase) {
      await this.gql(Q.SET_FIELD, {
        project: project.id,
        item: task.itemId,
        field: project.fields.phase.id,
        value: { singleSelectOptionId: input.phaseOptionId },
      });
      task.phaseOptionId = input.phaseOptionId;
      task.phase = project.fields.phase.options.find((o) => o.id === input.phaseOptionId)?.name ?? null;
    }
    const todo = project.fields.status?.options[0];
    if (todo && project.fields.status) {
      await this.gql(Q.SET_FIELD, {
        project: project.id,
        item: task.itemId,
        field: project.fields.status.id,
        value: { singleSelectOptionId: todo.id },
      });
      task.statusOptionId = todo.id;
      task.statusName = todo.name;
    }
    for (const blockerId of input.blockedBy) {
      await this.gql(Q.ADD_BLOCKED_BY, { issue: task.id, blocker: blockerId });
      task.blockedBy.push(blockerId);
    }
    return task;
  }
}

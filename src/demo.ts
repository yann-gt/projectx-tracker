import type {
  ClaudeRequest,
  Comment,
  CommentPage,
  DataSource,
  Decision,
  Forum,
  ForumBadge,
  ForumCategory,
  Meeting,
  MeetingList,
  NewTask,
  Person,
  ProjectData,
  ProjectRef,
  RepoActivity,
  RepoRef,
  RequestList,
  Task,
  Topic,
  TopicComment,
  TopicMessage,
  TopicPage,
} from './types.ts';
import { topicProblem, topicTitle, withEdited, type TopicEdit, type TopicInput } from './discussions.ts';
import { toggleReaction, withVote, type ReactionCount, type ReactionKind } from './forum.ts';
import { meetingProblem, type MeetingInput } from './meetings.ts';

interface PlanTask {
  id: string;
  phase: string;
  title: string;
  owner: string | null;
  start: string | null;
  due: string | null;
  status: string;
  deliverable: string | null;
  milestone: boolean;
  blockedBy: string[];
  body: string;
}
interface Plan {
  title: string;
  team: Record<string, string>;
  phases: string[];
  statuses: string[];
  tasks: PlanTask[];
}

const REPO: RepoRef = { id: 'demo-repo', nameWithOwner: 'demo/umbrella', url: '' };
const ME: Person = { id: 'demo-me', login: 'demo', name: 'Demo' };
// The demo's discussion starts empty, with the kind of categories a team would set on GitHub.
const CATEGORIES: ForumCategory[] = [
  { id: 'cat-general', name: 'Général', slug: 'general', emoji: '💬', description: '', canPost: true, answerable: false },
  { id: 'cat-ideas', name: 'Idées', slug: 'idees', emoji: '💡', description: '', canPost: true, answerable: false },
  { id: 'cat-goals', name: 'Objectifs à long terme', slug: 'objectifs-a-long-terme', emoji: '🎯', description: '', canPost: true, answerable: false },
  { id: 'cat-meetings', name: 'Réunions', slug: 'reunions', emoji: '📅', description: '', canPost: true, answerable: false },
  { id: 'cat-decisions', name: 'Décisions', slug: 'decisions', emoji: '✅', description: '', canPost: true, answerable: true },
];

/** The Umbrella plan, read from the bundled JSON. Changes live in memory only. */
export class DemoSource implements DataSource {
  kind = 'demo' as const;
  private plan: Plan | null = null;
  private next = 1000;
  private talk = new Map<string, Comment[]>();
  private asked: ClaudeRequest[] = [];
  private met: Meeting[] = [];
  private topics: Topic[] = [];
  private said = new Map<string, TopicMessage[]>();

  private async load(): Promise<Plan> {
    if (!this.plan) {
      const res = await fetch('./demo/umbrella.plan.json');
      if (!res.ok) throw new Error('The demo plan file is missing from this build.');
      this.plan = (await res.json()) as Plan;
    }
    return this.plan;
  }

  async viewer() {
    return ME;
  }

  async listProjects(): Promise<ProjectRef[]> {
    const plan = await this.load();
    return [{ id: 'demo', number: 1, title: plan.title, url: '', owner: 'demo' }];
  }

  async loadProject(ref: ProjectRef): Promise<ProjectData> {
    const plan = await this.load();
    const people = new Map<string, Person>(
      Object.keys(plan.team).map((k) => [k, { id: k, login: k, name: k }]),
    );
    const status = plan.statuses.map((name) => ({ id: `s:${name}`, name }));
    const phase = plan.phases.map((name) => ({ id: `p:${name}`, name }));
    const tasks: Task[] = plan.tasks.map((t, i) => ({
      id: t.id,
      itemId: `item:${t.id}`,
      number: i + 1,
      title: t.title,
      url: '',
      body: t.body,
      open: t.status !== 'Terminé',
      repo: REPO.nameWithOwner,
      repoId: REPO.id,
      assignees: t.owner === 'Équipe' ? [...people.values()] : t.owner && people.has(t.owner) ? [people.get(t.owner)!] : [],
      labels: t.milestone ? [{ name: 'jalon', color: '1b2559' }] : [],
      statusOptionId: `s:${t.status}`,
      statusName: t.status,
      phaseOptionId: `p:${t.phase}`,
      phase: t.phase,
      start: t.start,
      due: t.due,
      deliverable: t.deliverable,
      milestone: t.milestone,
      blockedBy: [...t.blockedBy],
      externalBlockedBy: [],
      prs: [],
      branches: [],
      commentCount: 0,
    }));
    return {
      ...ref,
      fields: {
        status: { id: 'f:status', options: status },
        phase: { id: 'f:phase', options: phase },
        start: { id: 'f:start' },
        due: { id: 'f:due' },
        deliverable: { id: 'f:deliverable' },
      },
      repos: [REPO],
      tasks,
      drafts: 0,
    };
  }

  async loadRepo(repo: RepoRef): Promise<RepoActivity> {
    const plan = await this.load();
    return {
      repo,
      defaultBranch: null,
      headOid: null,
      canPush: false,
      commits: [],
      pulls: [],
      people: Object.keys(plan.team).map((k) => ({ id: k, login: k, name: k })),
    };
  }

  async loadComments(task: Task): Promise<CommentPage> {
    const comments = [...(this.talk.get(task.id) ?? [])];
    return { comments, total: comments.length, earlier: null };
  }

  async loadMentionable(): Promise<Person[]> {
    const plan = await this.load();
    return Object.keys(plan.team).map((k) => ({ id: k, login: k, name: k }));
  }
  async loadRequests(): Promise<RequestList> {
    return { ready: true, requests: [...this.asked] };
  }

  async createRequest(task: Task, text: string): Promise<ClaudeRequest> {
    const n = this.next++;
    const made: ClaudeRequest = {
      id: `r${n}`,
      number: n,
      url: '',
      text: text.trim(),
      taskId: task.id,
      taskNumber: task.number,
      open: true,
      createdAt: new Date().toISOString(),
      author: ME,
      mine: true,
      answers: [],
    };
    this.asked = [made, ...this.asked];
    return made;
  }

  async loadMeetings(): Promise<MeetingList> {
    // the demo has no video-call link: that one lives in the real project's own repository
    return { ready: true, meetUrl: null, meetings: [...this.met] };
  }

  async createMeeting(_project: ProjectData, input: MeetingInput): Promise<Meeting> {
    if (meetingProblem(input)) throw new Error('This meeting needs a name, a date and a time.');
    const n = this.next++;
    const made: Meeting = {
      id: `m${n}`,
      number: n,
      url: '',
      repo: REPO.nameWithOwner,
      title: input.title.trim(),
      start: input.start,
      minutes: input.minutes,
      agenda: input.agenda.trim(),
      files: input.files.filter((f) => f.trim()),
      cancelled: false,
      createdAt: new Date().toISOString(),
      author: ME,
      mine: true,
    };
    this.met = [...this.met, made];
    return made;
  }

  async updateMeeting(before: Meeting, input: MeetingInput): Promise<Meeting> {
    if (meetingProblem(input)) throw new Error('This meeting needs a name, a date and a time.');
    const next: Meeting = { ...before, title: input.title.trim(), start: input.start, minutes: input.minutes, agenda: input.agenda.trim(), files: input.files.filter((f) => f.trim()) };
    this.met = this.met.map((m) => (m.id === before.id ? next : m));
    return next;
  }

  async setMeetingCancelled(target: Meeting, cancelled: boolean) {
    this.met = this.met.map((m) => (m.id === target.id ? { ...m, cancelled } : m));
  }

  async loadForum(_project: ProjectData, categoryId: string | null = null, _after: string | null = null, answered = false): Promise<Forum> {
    const topics = this.topics
      .filter((x) => (!categoryId || x.categoryId === categoryId) && (!answered || x.decision))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { ready: true, repo: REPO.nameWithOwner, categories: CATEGORIES, topics, total: topics.length, more: null };
  }

  async loadForumBadge(): Promise<ForumBadge> {
    return { repo: REPO.nameWithOwner, topics: this.topics.map((x) => ({ id: x.id, updatedAt: x.updatedAt, categoryId: x.categoryId })) };
  }

  async votePoll(topic: Topic, optionId: string): Promise<void> {
    this.topics = this.topics.map((x) => (x.id === topic.id && x.poll ? { ...x, poll: withVote(x.poll, optionId) } : x));
  }

  async react(subjectId: string, content: ReactionKind, on: boolean): Promise<ReactionCount[]> {
    const flip = (groups: ReactionCount[]) => {
      const mine = groups.some((g) => g.content === content && g.mine);
      return mine === on ? groups : toggleReaction(groups, content).groups;
    };
    let after: ReactionCount[] = [];
    const touch = <C extends { id: string; reactions: ReactionCount[] }>(c: C): C => (c.id === subjectId ? { ...c, reactions: (after = flip(c.reactions)) } : c);
    this.topics = this.topics.map(touch);
    for (const [k, list] of this.said) this.said.set(k, list.map((m) => ({ ...touch(m), replies: m.replies.map(touch) })));
    return after;
  }

  async setDecision(topic: Topic, messageId: string, on: boolean): Promise<Decision | null> {
    const list = (this.said.get(topic.id) ?? []).map((m) => ({ ...m, answer: on && m.id === messageId, canUnmarkAnswer: on && m.id === messageId }));
    this.said.set(topic.id, list);
    const chosen = list.find((m) => m.answer);
    const decision: Decision | null = chosen ? { message: chosen, at: new Date().toISOString(), by: ME.login } : null;
    this.topics = this.topics.map((x) => (x.id === topic.id ? { ...x, decision } : x));
    return decision;
  }

  async searchTopics(_project: ProjectData, words: string): Promise<Topic[]> {
    const want = words.toLowerCase().split(/\s+/).filter(Boolean);
    if (!want.length) return [];
    const text = (x: Topic) => `${x.title} ${x.body} ${(this.said.get(x.id) ?? []).map((m) => m.body).join(' ')}`.toLowerCase();
    return this.topics.filter((x) => want.every((w) => text(x).includes(w))).slice(0, 20);
  }

  async loadTopic(of: Topic): Promise<TopicPage> {
    const messages = [...(this.said.get(of.id) ?? [])];
    return { topic: this.topics.find((x) => x.id === of.id) ?? of, messages, total: messages.length, earlier: null };
  }

  async createTopic(_project: ProjectData, input: TopicInput): Promise<Topic> {
    if (topicProblem(input)) throw new Error('This topic needs a category, a title and a text.');
    const n = this.next++;
    const now = new Date().toISOString();
    const made: Topic = {
      id: `d${n}`,
      number: n,
      url: '',
      repo: REPO.nameWithOwner,
      title: topicTitle(input.title),
      body: input.body.trim(),
      categoryId: input.categoryId,
      createdAt: now,
      updatedAt: now,
      author: ME,
      mine: true,
      answers: 0,
      closed: false,
      locked: false,
      poll: null,
      reactions: [],
      canReact: true,
      canEdit: true,
      editedAt: null,
      decision: null,
    };
    this.topics = [made, ...this.topics];
    return made;
  }

  async addTopicMessage(to: Topic, body: string, replyTo: string | null = null): Promise<TopicComment> {
    const now = new Date().toISOString();
    const n = this.next++;
    const c: TopicComment = { id: `dc${n}`, body, createdAt: now, url: '', author: ME, mine: true, databaseId: n, reactions: [], canReact: true, canEdit: true, editedAt: null };
    const thread = this.said.get(to.id) ?? [];
    const answerable = CATEGORIES.some((x) => x.id === to.categoryId && x.answerable);
    this.said.set(
      to.id,
      replyTo
        ? thread.map((m) => (m.id === replyTo ? { ...m, replies: [...m.replies, c] } : m))
        : [...thread, { ...c, replies: [], moreReplies: 0, answer: false, canMarkAnswer: answerable, canUnmarkAnswer: false }],
    );
    this.topics = this.topics.map((x) => (x.id === to.id ? { ...x, updatedAt: now, answers: x.answers + (replyTo ? 0 : 1) } : x));
    return c;
  }

  async editTopic(of: Topic, change: TopicEdit): Promise<Topic> {
    const was = this.topics.find((x) => x.id === of.id) ?? of;
    const next: Topic = {
      ...was,
      ...(change.title !== undefined ? { title: topicTitle(change.title) } : {}),
      ...(change.body !== undefined ? { body: change.body, editedAt: new Date().toISOString() } : {}),
    };
    this.topics = this.topics.map((x) => (x.id === of.id ? next : x));
    return next;
  }

  async editTopicMessage(message: TopicComment, body: string): Promise<TopicComment> {
    const saved: TopicComment = { ...message, body, editedAt: new Date().toISOString() };
    for (const [k, list] of this.said) this.said.set(k, withEdited(list, saved));
    return saved;
  }

  async setStatus() {}
  async setDate() {}
  async setOpen() {}
  async addDependency() {}
  async removeDependency() {}
  async assign() {}

  async addComment(task: Task, body: string): Promise<Comment> {
    const c: Comment = { id: `c${this.next++}`, body, createdAt: new Date().toISOString(), url: '', author: ME, mine: true };
    this.talk.set(task.id, [...(this.talk.get(task.id) ?? []), c]);
    return c;
  }

  async createBranch(): Promise<string> {
    throw new Error('Branches need a real repository. Sign in with GitHub to create one.');
  }

  async createTask(project: ProjectData, input: NewTask): Promise<Task> {
    const n = this.next++;
    const phase = project.fields.phase?.options.find((o) => o.id === input.phaseOptionId) ?? null;
    const todo = project.fields.status?.options[0] ?? null;
    return {
      id: `new-${n}`,
      itemId: `item:new-${n}`,
      number: project.tasks.reduce((m, t) => Math.max(m, t.number), 0) + 1,
      title: input.title,
      url: '',
      body: input.body,
      open: true,
      repo: REPO.nameWithOwner,
      repoId: REPO.id,
      assignees: [],
      labels: [],
      statusOptionId: todo?.id ?? null,
      statusName: todo?.name ?? null,
      phaseOptionId: phase?.id ?? null,
      phase: phase?.name ?? null,
      start: null,
      due: null,
      deliverable: null,
      milestone: false,
      blockedBy: [...input.blockedBy],
      externalBlockedBy: [],
      prs: [],
      branches: [],
      commentCount: 0,
    };
  }
}

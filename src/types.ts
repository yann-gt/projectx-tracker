import type { TopicEdit, TopicInput } from './discussions.ts';
import type { Poll, ReactionCount, ReactionKind } from './forum.ts';
import type { MeetingInput } from './meetings.ts';

export type StatusCat = 'todo' | 'doing' | 'blocked' | 'done';

export interface Person {
  id: string;
  login: string;
  name?: string | null;
  avatarUrl?: string | null;
}

export interface FieldOption {
  id: string;
  name: string;
  color?: string | null;
}

export interface PullRef {
  id: string;
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  isDraft: boolean;
  checks: string | null; // SUCCESS | FAILURE | PENDING | ERROR | EXPECTED | null
}

export interface ExternalRef {
  id: string;
  number: number;
  title: string;
  url: string;
  open: boolean;
  repo: string;
}

export interface Task {
  id: string; // issue node id
  itemId: string | null; // project item id
  number: number;
  title: string;
  url: string;
  body: string;
  open: boolean;
  repo: string; // owner/name
  repoId: string;
  assignees: Person[];
  labels: { name: string; color: string }[];
  statusOptionId: string | null;
  statusName: string | null;
  phaseOptionId: string | null;
  phase: string | null;
  start: string | null;
  due: string | null;
  deliverable: string | null;
  milestone: boolean;
  blockedBy: string[]; // ids of tasks in this project
  externalBlockedBy: ExternalRef[]; // blockers that live outside this project
  prs: PullRef[];
  branches: string[];
  commentCount: number;
}

export interface ProjectFields {
  status: { id: string; options: FieldOption[] } | null;
  phase: { id: string; options: FieldOption[] } | null;
  start: { id: string } | null;
  due: { id: string } | null;
  deliverable: { id: string } | null;
}

export interface RepoRef {
  id: string;
  nameWithOwner: string;
  url: string;
}

export interface ProjectRef {
  id: string;
  number: number;
  title: string;
  url: string;
  owner: string;
}

export interface ProjectData extends ProjectRef {
  fields: ProjectFields;
  repos: RepoRef[];
  tasks: Task[];
  drafts: number; // draft items that are not issues yet
}

export interface Comment {
  id: string;
  author: Person | null;
  body: string;
  createdAt: string;
  url: string;
  mine: boolean; // written by the signed-in person
}

/** One page of a task's conversation, oldest first. */
export interface CommentPage {
  comments: Comment[];
  total: number; // every message on the task, loaded or not
  earlier: string | null; // cursor for the messages before this page, null when there are none
}

/** A request a teammate wrote to Claude about a task. On GitHub it is an issue of its own, off the board. */
export interface ClaudeRequest {
  id: string;
  number: number;
  url: string;
  text: string; // what the person wrote, without the footer that links it to its task
  taskId: string | null;
  taskNumber: number | null;
  open: boolean; // open = waiting for an answer, closed = handled
  createdAt: string;
  author: Person | null;
  mine: boolean;
  answers: Comment[];
}

/** Every request of one repository. `ready` is false while the repository has no request label yet. */
export interface RequestList {
  ready: boolean;
  requests: ClaudeRequest[];
}

/** A meeting on the calendar. On GitHub it is an issue of its own, off the board. */
export interface Meeting {
  id: string;
  number: number;
  url: string;
  repo: string; // owner/name
  title: string;
  start: string | null; // the instant it starts, in UTC; null when the issue was edited by hand and the date lost
  minutes: number;
  agenda: string;
  files: string[];
  cancelled: boolean; // closed on GitHub as "not planned"
  createdAt: string;
  author: Person | null;
  mine: boolean;
}

/**
 * Every meeting of a project's repositories. `ready` is false while none of them has the
 * meeting label yet. `meetUrl` is the standing video-call link from the project's settings
 * file, null when there is none.
 */
export interface MeetingList {
  ready: boolean;
  meetUrl: string | null;
  meetings: Meeting[];
}

/** A category of the group discussion: one of the repository's GitHub Discussions categories. */
export interface ForumCategory {
  id: string;
  name: string;
  slug: string; // its name in addresses on GitHub
  emoji: string; // the character alone, '' when the category has a custom picture
  description: string;
  canPost: boolean; // the signed-in person can start a topic in it
  answerable: boolean; // GitHub's question-and-answer format: a message can be chosen as the decision
}

/** The decision of a topic: the message chosen as its answer on GitHub, by whom and when. */
export interface Decision {
  message: Comment;
  at: string | null;
  by: string | null; // the login of who chose it
}

/** A topic of the group discussion. On GitHub it is a Discussion. */
export interface Topic {
  id: string;
  number: number;
  url: string;
  repo: string; // owner/name
  title: string;
  body: string;
  categoryId: string | null;
  createdAt: string;
  updatedAt: string; // the latest activity, the order topics are listed in
  author: Person | null;
  mine: boolean;
  answers: number; // messages written directly on the topic; replies under them are not counted
  closed: boolean;
  locked: boolean; // closed to new messages on GitHub
  poll: Poll | null; // made on github.com; the page shows it and takes votes
  reactions: ReactionCount[]; // on what was written to start the topic
  canReact: boolean;
  canEdit: boolean; // GitHub lets the signed-in person change its title and text
  editedAt: string | null; // when its text was last changed, null when it never was
  decision: Decision | null;
}

/** A message or a reply on a topic. */
export interface TopicComment extends Comment {
  databaseId: number | null; // its number on GitHub, in the message's address
  reactions: ReactionCount[];
  canReact: boolean;
  canEdit: boolean; // GitHub lets the signed-in person change it
  editedAt: string | null; // when it was last changed, null when it never was
}

/** A message on a topic, with the replies written under it. */
export interface TopicMessage extends TopicComment {
  replies: TopicComment[];
  moreReplies: number; // replies that exist on GitHub beyond the ones read
  answer: boolean; // marked as the answer on GitHub, in a question-and-answer category
  canMarkAnswer: boolean; // the signed-in person may choose it as the decision
  canUnmarkAnswer: boolean;
}

/** The first page of topics of a project, read for the unread badge only. */
export interface ForumBadge {
  repo: string;
  topics: { id: string; updatedAt: string; categoryId: string | null }[];
}

/** One page of a topic's messages, oldest first, with the topic as it is now. */
export interface TopicPage {
  topic: Topic;
  messages: TopicMessage[];
  total: number; // every message written directly on the topic, loaded or not
  earlier: string | null; // cursor for the messages before this page, null when there are none
}

/**
 * The group discussion of a project. `ready` is false while none of the project's
 * repositories has discussions turned on. `topics` is one page, latest activity first;
 * `more` is the cursor for the next page, null when there is none.
 */
export interface Forum {
  ready: boolean;
  repo: string | null; // owner/name of the repository the topics live in
  categories: ForumCategory[];
  topics: Topic[];
  total: number; // every topic of the category asked for, loaded or not
  more: string | null;
}

export interface Commit {
  oid: string;
  message: string;
  date: string;
  url: string;
  author: string;
  checks: string | null;
}

export interface OpenPull extends PullRef {
  author: string;
  updatedAt: string;
  closes: string[]; // issue node ids
}

export interface RepoActivity {
  repo: RepoRef;
  defaultBranch: string | null;
  headOid: string | null;
  canPush: boolean;
  commits: Commit[];
  pulls: OpenPull[];
  people: Person[];
}

export interface NewTask {
  repoId: string;
  title: string;
  body: string;
  phaseOptionId: string | null;
  blockedBy: string[];
}

/** Everything the interface needs from a backend. GitHub and the demo plan both implement it. */
export interface DataSource {
  kind: 'github' | 'demo';
  viewer(): Promise<Person>;
  listProjects(): Promise<ProjectRef[]>;
  loadProject(ref: ProjectRef): Promise<ProjectData>;
  loadRepo(repo: RepoRef): Promise<RepoActivity>;
  /** The latest messages of a task, or the page before `earlier`. */
  loadComments(task: Task, earlier?: string | null): Promise<CommentPage>;
  /** The people who can be @mentioned in a repository: on a task, or on a topic of the discussion. */
  loadMentionable(where: { repo: string }): Promise<Person[]>;
  /** The requests to Claude in the task's repository, for every task. `fresh` skips the short-lived copy kept in memory. */
  loadRequests(task: Task, fresh?: boolean): Promise<RequestList>;
  createRequest(task: Task, text: string): Promise<ClaudeRequest>;
  /** The meetings of the project's repositories and the video-call link. `fresh` skips the short-lived copy kept in memory. */
  loadMeetings(project: ProjectData, fresh?: boolean): Promise<MeetingList>;
  createMeeting(project: ProjectData, input: MeetingInput): Promise<Meeting>;
  updateMeeting(meeting: Meeting, input: MeetingInput): Promise<Meeting>;
  /** Cancelled meetings stay on the calendar, struck through, and can be put back. */
  setMeetingCancelled(meeting: Meeting, cancelled: boolean): Promise<void>;
  /** The group discussion: its categories and one page of topics, of one category or of all, after `after`; `answered` keeps the topics with a decision. */
  loadForum(project: ProjectData, categoryId?: string | null, after?: string | null, answered?: boolean): Promise<Forum>;
  /** The first page of topics, for the unread badge; null when the project has no discussion. */
  loadForumBadge(project: ProjectData): Promise<ForumBadge | null>;
  /** A topic's latest messages, or the page before `earlier`. */
  loadTopic(topic: Topic, earlier?: string | null): Promise<TopicPage>;
  createTopic(project: ProjectData, input: TopicInput): Promise<Topic>;
  /** A message on a topic, or a reply under the message `replyTo`. */
  addTopicMessage(topic: Topic, body: string, replyTo?: string | null): Promise<TopicComment>;
  /** A topic's title, the text that starts it, or both, changed. The topic as GitHub has it after. */
  editTopic(topic: Topic, change: TopicEdit): Promise<Topic>;
  /** A message or a reply of a topic with a new text. The message as GitHub has it after. */
  editTopicMessage(message: TopicComment, body: string): Promise<TopicComment>;
  /** A vote for one option of a topic's poll. */
  votePoll(topic: Topic, optionId: string): Promise<void>;
  /** The signed-in person's own reaction on a topic, a message or a reply (by its id), added or taken back. GitHub's groups after it, when it says. */
  react(subjectId: string, content: ReactionKind, on: boolean): Promise<ReactionCount[] | null>;
  /** A message chosen as its topic's decision, or no longer. The topic's decision as GitHub has it after. */
  setDecision(topic: Topic, messageId: string, on: boolean): Promise<Decision | null>;
  /** Topics of the project's discussion found by words, at most 20. */
  searchTopics(project: ProjectData, words: string): Promise<Topic[]>;
  setStatus(project: ProjectData, task: Task, optionId: string): Promise<void>;
  setDate(project: ProjectData, task: Task, which: 'start' | 'due', date: string | null): Promise<void>;
  setOpen(task: Task, open: boolean): Promise<void>;
  addDependency(blocked: Task, blocker: Task): Promise<void>;
  removeDependency(blocked: Task, blocker: Task): Promise<void>;
  assign(task: Task, person: Person, on: boolean): Promise<void>;
  addComment(task: Task, body: string): Promise<Comment>;
  createBranch(task: Task, repo: RepoActivity, name: string): Promise<string>;
  createTask(project: ProjectData, input: NewTask): Promise<Task>;
}

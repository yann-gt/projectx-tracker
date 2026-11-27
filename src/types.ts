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
  /** The people who can be @mentioned on a task. */
  loadMentionable(task: Task): Promise<Person[]>;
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

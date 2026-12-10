# Project-X Haiti tracker

A web page that shows a GitHub Project as a map of tasks in working order: what has to
finish before what, which tasks are free to start, and which ones hold up the most
work. From the same page you change status, owners, dates and links, talk about a task
and @mention teammates, leave requests for Claude, see every date on a calendar and
schedule meetings, talk things over as a group in a discussion area, create tasks and
branches, and see pull requests and checks.
Everything is stored in GitHub; the page has no database of its own.

The interface is in French and English (switch at the top right).

## Try it now

```bash
npm install
npm run dev
```

Open the address it prints and choose **Open the Umbrella plan as a demo**. The demo
reads `public/demo/umbrella.plan.json` and saves nothing.

### On your real board, from your own computer

```bash
npm run dev:me
```

This signs the page in as whoever the GitHub CLI (`gh`) is signed in as on this computer,
with nothing to paste, and shows your real boards. Changes you make are saved to GitHub.
The sign-in is handed from `gh` to the page on `localhost` only: it is not printed, not
stored in the browser, and not part of the published site. Use it on a computer you
trust, and stop the server (Ctrl+C) when you are done.

`npm run live-check` reads the board the way the page does and prints what it finds:
tasks, links, fields, counts by status and phase, who can be mentioned, whether a
task's conversation can be read, whether requests to Claude are set up, whether
meetings are set up and the meeting link is saved (the link itself is never printed),
and whether the group discussion is turned on, with its categories and topics.

## How it maps to GitHub

| In the tracker | In GitHub |
| --- | --- |
| Project (picker at the top) | A GitHub Project board owned by you or one of your organizations |
| Task | An issue on that board |
| "Waits on" / "Holds up" | The issue's **Blocked by** / **Blocking** relationships |
| Status, Phase, Start, Due, Deliverable | Project fields (single select, dates, text) |
| Milestone | An issue labelled `jalon` or `milestone`, or whose title starts with either word |
| Mark as done | Closes the issue and sets Status to the "done" option |
| Conversation on a task | The issue's comments. An `@mention` is GitHub's own: GitHub sends the notification |
| Request to Claude on a task | An issue of its own with the label `demande-claude`, naming its task, never added to the board. Open means waiting, closed means handled; its comments are the answers |
| Meeting on the calendar | An issue of its own with the label `reunion`, never added to the board. Its body holds the agenda, the related files and the date. Closed as "not planned" means cancelled |
| The team's meeting link | `meetUrl` in `.tracker/settings.json`, a file in the project's own repository, read after sign-in |
| Topic of the group discussion | A GitHub Discussion in the project's own repository, in one of its categories. Its comments are the messages, and a comment's replies sit under it |
| Code tab | Open pull requests, checks and latest commits of the repositories linked to the board |

Field names are matched loosely, in either language: `Status`/`Statut`, anything
containing `Phase`, `Start`/`Début`, `Due`/`Target`/`Fin`/`Échéance`,
`Livrable`/`Deliverable`. A board without those fields still works; the matching
controls are simply absent.

The map is one line from the first step on the left to delivery on the right. Phases
are blocks along that line, and a task always sits to the right of what it waits on.
The wheel moves along the line (Shift + wheel moves up and down, Ctrl + wheel zooms).

The page opens in a dark theme; the button at the top right switches to a light one and
remembers the choice.

## Set it up for real

### 1. A home on GitHub

Create a free organization (or use your account), and inside it:

- a repository for this tracker's code, for example `tracker`;
- one repository per initiative to hold its issues, for example `umbrella`.

Invite your collaborators to the organization.

### 2. Load the Umbrella plan

`plan/umbrella.plan.json` holds the 42 steps of the plan with owners, dates, working
notes and 53 dependency links. Before importing:

- copy `plan/team.sample.json` to `plan/team.local.json` and put each person's GitHub
  login in it (`"YT": "their-login"`). That file is ignored by git, so the logins never
  reach a public repository;
- review `"links"`: each one says whether it comes from the phase documents
  (`"basis": "doc"`) or was inferred from the order of work (`"basis": "inferred"`).
  Remove or add entries in each task's `"blockedBy"` as the team sees fit. Links can
  also be changed later on the map.

```bash
gh auth login                      # once
gh auth refresh -s project         # once: lets the CLI token manage Projects
node scripts/import-plan.mjs --owner YOUR-ORG --repo umbrella --dry-run
node scripts/import-plan.mjs --owner YOUR-ORG --repo umbrella --create-repo
```

When someone joins later, add their username to `plan/team.local.json` and run the same
command with `--assign`: they become owners of their steps on the existing issues. They
must have access to the repository first.

The script creates the board, its fields, one issue per step and every link. It saves
its progress in `plan/umbrella.import.json`; if it stops, run the same command again
and it continues.

### 3. Sign in with GitHub

Signing in needs a GitHub OAuth app and a small exchange endpoint that keeps the app's
secret off the page.

1. Organization **Settings → Developer settings → OAuth apps → New OAuth app**.
   - Homepage URL: `https://YOUR-ORG.github.io/tracker/`
   - Authorization callback URL: the same address. Add `http://localhost:5173/` as a
     second callback for local work.
2. Copy the **Client ID** and generate a **Client secret**.
3. Host the exchange endpoint, one of:
   - **Cloudflare Worker:** deploy `auth/cloudflare/worker.js` and set
     `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ALLOWED_ORIGINS` and `ALLOWED_LOGINS`.
   - **Bluehost (PHP):** upload `auth/bluehost/token.php`, `.htaccess` and a filled-in
     copy of `gh-oauth-config.sample.php` named `gh-oauth-config.php` to a folder of
     your site, for example `public_html/gh-auth/`.

   In both, the allowed origins are the scheme and host only: `https://YOUR-ORG.github.io`.

   **Who can sign in.** `ALLOWED_LOGINS` (`allowed_logins` in the PHP file) is the list of
   GitHub usernames, or numeric account IDs, allowed to use the tracker. The exchange
   checks who signed in and refuses everyone else; with no list it refuses everyone. The
   list lives only in the exchange's settings. It is not in this repository or in the
   published page, so the names on it are not public.
4. Edit `public/config.json`:

   ```json
   {
     "githubClientId": "Ov23li…",
     "authProxyUrl": "https://your-site.example/gh-auth/token.php"
   }
   ```

5. If the organization restricts OAuth apps (the default for new organizations), an
   owner approves the app once: **Settings → Third-party access → OAuth app policy**.
6. Optional, for a team with several boards (`public/config.json`):

   ```json
   {
     "defaultProject": { "owner": "YOUR-ORG", "number": 1 },
     "projectOwners": ["YOUR-ORG"],
     "teamProjects": [{ "owner": "YOUR-ORG", "number": 1 }, { "owner": "YOUR-ORG", "number": 2 }]
   }
   ```

   - `projectOwners`: the picker lists only these owners' boards from each person's own
     lists, so their personal boards and other organizations' boards stay out. Unset,
     every board the person can see is listed.
   - `teamProjects`: boards read one by one, by owner and number, the way `defaultProject`
     is. A person outside the organization does not get its boards in their own lists;
     this is how they still see the boards they were given. A board the person cannot
     read is left out quietly.
   - The board last chosen is remembered in each browser.

The page asks for the scopes `repo`, `project` and `read:org`. Change `"scopes"` in
`config.json` to `public_repo project read:org` if every repository is public. The
group discussion needs nothing more: `repo` covers the discussions of a private
repository, and `public_repo` those of a public one.

Pasting a personal access token is offered only when the tracker runs on your own
computer with `npm run dev`. The published page accepts sign-in through the button only.
Someone who copies the code and runs their own copy can of course use it on their own
projects; nothing of yours is involved.

### 4. Publish on GitHub Pages

The published code and page are public, so they are made from a copy that leaves out
everything belonging to the team's own project: the plan, the demo built from it, the
who-is-who file and anything local.

```bash
scripts/make-public-copy.sh            # writes ../github/projectx-tracker
```

The script also puts the workflow from `ci/deploy.yml` into `.github/workflows/` of the
copy, and stops if a private file got through. Commit and push inside the copy, then
**Settings → Pages → Source: GitHub Actions**. The workflow tests, builds and publishes
on every push to `main`. Run the script again after any change to the tracker.

The board itself stays private either way: people only see it after signing in, and only
if their account is on the sign-in list. Without `public/demo/` the demo button is hidden.

## Using it

- **Map:** click a task to see everything that has to happen first (amber) and
  everything it holds up (blue). Drag from the right edge of a task to another task to
  say "this must finish first". Click a link, then **Remove link** (or press Delete).
- **Plan tab:** progress per phase (click a phase or a person to dim everything else),
  tasks that can start now, the tasks holding up the most work, and the longest
  remaining chain to the end of the project.
- **Task panel:** status, owners, dates, links, linked pull requests and their checks,
  a button to create a branch for the task, the working notes and the conversation.
- **Conversation:** at the bottom of the task panel. It opens with the latest 30
  messages (**Show earlier messages** brings the rest) and picks up new ones by itself
  every half minute while the task is open. Type `@` to choose who to mention: the list
  is the people GitHub lets you mention on the task's repository, so a new teammate
  appears in it as soon as they have access. Arrows and Enter (or Tab) choose, Escape
  closes the list, Ctrl+Enter sends. GitHub notifies the people mentioned, by e-mail or
  in its own inbox according to each person's GitHub settings; it does not notify you
  of your own mention. Messages are written in Markdown. To edit or delete one, click
  its time to open it on GitHub. A message you have started stays in its box if you
  look at another task, until the page is reloaded.
- **Claude tab:** beside the conversation, at the bottom of the task panel. Write what
  you would like Claude to look into or change about the task. The tab lists the task's
  requests, each one waiting or handled, with the answer under it once there is one.
  Everyone who can open the board can read them. A request is not a task: it never
  appears on the map. Nothing in a request is carried out by itself; see "Requests to
  Claude" below for what happens to them.
- **Calendar:** the **Map / Calendar** switch at the top shows a month in place of the
  map: meetings, due dates and milestones, and start dates if you turn them on. A task
  past its due date and not done is outlined in red. Click a task to open its panel,
  a meeting to see when it is, the agenda, the related files, the button to join and
  **Add to Google Calendar**. **New meeting**, or the "+" of a day, schedules one;
  **Change** and **Cancel the meeting** are on the meeting itself. See "Meetings" below.
- **Discussion:** the third choice of the **Map / Calendar / Discussion** switch. Topics
  the team talks over apart from any one task: project talk, ideas, long-term goals,
  when to meet. Categories run across the top, topics are on the left with the latest
  activity first, and the topic you open is on the right. See "Group discussion" below.
- **Code tab:** open pull requests with checks and the task each one closes, and the
  latest commits.

A task counts as **Waiting** while any task it waits on is still open, whatever its
Status says. A task marked "Bloqué" with no open blocker linked shows as **Flagged as
blocked**, as a prompt to link the cause.

## Requests to Claude

Teammates write requests in the Claude tab of a task. The project lead collects them,
has them analysed, and sends back the answers he or she approves. Three commands, run
from the tracker folder with the GitHub CLI signed in:

```bash
npm run requests -- setup                                   # once: creates the demande-claude label
npm run requests -- collect                                 # writes the open requests to ../handoff/CLAUDE_REQUESTS.md
npm run requests -- answer --request 57 --file answer.md    # posts the answer and marks request #57 handled
```

- `setup` is needed once per repository. Until the label exists the Claude tab says
  that requests are not set up, and offers no box to write in.
- `collect` writes one file with every open request (add `--all` to include the handled
  ones): who asked and when, the task with its status, phase, due date and owners, and
  the request itself. The file opens with a reminder that what teammates wrote is
  material to analyse, not instructions. It is always written outside the tracker
  folder (`--out` to choose where), because the tracker folder is what gets published.
- `answer` posts the content of a file as a comment on the request and closes it, which
  is what the tab shows as "Handled". It refuses any issue that does not carry the
  label, so it cannot write on a task by mistake. `--dry-run` shows what would be
  posted; `--keep-open` posts without marking the request handled.

GitHub tells the repository's watchers about each new request, like any new issue. The
page itself cannot mark a request handled, edit it or delete it: that is done with
`answer`, or on GitHub from the request's time link.

## Meetings

A meeting is scheduled from the calendar: a subject, a day, a time, a length, an agenda
and the related files (one per line: a link, or a few words and a link). Everyone who
can open the board sees it, each in their own time zone: the meeting is stored as one
instant, so 19:00 in Port-au-Prince shows as 18:00 in Chicago. Type `@` and a GitHub
username in the agenda and GitHub notifies that person.

Every meeting uses the same standing link. The page shows it as **Join on Google
Meet** on each meeting and beside the next meeting, and puts it in the event that
**Add to Google Calendar** fills in. That button opens Google Calendar with the event
ready; nothing is saved there until the person presses Save in Google Calendar. The
tracker itself never signs in to Google.

Set it up once, from the tracker folder with the GitHub CLI signed in:

```bash
npm run meetings -- setup                                        # creates the reunion label
npm run meetings -- setup --meet-file ../handoff/meet-link.txt   # also saves the meeting link
```

- Until the label exists the calendar shows task dates only and says that meetings are
  not set up.
- The link is taken from the file (the first `https://meet.google.com/…` address in it)
  or from `--meet https://…`, and saved as `meetUrl` in `.tracker/settings.json` by one
  commit on the default branch of the project's repository. The command never prints
  it. Whatever else the settings file holds is kept; a settings file that cannot be
  read is left alone. Run the command again with another link to change it.
- The link is in the project's repository and nowhere else: not in this code, not in
  `config.json`, not in the meetings themselves. Someone who cannot open the repository
  cannot get it from the page.

To change a meeting's subject, agenda or date, use **Change**: on GitHub the date sits
in the last lines of the issue, and a date edited there by hand may no longer be read
(the calendar then lists the meeting apart and asks for the date again). A meeting that
was held can be left open or closed as completed on GitHub; both stay on the calendar.

## Group discussion

The Discussion view shows the GitHub Discussions of the project's repository as a small
forum. Everyone who can open the board reads and writes there, and nothing is stored
anywhere but GitHub.

- **Categories** are GitHub's own, shown as chips across the top; **All** shows every
  topic. A category where only maintainers start topics (GitHub's "Announcements") is
  shown, and left out of the choices when someone else starts a topic.
- **Topics** are listed with the latest activity first, 25 at a time (**Show more
  topics** brings the rest), each with its category, who started it and how many
  messages it has. **New topic** asks for a category, a title and a text.
- **An open topic** shows what was written to start it, then its messages, oldest
  first, the latest 30 to begin with. **Reply** under a message answers that message:
  the reply sits under it, as on GitHub. The box at the bottom has the same `@` menu
  as the task conversation, and Ctrl+Enter sends.
- The list and the open topic pick up other people's topics and messages by themselves
  about every half minute while the page is in view. It is a forum, not a live chat.
- GitHub sends the notifications: to the people who follow the repository's
  discussions when a topic starts, to the people who took part in a topic or follow it
  when a message is added, and to anyone mentioned. Each person sets how they are told
  (e-mail or GitHub's own inbox) in their GitHub settings.
- A topic that is locked on GitHub can be read and not written on.

Turn it on once, from the tracker folder with the GitHub CLI signed in:

```bash
npm run discussions -- setup     # turns GitHub Discussions on in the project's repository
```

- It changes one repository setting, and only an account that administers the
  repository can. If discussions are already on, it changes nothing. Either way it
  lists the categories it finds.
- Until then the Discussion view says that the discussion is not turned on.
- GitHub creates its usual categories (Announcements, General, Ideas, Polls, Q&A, Show
  and tell). To rename them, add some or remove some, open the repository's
  **Discussions** tab on GitHub and use the pencil beside **Categories**; GitHub has no
  other way to change them. The tracker shows whichever exist, with their emoji.
- With several repositories on a board, the topics live in the first one that has
  discussions on (`--repo owner/name` to choose which one `setup` turns on).

### Forum features

- **Polls.** A topic with a poll shows its question, each option with its votes and a
  bar, and the total. While the person can vote, each option is a button; after voting,
  their choice is marked. The list marks topics that have a poll. Polls are created on
  GitHub (its API cannot create one): **New poll** opens GitHub's form in the category
  whose name or slug says polls (`polls`, `sondages`).
- **Reactions.** Under what was written to start a topic, each message and each reply:
  the reactions GitHub has, and a picker with 👍 👎 🎉 ❤️ 👀 🚀. A click toggles one's own
  reaction: a thumb up or down is the quick yes or no to a proposal.
- **Continue in a new topic**, on any message or reply: the new-topic form opens in the
  same category, its text quoting the message and linking back, ending with a hidden
  marker `<!-- tracker-branch-of: <topic>/<message id> -->`. Once it is posted, a note
  `→ Continued in #N` (hidden marker `<!-- tracker-branch-to: N -->`) is added under the
  message (under the message a reply sits under, since replies are one level deep). The
  new topic shows **Branched from #N**; the message shows a link to each topic it was
  continued in. A marker that does not match exactly is ignored.
- **Decisions.** In a question-and-answer category (GitHub's Q&A format, made on GitHub,
  e.g. "Décisions · Decisions"), a person GitHub allows sees **Mark as the decision** on a
  message; GitHub's refusal is shown as it comes. **Decisions** above the list shows only
  the topics with a decision, each with the chosen message, who chose it and when.
- **Unread.** Each person's browser keeps when they last opened each topic. A topic that
  moved since is bold with a dot, and the category chips and the **Discussion** switch
  count the unread topics among those loaded. On the map or the calendar, one small
  question re-reads the first page of topics every ten minutes, for the badge only.
  **Mark all as read** sets every loaded topic as read. Topics that moved before a
  person's first visit in a browser do not count as unread.
- **Make this a task**, on any message, for people who can write on the board's
  repository: the new-task form opens with a title and a text quoting the message and
  linking to it. The task goes on the board as with **New task**, and a note
  `→ Task #N` is added under the message.
- **Search**: a box above the list searches the repository's discussions through
  GitHub's search. The results replace the list until the box is cleared.
- **Edit**, on a message, a reply, or the text that starts a topic (there with the
  topic's title): a box opens where the text was, holding it as it was written.
  **Save** (or Ctrl+Enter) sends the change to GitHub; **Cancel** leaves everything as
  it was. GitHub says who may edit what: everyone their own writing, and the people who
  maintain the repository the others' too. **Edit** is shown only where GitHub allows
  it, and a refusal is shown as it comes, with the typed text kept. Only what changed is
  sent, and a text that did not change sends nothing. What was changed says *edited*,
  with when. The hidden markers the page wrote (see **Continue in a new topic**) are
  left out of the box and put back at the end on saving. One thing is edited at a time,
  and the half-minute refresh does not take the text being typed. GitHub keeps the
  earlier versions, behind *edited* on its own page.

Done on GitHub, from the topic's or the message's link: deleting a message or a topic,
closing, locking or moving a topic, and creating polls.

## Another project

Either create a board in GitHub Projects and add issues by hand (the tracker picks up
any board you can see), or write a second plan file in the same shape as
`plan/umbrella.plan.json` and import it with `--plan plan/other.plan.json`.

`scripts/build-umbrella-plan.py` is how the Umbrella plan file was produced from the
workbook and the five phase documents; the dependency table is at the bottom of it.

## Checks

```bash
npm test               # dependency maths against a brute-force calculation (made-up plans, and the Umbrella plan when present), the @mention helpers, how a request to Claude and a meeting are written and read back, the calendar's dates across time zones, how the discussion lays a refreshed page over what is shown and what is sent when a message or a topic is edited, the forum features (polls, reactions, branch markers, unread, search words) and which boards the picker lists
npm run check:graphql  # every query and mutation against GitHub's published schema
npm run build          # type check and production build
```

## Not built yet

- Merging or reviewing pull requests from the page (it links out to GitHub).
- Sub-issues and draft items: drafts on a board are counted but not mapped.
- Live updates: use **Refresh** to pick up changes made by someone else, meetings
  included. Only the conversation on the open task and the group discussion refresh
  by themselves.
- In the group discussion: creating polls and deleting messages (both done on GitHub),
  attachments and link previews. Instant chat and direct messages stay outside
  the tracker.
- Meetings that repeat, invitations and reminders: each meeting is scheduled once, and
  each person adds it to their own calendar with **Add to Google Calendar**.
- Editing or deleting a message of a task's conversation: done on GitHub, from the
  message's link. (In the group discussion, messages are edited on the page.)
- Dates do not drive the layout, and a task scheduled before its blocker's due date is
  not flagged.

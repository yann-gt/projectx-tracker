// Every GraphQL document the app sends to GitHub lives here as a plain string,
// so `npm run check:graphql` can validate each one against GitHub's published schema.

const PERSON = `id login name avatarUrl`;

const ISSUE = /* GraphQL */ `
fragment IssueFields on Issue {
  id number title url body state
  repository { id nameWithOwner }
  assignees(first: 10) { nodes { ${PERSON} } }
  labels(first: 15) { nodes { name color } }
  comments { totalCount }
  blockedBy(first: 50) {
    nodes { id number title url state repository { nameWithOwner } }
  }
  closedByPullRequestsReferences(first: 5, includeClosedPrs: true) {
    nodes {
      id number title url state isDraft
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    }
  }
  linkedBranches(first: 5) { nodes { ref { name } } }
}`;

const PROJECT_REF = `id number title url closed owner { __typename ... on Organization { login } ... on User { login } }`;

export const VIEWER = /* GraphQL */ `
query Viewer { viewer { ${PERSON} } }`;

export const PROJECTS = /* GraphQL */ `
query Projects {
  viewer {
    projectsV2(first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ${PROJECT_REF} } }
    organizations(first: 30) {
      nodes {
        login
        projectsV2(first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ${PROJECT_REF} } }
      }
    }
  }
}`;

/** The team's board named in config.json, which a collaborator does not own and so does not get from PROJECTS. */
export const DEFAULT_PROJECT = /* GraphQL */ `
query DefaultProject($owner: String!, $number: Int!) {
  repositoryOwner(login: $owner) {
    ... on User { projectV2(number: $number) { ${PROJECT_REF} } }
    ... on Organization { projectV2(number: $number) { ${PROJECT_REF} } }
  }
}`;

export const PROJECT = /* GraphQL */ `
query Project($id: ID!, $cursor: String) {
  node(id: $id) {
    ... on ProjectV2 {
      ${PROJECT_REF}
      fields(first: 50) {
        nodes {
          __typename
          ... on ProjectV2Field { id name dataType }
          ... on ProjectV2SingleSelectField { id name dataType options { id name color } }
        }
      }
      repositories(first: 20) { nodes { id nameWithOwner url } }
      items(first: 50, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id isArchived
          fieldValues(first: 30) {
            nodes {
              __typename
              ... on ProjectV2ItemFieldSingleSelectValue {
                optionId name field { ... on ProjectV2SingleSelectField { id } }
              }
              ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2Field { id } } }
              ... on ProjectV2ItemFieldTextValue { text field { ... on ProjectV2Field { id } } }
            }
          }
          content {
            __typename
            ... on Issue { ...IssueFields }
          }
        }
      }
    }
  }
}
${ISSUE}`;

export const REPO = /* GraphQL */ `
query Repo($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    id nameWithOwner url viewerPermission
    defaultBranchRef {
      name
      target {
        oid
        ... on Commit {
          history(first: 8) {
            nodes {
              oid messageHeadline committedDate url
              author { name user { login } }
              statusCheckRollup { state }
            }
          }
        }
      }
    }
    pullRequests(first: 20, states: OPEN, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        id number title url state isDraft updatedAt
        author { login }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
        closingIssuesReferences(first: 5) { nodes { id } }
      }
    }
    assignableUsers(first: 50) { nodes { ${PERSON} } }
  }
}`;

const COMMENT = `id body createdAt url viewerDidAuthor author { login avatarUrl ... on User { name } }`;

// The conversation on a task: its latest messages, or the page before $before.
export const COMMENTS = /* GraphQL */ `
query Comments($id: ID!, $before: String) {
  node(id: $id) {
    ... on Issue {
      comments(last: 30, before: $before) {
        totalCount
        pageInfo { hasPreviousPage startCursor }
        nodes { ${COMMENT} }
      }
    }
  }
}`;

// Who can be @mentioned on a repository (GitHub's own list, the one its comment box uses).
export const MENTIONABLE = /* GraphQL */ `
query Mentionable($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    mentionableUsers(first: 100) { nodes { ${PERSON} } }
  }
}`;

export const SET_FIELD = /* GraphQL */ `
mutation SetField($project: ID!, $item: ID!, $field: ID!, $value: ProjectV2FieldValue!) {
  updateProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field, value: $value }) {
    projectV2Item { id }
  }
}`;

export const CLEAR_FIELD = /* GraphQL */ `
mutation ClearField($project: ID!, $item: ID!, $field: ID!) {
  clearProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field }) {
    projectV2Item { id }
  }
}`;

export const ADD_BLOCKED_BY = /* GraphQL */ `
mutation AddBlockedBy($issue: ID!, $blocker: ID!) {
  addBlockedBy(input: { issueId: $issue, blockingIssueId: $blocker }) { issue { id } }
}`;

export const REMOVE_BLOCKED_BY = /* GraphQL */ `
mutation RemoveBlockedBy($issue: ID!, $blocker: ID!) {
  removeBlockedBy(input: { issueId: $issue, blockingIssueId: $blocker }) { issue { id } }
}`;

export const CLOSE_ISSUE = /* GraphQL */ `
mutation CloseIssue($id: ID!) {
  closeIssue(input: { issueId: $id, stateReason: COMPLETED }) { issue { id state } }
}`;

export const REOPEN_ISSUE = /* GraphQL */ `
mutation ReopenIssue($id: ID!) {
  reopenIssue(input: { issueId: $id }) { issue { id state } }
}`;

export const ASSIGN = /* GraphQL */ `
mutation Assign($id: ID!, $people: [ID!]!) {
  addAssigneesToAssignable(input: { assignableId: $id, assigneeIds: $people }) { clientMutationId }
}`;

export const UNASSIGN = /* GraphQL */ `
mutation Unassign($id: ID!, $people: [ID!]!) {
  removeAssigneesFromAssignable(input: { assignableId: $id, assigneeIds: $people }) { clientMutationId }
}`;

export const ADD_COMMENT = /* GraphQL */ `
mutation AddComment($id: ID!, $body: String!) {
  addComment(input: { subjectId: $id, body: $body }) {
    commentEdge { node { ${COMMENT} } }
  }
}`;

export const CREATE_BRANCH = /* GraphQL */ `
mutation CreateBranch($issue: ID!, $repo: ID!, $oid: GitObjectID!, $name: String!) {
  createLinkedBranch(input: { issueId: $issue, repositoryId: $repo, oid: $oid, name: $name }) {
    linkedBranch { ref { name } }
  }
}`;

export const CREATE_ISSUE = /* GraphQL */ `
mutation CreateIssue($repo: ID!, $title: String!, $body: String) {
  createIssue(input: { repositoryId: $repo, title: $title, body: $body }) { issue { ...IssueFields } }
}
${ISSUE}`;

export const ADD_TO_PROJECT = /* GraphQL */ `
mutation AddToProject($project: ID!, $content: ID!) {
  addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
}`;

// ----- requests to Claude -----
// A request is an issue with the request label, kept off the board. Its comments are the answers.
const REQUEST = `
  id number url body state createdAt viewerDidAuthor
  author { login avatarUrl ... on User { name } }
  comments(last: 20) { nodes { ${COMMENT} } }`;

// Every request of a repository, newest first, and the label that marks them (null until it is created).
export const REQUESTS = /* GraphQL */ `
query Requests($owner: String!, $name: String!, $label: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    id
    label(name: $label) { id name }
    issues(first: 50, after: $cursor, labels: [$label], orderBy: { field: CREATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { ${REQUEST} }
    }
  }
}`;

export const CREATE_REQUEST = /* GraphQL */ `
mutation CreateRequest($repo: ID!, $title: String!, $body: String!, $labels: [ID!]!) {
  createIssue(input: { repositoryId: $repo, title: $title, body: $body, labelIds: $labels }) {
    issue { ${REQUEST} }
  }
}`;

// ----- meetings -----
// A meeting is an issue with the meeting label, kept off the board. Closed as "not planned" means cancelled.
const MEETING = `
  id number url title body state stateReason createdAt viewerDidAuthor
  repository { nameWithOwner }
  author { login avatarUrl ... on User { name } }`;

// Every meeting of a repository, newest first, the label that marks them (null until it is
// created) and the project's settings file, which holds the link of the video call.
export const MEETINGS = /* GraphQL */ `
query Meetings($owner: String!, $name: String!, $label: String!, $settings: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    id
    label(name: $label) { id name }
    settings: object(expression: $settings) { ... on Blob { text } }
    issues(first: 50, after: $cursor, labels: [$label], orderBy: { field: CREATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { ${MEETING} }
    }
  }
}`;

export const CREATE_MEETING = /* GraphQL */ `
mutation CreateMeeting($repo: ID!, $title: String!, $body: String!, $labels: [ID!]!) {
  createIssue(input: { repositoryId: $repo, title: $title, body: $body, labelIds: $labels }) {
    issue { ${MEETING} }
  }
}`;

export const UPDATE_MEETING = /* GraphQL */ `
mutation UpdateMeeting($id: ID!, $title: String!, $body: String!) {
  updateIssue(input: { id: $id, title: $title, body: $body }) {
    issue { ${MEETING} }
  }
}`;

export const CANCEL_MEETING = /* GraphQL */ `
mutation CancelMeeting($id: ID!) {
  closeIssue(input: { issueId: $id, stateReason: NOT_PLANNED }) { issue { id state stateReason } }
}`;

// ----- group discussion -----
// A topic is a GitHub Discussion of the project's repository. Its comments are the messages;
// a comment's replies sit under it.
const TOPIC = `
  id number title url body createdAt updatedAt closed locked viewerDidAuthor
  repository { nameWithOwner }
  category { id }
  author { login avatarUrl ... on User { name } }
  tally: comments { totalCount }`;

// Whether discussions are turned on, their categories (and the ones the signed-in person can
// start a topic in), and one page of topics, latest activity first, of one category or of all.
export const FORUM = /* GraphQL */ `
query Forum($owner: String!, $name: String!, $category: ID, $cursor: String) {
  repository(owner: $owner, name: $name) {
    id nameWithOwner hasDiscussionsEnabled
    discussionCategories(first: 25) { nodes { id name emojiHTML description } }
    open: discussionCategories(first: 25, filterByAssignable: true) { nodes { id } }
    discussions(first: 25, after: $cursor, categoryId: $category, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes { ${TOPIC} }
    }
  }
}`;

// One topic: itself, and its latest messages or the page before $before, each with its replies.
export const TOPIC_THREAD = /* GraphQL */ `
query TopicThread($id: ID!, $before: String) {
  node(id: $id) {
    ... on Discussion {
      ${TOPIC}
      comments(last: 30, before: $before) {
        totalCount
        pageInfo { hasPreviousPage startCursor }
        nodes {
          ${COMMENT} isAnswer
          replies(first: 50) { totalCount nodes { ${COMMENT} } }
        }
      }
    }
  }
}`;

export const CREATE_TOPIC = /* GraphQL */ `
mutation CreateTopic($repo: ID!, $category: ID!, $title: String!, $body: String!) {
  createDiscussion(input: { repositoryId: $repo, categoryId: $category, title: $title, body: $body }) {
    discussion { ${TOPIC} }
  }
}`;

// A message on a topic, or with $replyTo a reply under one of its messages.
export const ADD_TOPIC_MESSAGE = /* GraphQL */ `
mutation AddTopicMessage($topic: ID!, $body: String!, $replyTo: ID) {
  addDiscussionComment(input: { discussionId: $topic, body: $body, replyToId: $replyTo }) {
    comment { ${COMMENT} }
  }
}`;

// GraphQL documents used only by the scripts (validated by `npm run check:graphql`).

export const OWNER = /* GraphQL */ `
query Owner($login: String!) {
  repositoryOwner(login: $login) { __typename id login }
}`;

export const REPO = /* GraphQL */ `
query Repo($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    id nameWithOwner url
    labels(first: 100) { nodes { id name } }
  }
}`;

export const CREATE_REPO = /* GraphQL */ `
mutation CreateRepo($owner: ID!, $name: String!, $description: String) {
  createRepository(input: { ownerId: $owner, name: $name, description: $description, visibility: PRIVATE, hasIssuesEnabled: true }) {
    repository { id nameWithOwner url }
  }
}`;

export const CREATE_LABEL = /* GraphQL */ `
mutation CreateLabel($repo: ID!, $name: String!, $color: String!, $description: String) {
  createLabel(input: { repositoryId: $repo, name: $name, color: $color, description: $description }) {
    label { id name }
  }
}`;

export const USER = /* GraphQL */ `
query User($login: String!) { user(login: $login) { id login } }`;

export const CREATE_PROJECT = /* GraphQL */ `
mutation CreateProject($owner: ID!, $title: String!, $repo: ID) {
  createProjectV2(input: { ownerId: $owner, title: $title, repositoryId: $repo }) {
    projectV2 { id number url title }
  }
}`;

export const PROJECT_FIELDS = /* GraphQL */ `
query ProjectFields($id: ID!) {
  node(id: $id) {
    ... on ProjectV2 {
      id number url title
      fields(first: 50) {
        nodes {
          __typename
          ... on ProjectV2Field { id name dataType }
          ... on ProjectV2SingleSelectField { id name dataType options { id name } }
        }
      }
    }
  }
}`;

export const UPDATE_OPTIONS = /* GraphQL */ `
mutation UpdateOptions($field: ID!, $options: [ProjectV2SingleSelectFieldOptionInput!]!) {
  updateProjectV2Field(input: { fieldId: $field, singleSelectOptions: $options }) {
    projectV2Field { ... on ProjectV2SingleSelectField { id name options { id name } } }
  }
}`;

export const CREATE_FIELD = /* GraphQL */ `
mutation CreateField($project: ID!, $name: String!, $type: ProjectV2CustomFieldType!, $options: [ProjectV2SingleSelectFieldOptionInput!]) {
  createProjectV2Field(input: { projectId: $project, name: $name, dataType: $type, singleSelectOptions: $options }) {
    projectV2Field {
      __typename
      ... on ProjectV2Field { id name dataType }
      ... on ProjectV2SingleSelectField { id name dataType options { id name } }
    }
  }
}`;

export const CREATE_ISSUE = /* GraphQL */ `
mutation CreateIssue($repo: ID!, $title: String!, $body: String, $labels: [ID!], $assignees: [ID!]) {
  createIssue(input: { repositoryId: $repo, title: $title, body: $body, labelIds: $labels, assigneeIds: $assignees }) {
    issue { id number url }
  }
}`;

export const ADD_TO_PROJECT = /* GraphQL */ `
mutation AddToProject($project: ID!, $content: ID!) {
  addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
}`;

export const SET_FIELD = /* GraphQL */ `
mutation SetField($project: ID!, $item: ID!, $field: ID!, $value: ProjectV2FieldValue!) {
  updateProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field, value: $value }) {
    projectV2Item { id }
  }
}`;

export const CLOSE_ISSUE = /* GraphQL */ `
mutation CloseIssue($id: ID!) {
  closeIssue(input: { issueId: $id, stateReason: COMPLETED }) { issue { id } }
}`;

export const ADD_BLOCKED_BY = /* GraphQL */ `
mutation AddBlockedBy($issue: ID!, $blocker: ID!) {
  addBlockedBy(input: { issueId: $issue, blockingIssueId: $blocker }) { issue { id } }
}`;

export const ASSIGN = /* GraphQL */ `
mutation Assign($id: ID!, $people: [ID!]!) {
  addAssigneesToAssignable(input: { assignableId: $id, assigneeIds: $people }) { clientMutationId }
}`;

// scripts/claude-requests.mjs: the issue an answer is about to be posted on.
export const REQUEST_ISSUE = /* GraphQL */ `
query RequestIssue($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) { id number title url state labels(first: 30) { nodes { name } } }
  }
}`;

// scripts/meetings.mjs: the project's settings file and the branch it is saved on.
export const SETTINGS_FILE = /* GraphQL */ `
query SettingsFile($owner: String!, $name: String!, $settings: String!) {
  repository(owner: $owner, name: $name) {
    id nameWithOwner
    defaultBranchRef { name target { oid } }
    settings: object(expression: $settings) { ... on Blob { text } }
  }
}`;

// One commit that adds or replaces files on a branch, refused if the branch moved in the meantime.
export const SAVE_FILE = /* GraphQL */ `
mutation SaveFile($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid url } }
}`;

// scripts/discussions.mjs and scripts/live-check.mjs: are discussions turned on in a repository,
// and may this account turn them on.
export const FORUM_STATE = /* GraphQL */ `
query ForumState($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { id nameWithOwner hasDiscussionsEnabled viewerPermission }
}`;

export const ENABLE_DISCUSSIONS = /* GraphQL */ `
mutation EnableDiscussions($repo: ID!) {
  updateRepository(input: { repositoryId: $repo, hasDiscussionsEnabled: true }) {
    repository { id hasDiscussionsEnabled }
  }
}`;

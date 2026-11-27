export type Lang = 'fr' | 'en';

type Entry = string | ((n: number) => string);

const en: Record<string, Entry> = {
  tagline: 'See what has to happen, in what order, to deliver each project.',
  signIn: 'Sign in with GitHub',
  signInMissing:
    'Sign-in is not set up yet: add the GitHub app client ID and the exchange address to config.json (see the README).',
  useToken: 'Use a personal access token',
  tokenLabel: 'GitHub token',
  tokenHelp: 'Needs the scopes repo, project and read:org. It stays in this browser.',
  connect: 'Connect',
  openDemo: 'Open the Umbrella plan as a demo',
  demoBanner: 'Demo plan: changes here are not saved. Sign in with GitHub to work on the real project.',
  signOut: 'Sign out',
  leaveDemo: 'Leave demo',
  project: 'Project',
  noProjects: 'Your GitHub account has no project boards yet. Create one in GitHub Projects, or run the import script from the README.',
  loading: 'Loading…',
  refresh: 'Refresh',
  newTask: 'New task',
  plan: 'Plan',
  code: 'Code',
  allPhases: 'All phases',
  everyone: 'Everyone',
  progress: 'Progress',
  doneOf: 'done',
  canStart: 'Can start now',
  canStartEmpty: 'Nothing is free to start: every open task is waiting on another one.',
  topBlockers: 'Holding up the most',
  topBlockersEmpty: 'No task is holding up another.',
  longestChain: 'Longest chain to the end',
  showChain: 'Show on map',
  hideChain: 'Hide',
  steps: (n) => (n === 1 ? '1 step left' : `${n} steps left`),
  frees: (n) => (n === 1 ? 'holds up 1 task' : `holds up ${n} tasks`),
  waitsOn: (n) => (n === 1 ? 'waits on 1 task' : `waits on ${n} tasks`),
  st_done: 'Done',
  st_doing: 'In progress',
  st_ready: 'Can start',
  st_waiting: 'Waiting',
  st_flagged: 'Flagged as blocked',
  milestone: 'Milestone',
  legendBefore: 'Has to happen first',
  legendAfter: 'Held up by this',
  legendCritical: 'Longest chain',
  mapHint: 'Scroll to move along the plan. Drag from the right edge of a task to another to link them.',
  toDark: 'Switch to dark',
  toLight: 'Switch to light',
  emptyMapTitle: 'No tasks on this board yet',
  emptyMap: 'Add a task, or run the import script to load a plan.',
  filteredOut: 'No task matches these filters.',
  openOnGitHub: 'Open on GitHub',
  close: 'Close',
  status: 'Status',
  owners: 'Owners',
  nobody: 'Nobody yet',
  assign: 'Assign…',
  start: 'Start',
  due: 'Due',
  phase: 'Phase',
  deliverable: 'Deliverable',
  sumReady: 'Nothing stands in the way of this task.',
  sumDone: 'This task is done.',
  sumWaiting: (n) =>
    n === 1 ? '1 task has to finish before this one can start.' : `${n} tasks have to finish before this one can start.`,
  sumFrees: (n) =>
    n === 1 ? 'Finishing it clears the way for 1 task.' : `Finishing it clears the way for ${n} tasks.`,
  sumDirect: (n) => (n === 1 ? '1 of them is waiting on it directly.' : `${n} of them are waiting on it directly.`),
  sumFreesNone: 'Nothing else is waiting on it.',
  sumFlagged: 'It is marked as blocked, but no open task is linked as the cause. Link the blocker or say why in a comment.',
  onCritical: 'It sits on the longest chain to the end of the project.',
  waitingOn: 'Waiting on',
  holdingUp: 'Holding up',
  none: 'None',
  addBlocker: 'Add a task this one waits on…',
  removeLink: 'Remove link',
  waitsOnOne: 'waits on',
  outsideProject: 'outside this board',
  markDone: 'Mark as done',
  reopen: 'Reopen',
  development: 'Development',
  noPrs: 'No pull request is linked to this task.',
  createBranch: 'Create a branch for this task',
  branchMade: 'Branch created:',
  notes: 'Working notes',
  noNotes: 'No description.',
  conversation: 'Conversation',
  convEmpty: 'No messages yet. Write the first one below.',
  convEarlier: (n) => (n > 0 ? `Show earlier messages (${n})` : 'Show earlier messages'),
  convPlaceholder: 'Write a message… type @ to mention someone',
  convHint: 'GitHub notifies the people you mention. Ctrl+Enter sends.',
  convHintDemo: 'Demo: messages stay on this page and nobody is notified.',
  convSend: 'Send',
  convYou: 'you',
  convMentionList: 'People you can mention',
  convLoadFailed: 'The conversation could not be loaded:',
  convRetry: 'Try again',
  convSendFailed: 'The message was not sent:',
  convOpenMessage: 'Open this message on GitHub',
  reqTab: 'Claude',
  reqIntro:
    'Write what you would like Claude to look into or change about this task. Requests are collected a few times a week and the answer appears here. Everyone on the project can read them.',
  reqIntroDemo: 'Demo: requests stay on this page and are not sent to anyone.',
  reqEmpty: 'No request about this task yet.',
  reqPlaceholder: 'Write a request or a change request for Claude…',
  reqHint: 'Nothing is changed without the project lead’s approval. Ctrl+Enter sends.',
  reqSend: 'Send to Claude',
  reqWaiting: 'Waiting',
  reqHandled: 'Handled',
  reqAnswer: 'Answer',
  reqOpen: 'Open on GitHub',
  reqLoadFailed: 'The requests could not be loaded:',
  reqSendFailed: 'The request was not sent:',
  reqNotReady: 'Requests to Claude are not set up for this repository yet. It needs the label',
  title: 'Title',
  repository: 'Repository',
  description: 'Description',
  waitsOnField: 'Waits on',
  create: 'Create task',
  cancel: 'Cancel',
  openPulls: 'Open pull requests',
  noPulls: 'No open pull requests.',
  recentCommits: 'Latest commits',
  noCommits: 'No commits yet.',
  closesTask: 'closes',
  draft: 'Draft',
  codeDemo: 'Pull requests, checks and commits from your repositories appear here once you sign in with GitHub.',
  loopError: 'That link would make the two tasks wait on each other.',
  saved: 'Saved',
  failed: 'GitHub did not accept the change:',
  drafts: (n) => (n === 1 ? '1 draft on the board is not an issue yet, so it is not on the map.' : `${n} drafts on the board are not issues yet, so they are not on the map.`),
  checks_SUCCESS: 'Checks pass',
  checks_FAILURE: 'Checks fail',
  checks_ERROR: 'Checks errored',
  checks_PENDING: 'Checks running',
  checks_EXPECTED: 'Checks expected',
  list: 'List',
  map: 'Map',
  task: 'Task',
};

const fr: Record<string, Entry> = {
  tagline: 'Voyez ce qui doit se faire, et dans quel ordre, pour livrer chaque projet.',
  signIn: 'Se connecter avec GitHub',
  signInMissing:
    "La connexion n'est pas encore configurée : ajoutez l'identifiant client de l'app GitHub et l'adresse d'échange dans config.json (voir le README).",
  useToken: "Utiliser un jeton d'accès personnel",
  tokenLabel: 'Jeton GitHub',
  tokenHelp: 'Portées requises : repo, project et read:org. Il reste dans ce navigateur.',
  connect: 'Connecter',
  openDemo: 'Ouvrir le plan Umbrella en démonstration',
  demoBanner:
    'Plan de démonstration : rien n’est enregistré ici. Connectez-vous avec GitHub pour travailler sur le vrai projet.',
  signOut: 'Se déconnecter',
  leaveDemo: 'Quitter la démo',
  project: 'Projet',
  noProjects:
    "Votre compte GitHub n'a pas encore de tableau de projet. Créez-en un dans GitHub Projects, ou lancez le script d'import décrit dans le README.",
  loading: 'Chargement…',
  refresh: 'Actualiser',
  newTask: 'Nouvelle tâche',
  plan: 'Plan',
  code: 'Code',
  allPhases: 'Toutes les phases',
  everyone: 'Tout le monde',
  progress: 'Avancement',
  doneOf: 'terminées',
  canStart: 'Peut commencer maintenant',
  canStartEmpty: "Rien n'est libre : chaque tâche ouverte en attend une autre.",
  topBlockers: 'Retiennent le plus de tâches',
  topBlockersEmpty: "Aucune tâche n'en retient une autre.",
  longestChain: "Plus longue chaîne jusqu'à la fin",
  showChain: 'Voir sur la carte',
  hideChain: 'Masquer',
  steps: (n) => (n === 1 ? '1 étape restante' : `${n} étapes restantes`),
  frees: (n) => (n === 1 ? 'retient 1 tâche' : `retient ${n} tâches`),
  waitsOn: (n) => (n === 1 ? 'attend 1 tâche' : `attend ${n} tâches`),
  st_done: 'Terminé',
  st_doing: 'En cours',
  st_ready: 'Peut commencer',
  st_waiting: 'En attente',
  st_flagged: 'Signalé bloqué',
  milestone: 'Jalon',
  legendBefore: 'À faire avant',
  legendAfter: 'Retenu par cette tâche',
  legendCritical: 'Plus longue chaîne',
  mapHint: "Faites défiler pour avancer dans le plan. Glissez du bord droit d'une tâche vers une autre pour les lier.",
  toDark: 'Passer au thème sombre',
  toLight: 'Passer au thème clair',
  emptyMapTitle: 'Aucune tâche sur ce tableau',
  emptyMap: "Ajoutez une tâche, ou lancez le script d'import pour charger un plan.",
  filteredOut: 'Aucune tâche ne correspond à ces filtres.',
  openOnGitHub: 'Ouvrir sur GitHub',
  close: 'Fermer',
  status: 'Statut',
  owners: 'Responsables',
  nobody: 'Personne pour le moment',
  assign: 'Assigner…',
  start: 'Début',
  due: 'Échéance',
  phase: 'Phase',
  deliverable: 'Livrable',
  sumReady: "Rien n'empêche de commencer cette tâche.",
  sumDone: 'Cette tâche est terminée.',
  sumWaiting: (n) =>
    n === 1 ? '1 tâche doit finir avant que celle-ci puisse commencer.' : `${n} tâches doivent finir avant que celle-ci puisse commencer.`,
  sumFrees: (n) => (n === 1 ? 'La terminer libère la voie pour 1 tâche.' : `La terminer libère la voie pour ${n} tâches.`),
  sumDirect: (n) => (n === 1 ? "1 d'entre elles l'attend directement." : `${n} d'entre elles l'attendent directement.`),
  sumFreesNone: "Aucune autre tâche ne l'attend.",
  sumFlagged:
    "Elle est marquée bloquée, mais aucune tâche ouverte n'est liée comme cause. Liez la tâche bloquante ou expliquez en commentaire.",
  onCritical: "Elle est sur la plus longue chaîne jusqu'à la fin du projet.",
  waitingOn: 'En attente de',
  holdingUp: 'Retient',
  none: 'Aucune',
  addBlocker: 'Ajouter une tâche à attendre…',
  removeLink: 'Retirer le lien',
  waitsOnOne: 'attend',
  outsideProject: 'hors de ce tableau',
  markDone: 'Marquer comme terminé',
  reopen: 'Rouvrir',
  development: 'Développement',
  noPrs: "Aucune pull request n'est liée à cette tâche.",
  createBranch: 'Créer une branche pour cette tâche',
  branchMade: 'Branche créée :',
  notes: 'Notes de travail',
  noNotes: 'Aucune description.',
  conversation: 'Conversation',
  convEmpty: 'Aucun message pour le moment. Écrivez le premier ci-dessous.',
  convEarlier: (n) => (n > 0 ? `Afficher les messages précédents (${n})` : 'Afficher les messages précédents'),
  convPlaceholder: 'Écrire un message… tapez @ pour mentionner quelqu’un',
  convHint: 'GitHub avertit les personnes mentionnées. Ctrl+Entrée pour envoyer.',
  convHintDemo: 'Démo : les messages restent sur cette page et personne n’est averti.',
  convSend: 'Envoyer',
  convYou: 'vous',
  convMentionList: 'Personnes à mentionner',
  convLoadFailed: "La conversation n'a pas pu être chargée :",
  convRetry: 'Réessayer',
  convSendFailed: "Le message n'a pas été envoyé :",
  convOpenMessage: 'Ouvrir ce message sur GitHub',
  reqTab: 'Claude',
  reqIntro:
    'Écrivez ce que vous aimeriez que Claude examine ou modifie pour cette tâche. Les demandes sont relevées quelques fois par semaine et la réponse apparaît ici. Toute l’équipe du projet peut les lire.',
  reqIntroDemo: 'Démo : les demandes restent sur cette page et ne sont envoyées à personne.',
  reqEmpty: 'Aucune demande sur cette tâche pour le moment.',
  reqPlaceholder: 'Écrire une demande ou une demande de changement pour Claude…',
  reqHint: 'Rien n’est modifié sans l’accord du responsable du projet. Ctrl+Entrée pour envoyer.',
  reqSend: 'Envoyer à Claude',
  reqWaiting: 'En attente',
  reqHandled: 'Traitée',
  reqAnswer: 'Réponse',
  reqOpen: 'Ouvrir sur GitHub',
  reqLoadFailed: "Les demandes n'ont pas pu être chargées :",
  reqSendFailed: "La demande n'a pas été envoyée :",
  reqNotReady: "Les demandes à Claude ne sont pas encore configurées pour ce dépôt. Il manque l'étiquette",
  title: 'Titre',
  repository: 'Dépôt',
  description: 'Description',
  waitsOnField: 'Attend',
  create: 'Créer la tâche',
  cancel: 'Annuler',
  openPulls: 'Pull requests ouvertes',
  noPulls: 'Aucune pull request ouverte.',
  recentCommits: 'Derniers commits',
  noCommits: 'Aucun commit pour le moment.',
  closesTask: 'ferme',
  draft: 'Brouillon',
  codeDemo:
    'Les pull requests, vérifications et commits de vos dépôts apparaissent ici une fois connecté avec GitHub.',
  loopError: "Ce lien ferait attendre les deux tâches l'une sur l'autre.",
  saved: 'Enregistré',
  failed: "GitHub n'a pas accepté le changement :",
  drafts: (n) =>
    n === 1
      ? "1 brouillon du tableau n'est pas encore une issue : il n'apparaît pas sur la carte."
      : `${n} brouillons du tableau ne sont pas encore des issues : ils n'apparaissent pas sur la carte.`,
  checks_SUCCESS: 'Vérifications réussies',
  checks_FAILURE: 'Vérifications en échec',
  checks_ERROR: 'Vérifications en erreur',
  checks_PENDING: 'Vérifications en cours',
  checks_EXPECTED: 'Vérifications attendues',
  list: 'Liste',
  map: 'Carte',
  task: 'Tâche',
};

const dict = { en, fr };

export function initialLang(): Lang {
  try {
    const saved = localStorage.getItem('pxh.lang');
    if (saved === 'fr' || saved === 'en') return saved;
  } catch {
    /* ignore */
  }
  return navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export function rememberLang(lang: Lang) {
  try {
    localStorage.setItem('pxh.lang', lang);
  } catch {
    /* ignore */
  }
}

export type T = (key: string, n?: number) => string;

export function translator(lang: Lang): T {
  return (key, n) => {
    const e = dict[lang][key] ?? dict.en[key];
    if (e === undefined) return key;
    return typeof e === 'function' ? e(n ?? 0) : e;
  };
}

export function formatDate(iso: string | null, lang: Lang): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(lang === 'fr' ? 'fr-CA' : 'en-CA', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** When a message was written: the time alone for today, otherwise the day and the time. */
export function formatWhen(iso: string, lang: Lang, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const locale = lang === 'fr' ? 'fr-CA' : 'en-CA';
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  if (d.toDateString() === now.toDateString()) return time;
  const day = d.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
  return `${day}, ${time}`;
}

// Sample data for ?demo — lets you try the board without a token.
import { isBug } from './dom.js';

const PEOPLE = ['Anna Nowak', 'Ben Carter', 'Chen Li', 'Dana Ruiz', ''];
const TITLES = [
  'Update API client to v7.1',
  'Fix flaky login integration test',
  'Write migration script for settings table',
  'Review security findings in auth module',
  'Add retry policy to blob uploads',
  'Document release checklist',
  'Investigate memory spike in worker',
  'Remove deprecated feature flag',
  'Localize error messages',
  'Upgrade build agents to new image',
  'Add telemetry for export job',
  'Refactor permission checks',
  'Prepare demo environment',
  'Load test search endpoint',
];

const daysAgo = (d) => new Date(Date.now() - d * 86_400_000).toISOString();

// Parent PBIs: each task belongs to one, except the last demo item.
const PBIS = [
  { id: 1100, title: 'Customers can sign in with their company account' },
  { id: 1101, title: 'Settings survive the move to the new database' },
  { id: 1102, title: 'Release 42 is ready to ship' },
  { id: 1103, title: 'Exports finish reliably for large tenants' },
].map((p) => ({ ...p, type: 'Product Backlog Item', url: '#' }));
// A Bug parent: its tasks count as bugs.
PBIS.push({ id: 1104, title: 'Board shows an error after two quick refreshes', type: 'Bug', url: '#' });
const PARENT_OF = [1, 0, 1, 0, 3, 4, 3, 2, 0, 2, 3, 0, 4, null];

// Predecessor links by demo item index; 'ext' is a task outside the board.
const EXTERNAL = { id: 1150, title: 'Agree the API contract with the partner team', type: 'Task', state: 'In Progress', url: '#' };
const PREDECESSORS_OF = { 0: [1], 3: [4, 2], 7: ['ext', 5], 8: [6], 10: [9] };
// Linked pull requests by demo item index: [number, status, isDraft, days old].
// 2, 8 and 12 (a bug) are In Review; 0 and 5 have only a draft, 9 is unassigned
// and 1 is Blocked, so those stay where they are.
const PULL_REQUESTS_OF = {
  0: [[8, 'active', true, 1]],
  1: [[1, 'completed', false, 6]],
  2: [[2, 'active', false, 1.5]],
  5: [[3, 'active', true, 0.5]],
  8: [[4, 'active', false, 4.2]],
  9: [[5, 'active', false, 2]],
  12: [[6, 'completed', false, 9], [7, 'active', false, 0.8]],
};

// Predecessors of the parent PBIs that are [Enabler] tasks, by PBI index.
const ENABLERS_OF = {
  2: [{ id: 1160, title: '[Enabler] Provision the release pipeline secrets', type: 'Task', state: 'In Progress', url: '#' },
    { id: 1158, title: '[Enabler] Reserve the release 42 build agents', type: 'Task', state: 'Done', url: '#' }],
  0: [{ id: 1161, title: '[Enabler] Register the app with the identity provider', type: 'Task', state: 'Done', url: '#' }],
  1: [{ id: 1162, title: '[Enabler] Create the staging database snapshot', type: 'Task', state: 'To Do', url: '#' },
    { id: 1157, title: '[Enabler] Agree the database migration window with operations', type: 'Task', state: 'Done', url: '#' }],
};

// Active enablers in the project, for the Enablers tab.
const ENABLERS = [
  { id: 1160, title: '[Enabler] Provision the release pipeline secrets', state: 'In Progress', assignee: 'Dana Ruiz', reporter: 'Anna Nowak', days: 6, inState: 10,
    comments: [
      [0.3, 'Dana Ruiz', '<p>Certificate requested from IT security, <b>waiting for their approval</b>. Key Vault is ready.</p>'],
      [2, 'Ben Carter', '<p>Do we need the store API key for the beta channel too?</p>'],
      [2.1, 'Dana Ruiz', '<p>Yes, both channels. I added it to the list.</p>'],
      [6, 'Dana Ruiz', '<p>Started. Filling in the certificate request form.</p>'],
    ],
    description: '<p>The release pipeline needs the signing certificate and the store API key in the <b>release</b> variable group.</p><ul><li>Request the certificate from IT security</li><li>Add both secrets to Key Vault</li><li>Link the vault to the pipeline</li></ul>',
    blocks: [{ id: 1102, title: 'Release 42 is ready to ship', type: 'Product Backlog Item', state: 'In Progress', url: '#' }] },
  { id: 1162, title: '[Enabler] Create the staging database snapshot', state: 'To Do', assignee: '', reporter: 'Ben Carter', days: 3,
    description: '<p>Take an anonymised snapshot of production so the migration can be rehearsed on staging.</p>',
    blocks: [{ id: 1101, title: 'Settings survive the move to the new database', type: 'Product Backlog Item', state: 'In Progress', url: '#' }] },
  { id: 1163, title: '[Enabler] Open firewall ports for the partner API', state: 'In Progress', assignee: 'Chen Li', reporter: 'Chen Li', days: 11, inState: 2,
    comments: [[3, 'Chen Li', '<p>Change request CR-2231 filed with the network team.</p>']],
    description: '',
    blocks: [{ id: 1190, title: 'Partner portal shows live order status', type: 'Product Backlog Item', state: 'New', url: '#' }] },
];

// Finished enablers, for the Closed list. 1153 and 1149 aren't linked to any
// task on the board, so the list leaves them out.
const CLOSED_ENABLERS = [
  [1161, '[Enabler] Register the app with the identity provider', 'Anna Nowak', 2],
  [1158, '[Enabler] Reserve the release 42 build agents', 'Ben Carter', 5],
  [1157, '[Enabler] Agree the database migration window with operations', 'Dana Ruiz', 9],
  [1153, '[Enabler] Create the feature flag for the new settings page', '', 16],
  [1149, '[Enabler] Upgrade the shared logging library to v3', 'Chen Li', 23],
];

export function demoClosedEnablers(ids) {
  return CLOSED_ENABLERS.filter(([id]) => ids.includes(id)).map(([id, title, assignee, days]) => ({ id, title, type: 'Task', state: 'Done', assignee, closed: daysAgo(days), url: '#' }));
}

export function demoEnablers() {
  return ENABLERS.map((e) => ({
    id: e.id, rev: 1, title: e.title, state: e.state, type: 'Task', assignee: e.assignee, tags: [],
    created: daysAgo(e.days + 4), changed: daysAgo(e.days / 3), iteration: 'Demo\\Sprint 12', url: '#',
    description: e.description, blocks: e.blocks.map((b) => ({ ...b })), createdBy: e.reporter,
    stateChanged: daysAgo(e.inState ?? e.days),
    ...demoComments(e),
  }));
}

function demoComments(e) {
  if (!e.assignee) return {};
  const comments = (e.comments || []).map(([d, author, html], i) => ({ kind: 'comment', key: `c${e.id}-${i}`, date: daysAgo(d), author, html, edited: false }))
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  const own = comments.find((c) => c.author === e.assignee);
  return { comments, assigneeComment: own ? { date: own.date, html: own.html } : null };
}

// Each load after the first in a tab changes a few items, so Refresh shows
// change highlights in the demo too.
const STATE_ORDER = ['To Do', 'In Progress', 'Done'];
let loads = 0;

function simulateChanges(items, round) {
  if (!round) return items;
  const now = new Date().toISOString();
  const bump = (item, patch) => Object.assign(item, { rev: item.rev + round, changed: now }, patch);
  const mover = items[(round * 3) % items.length];
  const next = STATE_ORDER[Math.min(STATE_ORDER.indexOf(mover.state) + 1, STATE_ORDER.length - 1)];
  bump(mover, { state: next, stateChanged: now });
  const talker = items[(round * 5 + 1) % items.length];
  bump(talker, { commentCount: talker.commentCount + round });
  if (round >= 2) {
    items.push({ ...items[0], id: 1300 + round, rev: 1, title: `Follow-up from review round ${round}`, state: 'To Do', created: now, stateChanged: now, changed: now, commentCount: 0, tags: ['release-42'] });
  }
  return items;
}

export function demoItems() {
  const round = loads++;
  return simulateChanges(baseItems(), round);
}

function baseItems() {
  const extra = [[], ['Blocked'], [], ['On-Hold'], ['Urgent'], ['backend'], ['Blocked', 'Urgent'], ['frontend']];
  const states = ['To Do', 'In Progress', 'In Progress', 'To Do', 'Done', 'In Progress', 'Done'];
  const list = TITLES.map((title, i) => {
    const id = 1200 + i * 7;
    const state = states[i % states.length];
    const stateChanged = daysAgo(((i * 3) % 9) + 1 + (i % 2) * 0.4);
    return {
      id,
      rev: 1,
      title,
      state,
      type: 'Task',
      assignee: PEOPLE[i % PEOPLE.length],
      tags: ['release-42', ...extra[i % extra.length]],
      changed: new Date(Date.now() - (i * 5 + 1) * 3600_000).toISOString(),
      created: daysAgo(26 - i * 1.5),
      stateChanged,
      closed: state === 'Done' ? stateChanged : null,
      commentCount: i % 4,
      parentId: PARENT_OF[i] == null ? null : PBIS[PARENT_OF[i]].id,
      parent: PARENT_OF[i] == null ? null : PBIS[PARENT_OF[i]],
      iteration: 'Demo\\Sprint 12',
      priority: (i % 3) + 1,
      url: '#',
    };
  });
  // Anna works on two tasks at once: Workload marks her as multitasking.
  list[10].state = 'In Progress';
  for (const [i, from] of Object.entries(PREDECESSORS_OF)) {
    list[i].predecessors = from.map((j) => (j === 'ext' ? { ...EXTERNAL }
      : { id: list[j].id, title: list[j].title, type: list[j].type, state: list[j].state, url: '#' }));
  }
  list.forEach((item, i) => {
    item.predecessors ||= [];
    item.enablers = (ENABLERS_OF[PARENT_OF[i]] || []).map((p) => ({ ...p }));
    item.pullRequests = (PULL_REQUESTS_OF[i] || []).map(([n, status, isDraft, days]) => ({
      id: 480 + n, title: `${isBug(item) ? 'Fix' : 'Implement'}: ${item.title}`, status, isDraft, created: daysAgo(days), repo: 'web-app', url: '#',
      ...demoReview(480 + n, item),
    }));
  });
  return list;
}

// Pull request details for the Reviews tab, by pull request id: reviewers,
// merge state, and the checks demoReviewChecks() reports.
const REVIEWS = {
  482: { reviewers: [['Ben Carter', 10], ['Dana Ruiz', 0, true]], checks: [['PR build', 'failed'], ['Code coverage', 'succeeded', 'status']], comments: 3 },
  484: { reviewers: [['Anna Nowak', 10], ['Ben Carter', 5]], checks: [['PR build', 'failed'], ['SonarQube quality gate', 'succeeded', 'status']], comments: 0 },
  485: { reviewers: [['Anna Nowak', 0], ['Release managers', 0, true, true]], checks: [['PR build', 'running']], comments: 1 },
  483: { reviewers: [], checks: [['PR build', 'running']], comments: 0 },
  488: { reviewers: [], checks: [['PR build', 'failed']], comments: 1 },
  487: { reviewers: [['Ben Carter', -5]], checks: [['PR build', 'succeeded'], ['Comment requirements', 'failed', 'policy']], comments: 2, conflicts: true },
};

function demoReview(id, item) {
  const r = REVIEWS[id];
  return {
    projectId: 'demo', repoId: 'web-app', author: item.assignee,
    source: `${isBug(item) ? 'bugfix' : 'features'}/${item.id}_${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
    target: 'main',
    mergeStatus: r?.conflicts ? 'conflicts' : 'succeeded',
    reviewers: (r?.reviewers || []).map(([name, vote, required, team]) => ({ name, vote, required: Boolean(required), team: Boolean(team) })),
  };
}

export async function demoReviewChecks(pr) {
  await new Promise((resolve) => setTimeout(resolve, 150));
  const r = REVIEWS[pr.id];
  return {
    pr,
    checks: (r?.checks || []).map(([name, state, kind = 'build']) => ({ name, state, kind, blocking: true, url: '' })),
    comments: r?.comments ?? 0,
  };
}

// When each tag was added (stands in for the item history).
export async function demoTagDates(item) {
  await new Promise((r) => setTimeout(r, 40));
  const i = (item.id - 1200) / 7;
  return Object.fromEntries(item.tags.map((t, n) => [t.toLowerCase(), daysAgo((i % 4) + 0.5 + n * 0.1)]));
}

const COMMENTS = [
  'Picked this up, will start after the stand-up.',
  'Waiting for the API team to confirm the new contract. <b>Blocked</b> until then.',
  'PR is open: <a href="#">!482</a>. Could someone review?<br>Tests are green locally.',
  '<p>Found the root cause:</p><ul><li>retry loop never backs off</li><li>timeout too short</li></ul>',
  '@Chen Li can you check the staging logs?',
  'Moved to next sprint after discussion with the PO.',
];

// Rich text fields for the detail drawer.
export async function demoDetails(item) {
  await new Promise((r) => setTimeout(r, 60));
  const i = (item.id - 1200) / 7;
  return {
    item,
    createdBy: PEOPLE[(i + 1) % 4],
    description: `<p>${item.title}.</p><p>Context: this came up in the sprint review. Keep the change small and behind the existing settings.</p><ul><li>Update the code path</li><li>Add a test</li></ul><script>alert(1)</script>`,
    reproSteps: isBug(item) ? '<ol><li>Open the dashboard</li><li>Refresh twice quickly</li><li>See the error</li></ol>' : '',
    acceptance: i % 2 ? '' : '<p>Works on Azure DevOps Services and Server 2022.</p>',
  };
}

// Comments posted from the board in demo mode, kept for this page load.
const posted = new Map(); // item id -> events

export function addDemoComment(item, html) {
  const list = posted.get(item.id) || [];
  list.push({ kind: 'comment', key: `p${item.id}-${list.length}`, date: new Date().toISOString(), author: 'You (demo)', html, edited: false });
  posted.set(item.id, list);
}

// Deterministic sample activity spread over the last days.
export async function demoActivity(item, since) {
  await new Promise((r) => setTimeout(r, 40));
  const span = Date.now() - since.getTime();
  const at = (fraction) => new Date(since.getTime() + span * fraction).toISOString();
  const seed = item.id % 11;
  const events = [];
  for (let i = 0; i < (seed % 4); i++) {
    events.push({
      kind: 'comment',
      key: `c${item.id}-${i}`,
      date: at(((seed + i * 3) % 10) / 10 + 0.05),
      author: PEOPLE[(item.id + i) % 4],
      html: COMMENTS[(item.id + i) % COMMENTS.length],
      edited: i === 1,
    });
  }
  if (seed % 2 === 0) {
    events.push({ kind: 'state', key: `s${item.id}`, date: at(((seed * 7) % 10) / 10), author: PEOPLE[item.id % 4], from: item.state === 'To Do' ? null : 'To Do', to: item.state });
  }
  const statusTag = item.tags.find((t) => ['Blocked', 'In-Review'].includes(t));
  if (statusTag) {
    events.push({ kind: 'tags', key: `t${item.id}`, date: at(0.6 + seed / 40), author: PEOPLE[(item.id + 1) % 4], added: [statusTag], removed: [] });
  }
  // Dana (the demo's "me") is asked something on one of her items.
  if (item.id === 1221) {
    events.push({ kind: 'comment', key: `m${item.id}`, date: new Date(Date.now() - 3 * 3600_000).toISOString(), author: 'Ben Carter',
      html: '<a href="#" data-vss-mention="version:2.0,demo">@Dana Ruiz</a> can you confirm the migration window with operations?', edited: false });
  }
  events.push(...(posted.get(item.id) || []));
  return events.sort((a, b) => new Date(b.date) - new Date(a.date));
}

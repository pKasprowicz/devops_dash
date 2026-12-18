// Thin Azure DevOps REST client: WIQL query for IDs, batched field fetch, and
// work item updates (state and tags) guarded by the item revision.

const BATCH_SIZE = 200; // workitemsbatch maximum

const FIELDS = [
  'System.Id',
  'System.Title',
  'System.State',
  'System.WorkItemType',
  'System.AssignedTo',
  'System.Tags',
  'System.ChangedDate',
  'System.IterationPath',
  'System.CreatedDate',
  'Microsoft.VSTS.Common.Priority',
];

// Used for card age and the progress chart. They exist in the Agile, Scrum and
// CMMI processes; a custom process may lack them, then the fetch retries without.
const DATE_FIELDS = [
  'Microsoft.VSTS.Common.StateChangeDate',
  'Microsoft.VSTS.Common.ClosedDate',
  'System.CommentCount', // for "new comments" highlights; missing on old servers
];

// The parent (a PBI for tasks). Azure DevOps Server 2019 and older lack it.
const PARENT_FIELDS = ['System.Parent'];

// Field sets to try in order: a process or server that lacks a field rejects
// the whole request (TF51535), so drop the optional groups one at a time.
const FIELD_TIERS = [[...FIELDS, ...DATE_FIELDS, ...PARENT_FIELDS], [...FIELDS, ...DATE_FIELDS], FIELDS];

async function withFieldFallback(request) {
  for (const [i, fields] of FIELD_TIERS.entries()) {
    try {
      return await request(fields);
    } catch (err) {
      if (i === FIELD_TIERS.length - 1 || !/TF51535|field/i.test(err.message)) throw err;
    }
  }
  return null; // not reached
}

const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;

// `write` marks calls that change data, for clearer permission errors.
async function call(url, pat, body, { method = body ? 'POST' : 'GET', contentType = 'application/json', write = method === 'PATCH' } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: 'Basic ' + btoa(':' + pat),
        'Content-Type': contentType,
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Bad org names and rejected tokens often surface as CORS/network failures.
    throw new Error('Could not reach Azure DevOps. Check the organization name or instance URL, your network, and that the token is valid. A custom server must also allow cross-origin (CORS) requests from this page.');
  }

  // A 203 with an HTML sign-in page is how Azure DevOps answers an invalid PAT.
  if (res.status === 401 || res.status === 203) {
    throw new Error('Azure DevOps rejected the token. Check that the PAT is valid, not expired, and has the "Work Items: Read" scope.');
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json()).message || ''; } catch { /* non-JSON body */ }
    if (res.status === 404) throw new Error(`Not found (404). Check the organization or instance URL and the project name. ${detail}`.trim());
    // TF26071: the revision test failed because someone else changed the item.
    if (method === 'PATCH' && (res.status === 409 || res.status === 412 || /TF26071/.test(detail))) {
      throw new Error('This item was changed by someone else since the board loaded. Refresh and try again.');
    }
    if (write && res.status === 403) {
      throw new Error('Not allowed to update this item. Editing needs a PAT with the "Work Items: Read & Write" scope and edit permission on the item.');
    }
    throw new Error(`Azure DevOps returned ${res.status}. ${detail}`.trim());
  }
  return res.json();
}

function normalize(wi, baseUrl, project) {
  const f = wi.fields;
  const assignee = f['System.AssignedTo'];
  return {
    id: wi.id,
    rev: wi.rev,
    title: f['System.Title'] || '',
    state: f['System.State'] || '',
    type: f['System.WorkItemType'] || '',
    assignee: assignee ? assignee.displayName : '',
    tags: f['System.Tags'] ? f['System.Tags'].split(';').map((t) => t.trim()).filter(Boolean) : [],
    changed: f['System.ChangedDate'] || null,
    created: f['System.CreatedDate'] || null,
    stateChanged: f['Microsoft.VSTS.Common.StateChangeDate'] || null,
    closed: f['Microsoft.VSTS.Common.ClosedDate'] || null,
    commentCount: f['System.CommentCount'] ?? null,
    parentId: f['System.Parent'] ?? null,
    parent: null, // { id, title, type, url }, filled in by attachParents()
    predecessors: null, // [{ id, title, type, state, url }], filled in by attachPredecessors(); null = unknown
    enablers: null, // the parent's predecessors that are [Enabler] tasks, same shape
    pullRequests: null, // [{ id, title, status, isDraft, created, repo, url }] for review candidates; null = not read
    iteration: f['System.IterationPath'] || '',
    priority: f['Microsoft.VSTS.Common.Priority'] ?? null,
    url: `${baseUrl}/${encodeURIComponent(project)}/_workitems/edit/${wi.id}`,
  };
}

// baseUrl is the organization (cloud) or collection (Azure DevOps Server) URL,
// e.g. https://dev.azure.com/contoso or https://tfs.example.com/tfs/DefaultCollection.
// reviewStates: states in which an assigned item is checked for pull requests
// (the states of the layout's pullRequest columns). finalStates: items in
// these are done; every other item is also checked, so the Reviews tab can
// list draft pull requests of any open item. The result array carries
// `warnings`: messages about lookups that failed without failing the load.
export async function fetchTaggedItems({ baseUrl, apiVersion, project, tag, workItemTypes, excludeStates, reviewStates = [], finalStates = [], pat }) {
  const base = baseUrl.replace(/\/+$/, '');
  const api = `api-version=${encodeURIComponent(apiVersion)}`;

  const clauses = ['[System.TeamProject] = @project', `[System.Tags] CONTAINS ${quote(tag)}`];
  if (workItemTypes.length) {
    clauses.push(`[System.WorkItemType] IN (${workItemTypes.map(quote).join(', ')})`);
  }
  for (const state of excludeStates) clauses.push(`[System.State] <> ${quote(state)}`);
  const query = `SELECT [System.Id] FROM WorkItems WHERE ${clauses.join(' AND ')} ORDER BY [System.ChangedDate] DESC`;

  const wiql = await call(`${base}/${encodeURIComponent(project)}/_apis/wit/wiql?${api}`, pat, { query });
  const ids = wiql.workItems.map((w) => w.id);

  const fetchFields = (fields) => {
    const batches = [];
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      batches.push(call(`${base}/_apis/wit/workitemsbatch?${api}`, pat, {
        ids: ids.slice(i, i + BATCH_SIZE),
        fields,
        errorPolicy: 'omit',
      }));
    }
    return Promise.all(batches);
  };
  const results = await withFieldFallback(fetchFields);
  const byId = new Map();
  for (const batch of results) {
    for (const wi of batch.value) if (wi) byId.set(wi.id, wi);
  }

  // Keep WIQL ordering, and require an exact tag match (CONTAINS is broader).
  const wanted = tag.toLowerCase();
  const items = ids
    .filter((id) => byId.has(id))
    .map((id) => normalize(byId.get(id), base, project))
    .filter((item) => item.tags.some((t) => t.toLowerCase() === wanted));
  const [, , prWarning] = await Promise.all([
    attachParents({ base, api, project, pat, items }),
    attachPredecessors({ base, api, project, pat, items }),
    attachPullRequests({ base, api, project, pat, items, reviewStates, finalStates }),
  ]);
  items.warnings = [prWarning].filter(Boolean);
  return items;
}

const PR_LINK = /^vstfs:\/\/\/Git\/PullRequestId\/(.+)$/i;

const prUrl = (base, projectId, repoId, prId, api, path = '') =>
  `${base}/${encodeURIComponent(projectId)}/_apis/git/repositories/${encodeURIComponent(repoId)}/pullrequests/${encodeURIComponent(prId)}${path}?${api}`;
const branch = (ref) => (ref || '').replace(/^refs\/heads\//, '');

// The fields of a pull request the board and the Reviews tab use.
// reviewers: [{ name, vote, required, team }]; vote is 10 approved,
// 5 approved with suggestions, 0 none, -5 waiting for author, -10 rejected.
function toPullRequest(pr, base, projectId, repoId) {
  return {
    id: pr.pullRequestId,
    projectId,
    repoId,
    title: pr.title || '',
    status: pr.status || '',
    isDraft: Boolean(pr.isDraft),
    created: pr.creationDate || null,
    repo: pr.repository?.name || '',
    author: pr.createdBy?.displayName || '',
    source: branch(pr.sourceRefName),
    target: branch(pr.targetRefName),
    mergeStatus: pr.mergeStatus || '', // conflicts, succeeded, queued, failure, rejectedByPolicy, notSet
    reviewers: (pr.reviewers || []).map((r) => ({
      name: r.displayName || r.uniqueName || '', vote: r.vote || 0, required: Boolean(r.isRequired), team: Boolean(r.isContainer),
    })),
    url: pr.repository?.webUrl ? `${pr.repository.webUrl}/pullrequest/${pr.pullRequestId}` : `${base}/${encodeURIComponent(projectId)}/_git/${encodeURIComponent(repoId)}/pullrequest/${pr.pullRequestId}`,
  };
}

const BUILD_POLICY = '0609b952-1397-4640-95ec-e00a01b2c241';
const POLICY_STATE = { approved: 'succeeded', rejected: 'failed', broken: 'error', running: 'running', queued: 'queued' };
const STATUS_STATE = { succeeded: 'succeeded', failed: 'failed', error: 'error', pending: 'running' };

// Everything the Reviews tab shows for one pull request, read fresh: the pull
// request (reviewers, merge state), its CI checks and its open comment threads.
// checks: [{ name, state, kind, blocking, url }] where state is succeeded,
// failed, error, running, queued or expired, kind is build, status (posted by
// an outside system) or policy. checks or comments is null when it couldn't be
// read (older servers lack policy evaluations), which the tab shows as unknown.
export async function fetchReviewChecks({ baseUrl, apiVersion, pat, pr }) {
  const base = baseUrl.replace(/\/+$/, '');
  const api = `api-version=${encodeURIComponent(apiVersion)}`;
  const preview = `api-version=${encodeURIComponent(`${apiVersion.replace(/-preview.*$/, '')}-preview.1`)}`;
  const { projectId, repoId, id } = pr;
  const artifact = `vstfs:///CodeReview/CodeReviewId/${projectId}/${id}`;
  const [fresh, policies, statuses, threads] = await Promise.allSettled([
    call(prUrl(base, projectId, repoId, id, api), pat),
    call(`${base}/${encodeURIComponent(projectId)}/_apis/policy/evaluations?artifactId=${encodeURIComponent(artifact)}&${preview}`, pat),
    call(prUrl(base, projectId, repoId, id, api, '/statuses'), pat),
    call(prUrl(base, projectId, repoId, id, api, '/threads'), pat),
  ]);
  if (fresh.status === 'rejected') throw fresh.reason;

  let checks = null;
  if (policies.status === 'fulfilled' || statuses.status === 'fulfilled') {
    checks = [];
    for (const ev of policies.value?.value || []) {
      const config = ev.configuration || {};
      if (config.isEnabled === false || ev.status === 'notApplicable') continue;
      const isBuild = config.type?.id === BUILD_POLICY;
      const buildId = ev.context?.buildId;
      checks.push({
        name: config.settings?.displayName || (isBuild && ev.context?.buildDefinitionName) || config.type?.displayName || 'Policy',
        state: ev.context?.isExpired ? 'expired' : POLICY_STATE[ev.status] || 'queued',
        kind: isBuild ? 'build' : 'policy',
        blocking: config.isBlocking !== false,
        url: buildId ? `${base}/${encodeURIComponent(projectId)}/_build/results?buildId=${encodeURIComponent(buildId)}` : '',
      });
    }
    // Outside systems post a status per push; keep the latest per context.
    const latest = new Map();
    for (const st of statuses.value?.value || []) {
      if (!STATUS_STATE[st.state]) continue; // notSet, notApplicable
      const key = `${st.context?.genre || ''}/${st.context?.name || ''}`;
      const prev = latest.get(key);
      if (!prev || (st.id || 0) > (prev.id || 0)) latest.set(key, st);
    }
    for (const st of latest.values()) {
      checks.push({
        name: st.description || st.context?.name || 'Status',
        state: STATUS_STATE[st.state],
        kind: 'status',
        blocking: true,
        url: /^https?:/i.test(st.targetUrl || '') ? st.targetUrl : '',
      });
    }
  }
  const comments = threads.status === 'fulfilled'
    ? (threads.value.value || []).filter((t) => !t.isDeleted && (t.status === 'active' || t.status === 'pending')
      && (t.comments || []).some((c) => c.commentType !== 'system')).length
    : null;
  return { pr: toPullRequest(fresh.value, base, projectId, repoId), checks, comments };
}
const PR_CONCURRENCY = 6;

// Runs fn over the values, at most `limit` at a time.
async function pool(values, limit, fn) {
  const queue = [...values];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  });
  await Promise.all(workers);
}

// Reads the pull requests linked to the open items (not in finalStates) and to
// the assigned items in reviewStates: first the items' relations (artifact
// links), then each pull request (needs the "Code: Read" scope). Returns a
// warning instead of failing the load.
async function attachPullRequests({ base, api, project, pat, items, reviewStates, finalStates = [] }) {
  const states = new Set(reviewStates.map((s) => s.toLowerCase()));
  const done = new Set(finalStates.map((s) => s.toLowerCase()));
  const candidates = items.filter((i) => (i.assignee && states.has(i.state.toLowerCase()))
    || (done.size > 0 && !done.has(i.state.toLowerCase())));
  for (const item of items) if (!candidates.includes(item)) item.pullRequests = [];
  if (!candidates.length) return '';

  const links = new Map(); // item id -> [{ projectId, repoId, prId }]
  try {
    const batches = [];
    for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
      batches.push(call(`${base}/_apis/wit/workitemsbatch?${api}`, pat, {
        ids: candidates.slice(i, i + BATCH_SIZE).map((c) => c.id),
        $expand: 'Relations',
        errorPolicy: 'omit',
      }));
    }
    for (const batch of await Promise.all(batches)) {
      for (const wi of batch.value) {
        if (!wi) continue;
        const prs = [];
        for (const rel of wi.relations || []) {
          const match = rel.rel === 'ArtifactLink' && PR_LINK.exec(rel.url || '');
          if (!match) continue;
          const [projectId, repoId, prId] = decodeURIComponent(match[1]).split('/');
          if (projectId && repoId && prId) prs.push({ projectId, repoId, prId });
        }
        links.set(wi.id, prs);
      }
    }
  } catch {
    return "Linked pull requests couldn't be read, so no card is shown in In Review.";
  }

  const found = new Map(); // pr id -> pull request
  let failed = 0;
  const unique = new Map([...links.values()].flat().map((l) => [l.prId, l]));
  await pool(unique.values(), PR_CONCURRENCY, async ({ projectId, repoId, prId }) => {
    try {
      const pr = await call(prUrl(base, projectId, repoId, prId, api), pat);
      found.set(prId, toPullRequest(pr, base, projectId, repoId));
    } catch {
      failed++;
    }
  });
  for (const item of candidates) {
    const prs = links.get(item.id);
    item.pullRequests = prs ? prs.map((l) => found.get(l.prId)).filter(Boolean) : null;
  }
  return failed
    ? `${failed} linked pull request${failed === 1 ? '' : 's'} couldn't be read, so some cards may be missing from In Review. Reading pull requests needs a PAT with the "Code: Read" scope.`
    : '';
}

// Reads a few fields of any work items (other projects too) in batches of 200.
async function readSummaries({ base, api, project, pat, ids, fields }) {
  const found = new Map();
  const batches = [];
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    batches.push(call(`${base}/_apis/wit/workitemsbatch?${api}`, pat, {
      ids: ids.slice(i, i + BATCH_SIZE),
      fields,
      errorPolicy: 'omit',
    }));
  }
  for (const batch of await Promise.all(batches)) {
    for (const wi of batch.value) {
      if (!wi) continue;
      found.set(wi.id, {
        id: wi.id,
        title: wi.fields['System.Title'] || '',
        type: wi.fields['System.WorkItemType'] || '',
        state: wi.fields['System.State'] || '',
        url: `${base}/${encodeURIComponent(project)}/_workitems/edit/${wi.id}`,
      });
    }
  }
  return found;
}

const PREDECESSOR = 'System.LinkTypes.Dependency-Reverse';
const LINK_CHUNK = 500; // ids per link query, well under the WIQL length limit

// An enabler is a Task whose title contains "[Enabler]" (any case). When a
// task's parent has an enabler as its predecessor, the task waits on it too.
export const isEnabler = (wi) => wi.type === 'Task' && /\[enabler\]/i.test(wi.title);

// Finds the predecessor links of the items and of their parents with a WIQL
// link query, then reads the predecessors' titles and states. Like parents, a
// failure only hides the locks.
async function attachPredecessors({ base, api, project, pat, items }) {
  if (!items.length) return;
  const links = new Map(); // item or parent id -> predecessor ids
  try {
    const ids = [...new Set([...items.map((i) => i.id), ...items.map((i) => i.parentId).filter(Boolean)])];
    const queries = [];
    for (let i = 0; i < ids.length; i += LINK_CHUNK) {
      const query = `SELECT [System.Id] FROM WorkItemLinks WHERE [Source].[System.Id] IN (${ids.slice(i, i + LINK_CHUNK).join(', ')})`
        + ` AND [System.Links.LinkType] = '${PREDECESSOR}' MODE (MustContain)`;
      queries.push(call(`${base}/${encodeURIComponent(project)}/_apis/wit/wiql?${api}`, pat, { query }));
    }
    for (const result of await Promise.all(queries)) {
      for (const r of result.workItemRelations || []) {
        if (r.rel !== PREDECESSOR || !r.source || !r.target) continue;
        if (!links.has(r.source.id)) links.set(r.source.id, []);
        links.get(r.source.id).push(r.target.id);
      }
    }
    const targetIds = [...new Set([...links.values()].flat())];
    const found = targetIds.length
      ? await readSummaries({ base, api, project, pat, ids: targetIds, fields: ['System.Id', 'System.Title', 'System.WorkItemType', 'System.State'] })
      : new Map();
    const read = (id) => (links.get(id) || []).map((t) => found.get(t)).filter(Boolean);
    for (const item of items) {
      item.predecessors = read(item.id);
      item.enablers = item.parentId ? read(item.parentId).filter(isEnabler) : [];
    }
  } catch {
    // leave predecessors null: unknown
  }
}

const SUCCESSOR = 'System.LinkTypes.Dependency-Forward';
const ENABLER_COMMENT_CONCURRENCY = 6;
const ENABLER_FIELDS = ['System.Id', 'System.Title', 'System.State', 'System.WorkItemType', 'System.AssignedTo',
  'System.Tags', 'System.ChangedDate', 'System.CreatedDate', 'System.CreatedBy', 'System.IterationPath', 'System.Description'];

// The given enablers (ids of closed enablers that board tasks depend on),
// newest first, with just enough to list them: { id, title, type, state,
// assignee, closed, url }. Read fresh, so only those still in finalStates are
// kept. closed is the ClosedDate, or the last change where a process lacks it.
export async function fetchClosedEnablers({ baseUrl, apiVersion, project, pat, ids = [], finalStates = [] }) {
  if (!ids.length || !finalStates.length) return [];
  const base = baseUrl.replace(/\/+$/, '');
  const api = `api-version=${encodeURIComponent(apiVersion)}`;
  const final = new Set(finalStates.map((st) => st.toLowerCase()));
  const basic = ['System.Id', 'System.Title', 'System.State', 'System.WorkItemType', 'System.AssignedTo', 'System.ChangedDate'];
  const read = async (fields) => {
    const all = [];
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const batch = await call(`${base}/_apis/wit/workitemsbatch?${api}`, pat, { ids: ids.slice(i, i + BATCH_SIZE), fields, errorPolicy: 'omit' });
      all.push(...batch.value.filter(Boolean));
    }
    return all;
  };
  let found;
  try {
    found = await read([...basic, 'Microsoft.VSTS.Common.ClosedDate']);
  } catch {
    found = await read(basic); // a custom process without ClosedDate
  }
  return found.map((wi) => {
    const item = normalize(wi, base, project);
    return { id: item.id, title: item.title, type: item.type, state: item.state, assignee: item.assignee, closed: item.closed || item.changed, url: item.url };
  }).filter((e) => isEnabler(e) && final.has(e.state.toLowerCase()))
    .sort((a, b) => new Date(b.closed || 0) - new Date(a.closed || 0));
}

// Every active enabler in the project: Tasks with "[Enabler]" in the title,
// not in closedStates. Each carries its description (HTML) and `blocks`, its
// successors ({ id, title, type, state, url }), or null if those couldn't be read.
export async function fetchEnablers({ baseUrl, apiVersion, project, pat, closedStates = [] }) {
  const base = baseUrl.replace(/\/+$/, '');
  const api = `api-version=${encodeURIComponent(apiVersion)}`;
  const clauses = ['[System.TeamProject] = @project', "[System.WorkItemType] = 'Task'", "[System.Title] CONTAINS '[Enabler]'"];
  for (const state of closedStates) clauses.push(`[System.State] <> ${quote(state)}`);
  const query = `SELECT [System.Id] FROM WorkItems WHERE ${clauses.join(' AND ')} ORDER BY [System.Id]`;
  const wiql = await call(`${base}/${encodeURIComponent(project)}/_apis/wit/wiql?${api}`, pat, { query });
  const ids = wiql.workItems.map((w) => w.id);

  const readAll = async (fields) => {
    const found = new Map();
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const batch = await call(`${base}/_apis/wit/workitemsbatch?${api}`, pat, {
        ids: ids.slice(i, i + BATCH_SIZE), fields, errorPolicy: 'omit',
      });
      for (const wi of batch.value) if (wi) found.set(wi.id, wi);
    }
    return found;
  };
  let byId;
  try {
    // StateChangeDate gives the time in the current state; some processes lack it.
    byId = await readAll([...ENABLER_FIELDS, 'Microsoft.VSTS.Common.StateChangeDate']);
  } catch {
    byId = await readAll(ENABLER_FIELDS);
  }
  const enablers = ids.filter((id) => byId.has(id)).map((id) => ({
    ...normalize(byId.get(id), base, project),
    description: byId.get(id).fields['System.Description'] || '',
    createdBy: byId.get(id).fields['System.CreatedBy']?.displayName || '',
    blocks: null,
  })).filter(isEnabler);

  // Comments of each assigned enabler (the latest 200), newest first, shaped
  // like history events: { kind, key, date, author, html, edited }. Plus the
  // assignee's latest: { date, html } or null (none). Both stay undefined if
  // the comments couldn't be read.
  await pool(enablers.filter((e) => e.assignee), ENABLER_COMMENT_CONCURRENCY, async (e) => {
    try {
      e.comments = await fetchComments({ baseUrl: base, apiVersion, project, pat, id: e.id });
      const own = e.comments.find((c) => c.author === e.assignee);
      e.assigneeComment = own ? { date: own.date, html: own.html } : null;
    } catch {
      // unknown: no comment marker
    }
  });

  // What each enabler blocks: its successor links. Optional, like predecessors.
  try {
    const links = new Map();
    const queries = [];
    for (let i = 0; i < enablers.length; i += LINK_CHUNK) {
      const q = `SELECT [System.Id] FROM WorkItemLinks WHERE [Source].[System.Id] IN (${enablers.slice(i, i + LINK_CHUNK).map((e) => e.id).join(', ')})`
        + ` AND [System.Links.LinkType] = '${SUCCESSOR}' MODE (MustContain)`;
      queries.push(call(`${base}/${encodeURIComponent(project)}/_apis/wit/wiql?${api}`, pat, { query: q }));
    }
    for (const result of await Promise.all(queries)) {
      for (const r of result.workItemRelations || []) {
        if (r.rel !== SUCCESSOR || !r.source || !r.target) continue;
        if (!links.has(r.source.id)) links.set(r.source.id, []);
        links.get(r.source.id).push(r.target.id);
      }
    }
    const targetIds = [...new Set([...links.values()].flat())];
    const found = targetIds.length
      ? await readSummaries({ base, api, project, pat, ids: targetIds, fields: ['System.Id', 'System.Title', 'System.WorkItemType', 'System.State'] })
      : new Map();
    for (const e of enablers) e.blocks = (links.get(e.id) || []).map((t) => found.get(t)).filter(Boolean);
  } catch {
    // leave blocks null: unknown
  }
  return enablers;
}

// Looks up the titles of the items' parents (usually PBIs) in batches. Parents
// are context only: if they can't be read, the cards just show no parent.
async function attachParents({ base, api, project, pat, items }) {
  const parentIds = [...new Set(items.map((i) => i.parentId).filter(Boolean))];
  if (!parentIds.length) return;
  let parents;
  try {
    parents = await readSummaries({ base, api, project, pat, ids: parentIds, fields: ['System.Id', 'System.Title', 'System.WorkItemType'] });
  } catch {
    return;
  }
  for (const item of items) item.parent = parents.get(item.parentId) || null;
}

// Carries the looked-up predecessors and pull requests over to an item returned
// by an update or re-read, plus the parent and its enablers when the parent is unchanged.
export function keepLookups(updated, before) {
  const kept = { ...updated, predecessors: before.predecessors };
  if (updated.parentId === before.parentId) Object.assign(kept, { parent: before.parent, enablers: before.enablers });
  kept.pullRequests = before.pullRequests;
  return kept;
}

// Applies { state?, tags? } to one work item. The `test /rev` operation makes the
// update fail instead of overwriting someone else's newer change.
export async function updateWorkItem({ baseUrl, apiVersion, project, pat, item, changes }) {
  const base = baseUrl.replace(/\/+$/, '');
  const ops = [{ op: 'test', path: '/rev', value: item.rev }];
  if (changes.state !== undefined) ops.push({ op: 'add', path: '/fields/System.State', value: changes.state });
  if (changes.tags !== undefined) ops.push({ op: 'add', path: '/fields/System.Tags', value: changes.tags.join('; ') });

  const wi = await call(
    `${base}/_apis/wit/workitems/${item.id}?api-version=${encodeURIComponent(apiVersion)}`,
    pat,
    ops,
    { method: 'PATCH', contentType: 'application/json-patch+json' },
  );
  return normalize(wi, base, project);
}

// Re-reads one item, e.g. after adding a comment, which creates a new revision.
export async function fetchWorkItem({ baseUrl, apiVersion, project, pat, id }) {
  const base = baseUrl.replace(/\/+$/, '');
  const url = (fields) => `${base}/_apis/wit/workitems/${id}?fields=${fields.join(',')}&api-version=${encodeURIComponent(apiVersion)}`;
  const wi = await withFieldFallback((fields) => call(url(fields), pat));
  return normalize(wi, base, project);
}

// All fields of one item, for the detail drawer. Rich text fields stay HTML.
export async function fetchItemDetails({ baseUrl, apiVersion, project, pat, id }) {
  const base = baseUrl.replace(/\/+$/, '');
  const wi = await call(`${base}/_apis/wit/workitems/${id}?api-version=${encodeURIComponent(apiVersion)}`, pat);
  const f = wi.fields || {};
  return {
    item: normalize(wi, base, project),
    createdBy: f['System.CreatedBy']?.displayName || '',
    description: f['System.Description'] || '',
    reproSteps: f['Microsoft.VSTS.TCM.ReproSteps'] || '',
    acceptance: f['Microsoft.VSTS.Common.AcceptanceCriteria'] || '',
  };
}

// Comments are stored as HTML. Plain text is escaped and line breaks kept.
export function textToCommentHtml(text) {
  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return text.trim().split(/\r?\n/).map(escape).join('<br>');
}

export async function addComment({ baseUrl, apiVersion, project, pat, id, text }) {
  const url = `${itemBase(baseUrl, project, id)}/comments?api-version=${commentsApiVersion(apiVersion)}`;
  return call(url, pat, { text: textToCommentHtml(text) }, { write: true });
}

// The comments endpoint is still a preview API: 7.1+ serves preview.4, older
// servers (6.0, 7.0) serve preview.3.
function commentsApiVersion(apiVersion) {
  const [major, minor] = apiVersion.split(/[.-]/).map(Number);
  const preview = major > 7 || (major === 7 && minor >= 1) ? 4 : 3;
  return `${major}.${minor}-preview.${preview}`;
}

function splitTags(value) {
  return value ? value.split(';').map((t) => t.trim()).filter(Boolean) : [];
}

// State and tag changes from one revision. The current revision has
// revisedDate 9999-01-01, so the date comes from the ChangedDate field.
function updateEvents(u) {
  const f = u.fields || {};
  const date = f['System.ChangedDate']?.newValue || u.revisedDate;
  const author = u.revisedBy?.displayName || '';
  const events = [];
  if (f['System.State']) {
    events.push({ kind: 'state', key: `s${u.id}`, date, author, from: f['System.State'].oldValue ?? null, to: f['System.State'].newValue });
  }
  if (f['System.Tags']) {
    const before = splitTags(f['System.Tags'].oldValue);
    const after = splitTags(f['System.Tags'].newValue);
    const has = (list, t) => list.some((x) => x.toLowerCase() === t.toLowerCase());
    const added = after.filter((t) => !has(before, t));
    const removed = before.filter((t) => !has(after, t));
    if (added.length || removed.length) events.push({ kind: 'tags', key: `t${u.id}`, date, author, added, removed });
  }
  return events;
}

const itemBase = (baseUrl, project, id) =>
  `${baseUrl.replace(/\/+$/, '')}/${encodeURIComponent(project)}/_apis/wit/workItems/${id}`;

// All revisions of one item, oldest first.
async function fetchUpdates(base, apiVersion, pat) {
  const updates = [];
  for (let skip = 0; ; skip += BATCH_SIZE) {
    const page = await call(`${base}/updates?$top=${BATCH_SIZE}&$skip=${skip}&api-version=${encodeURIComponent(apiVersion)}`, pat);
    updates.push(...page.value);
    if (page.value.length < BATCH_SIZE) break;
  }
  return updates;
}

// When each tag was last added to one item: { lowercased tag: ISO date }.
export async function fetchTagDates({ baseUrl, apiVersion, project, pat, id }) {
  const added = {};
  for (const u of await fetchUpdates(itemBase(baseUrl, project, id), apiVersion, pat)) {
    for (const e of updateEvents(u)) {
      if (e.kind === 'tags') for (const t of e.added) added[t.toLowerCase()] = e.date;
    }
  }
  return added;
}

// The latest 200 comments of one item, newest first, shaped like history
// events: { kind: 'comment', key, date, author, authorId, html, edited }.
export async function fetchComments({ baseUrl, apiVersion, project, pat, id }) {
  const page = await call(`${itemBase(baseUrl.replace(/\/+$/, ''), project, id)}/comments?$top=${BATCH_SIZE}&order=desc&api-version=${commentsApiVersion(apiVersion)}`, pat);
  return (page.comments || []).filter((c) => !c.isDeleted).map((c) => ({
    kind: 'comment',
    key: `c${c.id}`,
    date: c.createdDate,
    author: c.createdBy?.displayName || '',
    authorId: c.createdBy?.id || '',
    html: c.text || '',
    edited: Boolean(c.modifiedDate && c.modifiedDate !== c.createdDate),
  })).sort((a, b) => new Date(b.date) - new Date(a.date));
}

// Who the token belongs to: { id, name } (the display name used in Assigned
// To). Reads the organization's connection data, which any scope may read.
export async function fetchMe({ baseUrl, pat }) {
  const data = await call(`${baseUrl.replace(/\/+$/, '')}/_apis/connectionData`, pat);
  const user = data.authenticatedUser || {};
  const name = user.providerDisplayName || user.customDisplayName || '';
  if (!name) throw new Error('Azure DevOps did not say who the token belongs to.');
  return { id: user.id || '', name };
}

// Comments plus state and tag changes of one item since `since`, newest first.
export async function fetchItemActivity({ baseUrl, apiVersion, project, pat, id, since }) {
  const base = itemBase(baseUrl, project, id);
  const events = [];

  for (const u of await fetchUpdates(base, apiVersion, pat)) events.push(...updateEvents(u));

  let token = '';
  do {
    const continuation = token ? `&continuationToken=${encodeURIComponent(token)}` : '';
    const page = await call(`${base}/comments?$top=${BATCH_SIZE}${continuation}&api-version=${commentsApiVersion(apiVersion)}`, pat);
    for (const c of page.comments || []) {
      if (c.isDeleted) continue;
      events.push({
        kind: 'comment',
        key: `c${c.id}`,
        date: c.createdDate,
        author: c.createdBy?.displayName || '',
        html: c.text || '',
        edited: Boolean(c.modifiedDate && c.modifiedDate !== c.createdDate),
      });
    }
    token = page.continuationToken;
  } while (token);

  const cutoff = since.getTime();
  return events
    .filter((e) => new Date(e.date).getTime() >= cutoff)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

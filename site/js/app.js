import { fetchTaggedItems, fetchEnablers, fetchClosedEnablers, fetchReviewChecks, updateWorkItem, fetchItemActivity, fetchTagDates, fetchWorkItem, addComment, textToCommentHtml, fetchItemDetails, keepLookups, isEnabler, fetchMe, fetchComments } from './ado.js';
import { loadMe, saveMe, meData, renderMe, needCount } from './me.js';
import { renderDrawer, renderEnablerComments } from './drawer.js';
import { renderLegend } from './legend.js';
import { loadSnapshot, saveSnapshot, takeSnapshot, snapshotEntry, diffSnapshot, changeLabels } from './changes.js';
import { exportBoard, exportWorkload, exportTimeline, exportProgress, exportEnablers, exportReviews, exportMe, toTsv, toCsv } from './export.js';
import { renderReviews, reviewRows, draftRows, matchesReview, combinedCi, CI_TEXT } from './reviews.js';
import { renderEnablers, enablerSummary, matchesEnabler, matchesClosed, openDays, withProgress, sortEnablers } from './enablers.js';
import { ageOf, formatAge, describeAge } from './aging.js';
import { classify, openReviews, validateLayout, planMove, planBadgeToggle, DEFAULT_LAYOUT, OTHER_COLUMN } from './board.js';
import { el, initials, relativeTime, isBug, typeBadge, parentLine, lockIcon, copyIcon } from './dom.js';
import { renderTimeline, timelineRows, sinceDate } from './timeline.js';
import { renderMarkdown } from './markdown.js';
import { renderProgress, progressStats } from './progress.js';
import { VERSION, BUILD } from './version.js';
import { buildLanes, LANE_MODES } from './lanes.js';
import { renderWorkload, workloadData } from './workload.js';
import { loadSettings, saveSettings, isComplete, baseUrl, validateInstanceUrl, DEFAULT_API_VERSION } from './settings.js';

const $ = (sel) => document.querySelector(sel);

const els = {
  scope: $('#scope'),
  filter: $('#filter'),
  updated: $('#updated'),
  refresh: $('#refresh'),
  openSettings: $('#open-settings'),
  message: $('#message'),
  stats: $('#stats'),
  board: $('#board'),
  dialog: $('#settings'),
  form: $('#settings-form'),
  formError: $('#settings-error'),
  menu: $('#card-menu'),
  tabs: $('#tabs'),
  timeline: $('#timeline'),
  progress: $('#progress'),
  workload: $('#workload'),
  enablers: $('#enablers'),
  reviews: $('#reviews'),
  me: $('#me'),
  viewSelect: $('#view-select'),
};

const demo = new URLSearchParams(location.search).has('demo');
let settings = loadSettings();
let items = [];
let loading = false;
let reloadQueued = false; // settings changed mid-load: load again when done
let refreshTimer = null;
let columnsById = new Map(); // last rendered columns, for drop targets
let placement = new Map(); // item id -> column id it was rendered in
const saving = new Set(); // item ids with an update in flight
const tagDates = new Map(); // item id -> { rev, added: { tag: date } }, for tag column age
let aging = new Map(); // item id -> { age, column }, from the last render
let tagDatesRun = 0;
const collapsedLanes = new Set(); // "mode:lane key", for this page load
const seen = { key: '', baseline: null, changes: diffSnapshot(null, [], () => null) }; // change highlights
const columnOfItem = (item) => aging.get(item.id)?.column || null;

const ACTIVITY_CONCURRENCY = 6;
const VIEWS = ['board', 'timeline', 'progress', 'workload', 'reviews', 'enablers', 'me'];
// The address holds the tab and the open item: no hash (Board), #timeline,
// #board/1235. Switching tabs, the Workload jump and opening an item add
// history entries, so the browser's Back and Forward move between them.
// Each entry also remembers the filter.
function parseRoute(hash = location.hash) {
  const [v, id] = hash.slice(1).split('/');
  return { view: VIEWS.includes(v) ? v : 'board', item: /^\d+$/.test(id || '') ? Number(id) : null };
}
const routeUrl = ({ view: v, item }) =>
  item ? `#${v}/${item}` : v === 'board' ? location.pathname + location.search : `#${v}`;
let view = parseRoute().view;
const activityCache = new Map(); // item id -> { rev, since, events }
let activityStatus = { loading: false, done: 0, total: 0, failed: 0, error: '' };
let activityRun = 0; // bumps on each load so a stale run stops writing
// Enablers: read when the Enablers or Me tab is first shown, then again on each board load.
let enablerState = { list: [], closed: [], closedError: '', loaded: false, loading: false, error: '', run: 0 };
// CI checks per pull request: read on each board load, and every minute while
// the Reviews tab is open.
const reviewChecks = new Map(); // pr key -> fetchReviewChecks() result
let reviewStatus = { loading: false, done: 0, total: 0, failed: 0, updated: null, run: 0 };
let reviewTimer = null;
// Me tab: who "me" is (per instance, in localStorage) and the comments of my
// open items, cached per revision, for mentions and new comments.
const meState = { me: null, source: '', detecting: false, error: '', comments: new Map(), commentsLoading: false, run: 0, instance: '' };
// Board "Mine only" switch: personal, so kept apart from settings, saved
// views and board links.
const MINE_ONLY_KEY = 'tagboard.mineOnly';
let mineOnly = (() => { try { return localStorage.getItem(MINE_ONLY_KEY) === '1'; } catch { return false; } })();
const isMine = (item) => Boolean(meState.me) && Boolean(item.assignee) && item.assignee.toLowerCase() === meState.me.name.toLowerCase();
// What the Board shows: the filter, and Mine only when it's on.
const boardItems = (query) => items.filter((i) => matchesFilter(i, query) && (!mineOnly || !meState.me || isMine(i)));
const REVIEW_REFRESH_MS = 60_000;
const REVIEW_CONCURRENCY = 6;

// ---- rendering -------------------------------------------------------------

// The item's own predecessors plus its parent's [Enabler] predecessors (marked
// with `via`, the parent). `open` = not Done or Removed (the layout's final and
// excluded states). A predecessor that is on the board uses its current board
// state, so moving it to Done unlocks its successors right away.
function livePredecessors(item) {
  const direct = item.predecessors || [];
  const ids = new Set(direct.map((p) => p.id));
  const inherited = (item.enablers || []).filter((p) => !ids.has(p.id)).map((p) => ({ ...p, via: item.parent || { id: item.parentId } }));
  const all = [...direct, ...inherited];
  if (!all.length) return [];
  const closed = new Set([...(settings.layout.finalStates || []), ...(settings.layout.excludeStates || [])].map((s) => s.toLowerCase()));
  return all.map((p) => {
    const live = items.find((i) => i.id === p.id);
    const now = live ? { ...p, state: live.state, title: live.title } : p;
    return { ...now, open: !closed.has(now.state.toLowerCase()) };
  });
}
const openPredecessors = (item) => livePredecessors(item).filter((p) => p.open);
const viaText = (p) => (p.via ? ` · enabler of parent #${p.via.id}` : '');

function lockBadge(item) {
  const open = openPredecessors(item);
  if (!open.length) return null;
  const lines = open.map((p) => `#${p.id} ${p.title} (${p.state})${viaText(p)}`);
  const label = `Waiting on ${open.length} predecessor${open.length === 1 ? '' : 's'}`;
  return el('span', { class: 'lock', title: [`${label}:`, ...lines].join('\n'), role: 'img', 'aria-label': label },
    lockIcon(), String(open.length));
}

function matchesFilter(item, query) {
  if (!query) return true;
  const q = query.toLowerCase().replace(/^#/, '');
  return String(item.id) === q
    || item.title.toLowerCase().includes(q)
    || item.assignee.toLowerCase().includes(q)
    || item.state.toLowerCase().includes(q)
    || item.type.toLowerCase() === q
    || (q === 'bug' && isBug(item))
    || (q === 'stuck' && Boolean(aging.get(item.id)?.age?.stale))
    || (q === 'unassigned' && !item.assignee)
    || (q === 'waiting' && openPredecessors(item).length > 0)
    || (q === 'changed' && seen.changes.byId.has(item.id))
    || item.tags.some((t) => t.toLowerCase().includes(q))
    || Boolean(item.parent?.title.toLowerCase().includes(q))
    || (item.parent && String(item.parent.id) === q);
}

function renderCard(item, layout) {
  const statusTags = new Set([
    settings.tag,
    ...layout.columns.flatMap((c) => c.tags || []),
    ...(layout.badges || []).map((b) => b.tag),
  ].map((t) => t.toLowerCase()));
  const otherTags = item.tags.filter((t) => !statusTags.has(t.toLowerCase()));

  const isSaving = saving.has(item.id);
  const { age, column } = aging.get(item.id) || {};
  const changed = changeLabels(seen.changes.byId.get(item.id));
  return el('article', {
    class: ['card', isBug(item) && 'bug', age?.stale && 'stale', changed.length && 'changed', isSaving && 'saving'].filter(Boolean).join(' '),
    'data-id': item.id,
    draggable: settings.editable && !isSaving ? 'true' : null,
    'aria-busy': isSaving ? 'true' : null,
  },
    el('div', { class: 'card-head' },
      el('a', { href: item.url, target: '_blank', rel: 'noopener', class: 'card-id' }, `#${item.id}`),
      copyBranchButton(item),
      typeBadge(item),
      item.byTag ? el('span', { class: 'state', title: 'Azure DevOps state' }, item.state) : null,
      item.priority ? el('span', { class: 'prio', title: 'Priority' }, `P${item.priority}`) : null,
      lockBadge(item),
      column?.pullRequest ? ciDot(item) : null,
      age
        ? el('span', { class: age.stale ? 'age stale' : 'age', title: describeAge(age, column) },
            age.stale ? '⚠ ' : '', formatAge(age.days))
        : null,
      settings.editable
        ? el('button', { type: 'button', class: 'card-menu-btn', 'data-menu': item.id, 'aria-label': `Change status of #${item.id}`, 'aria-haspopup': 'menu', disabled: isSaving }, '⋯')
        : null,
    ),
    changed.length
      ? el('div', { class: 'change-chips', title: `Changed since ${seenTime()}` }, changed.map((t) => el('span', { class: 'change-chip' }, t)))
      : null,
    parentLine(item),
    el('a', { href: item.url, target: '_blank', rel: 'noopener', class: 'card-title' }, item.title),
    item.badges.length
      ? el('div', { class: 'badges' }, item.badges.map((b) =>
          el('span', { class: 'badge', style: `--c:${b.color || '#888'}` }, b.label || b.tag)))
      : null,
    otherTags.length ? el('div', { class: 'tags' }, otherTags.map((t) => el('span', { class: 'tag' }, t))) : null,
    el('div', { class: 'card-foot' },
      item.assignee
        ? el('span', { class: 'assignee', title: item.assignee },
            el('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(item.assignee)), item.assignee)
        : el('span', { class: 'assignee muted' }, 'Unassigned'),
      el('span', { class: 'muted', title: item.changed ? new Date(item.changed).toLocaleString() : '' }, relativeTime(item.changed)),
    ),
  );
}

// Shown only when the loaded items include bugs at all.
function bugTile(result) {
  if (!items.some(isBug)) return null;
  const bugs = result.columns.flatMap((c) => c.items).filter(isBug);
  return el('div', { class: 'tile bug-tile', title: 'Bugs among the shown items. Type "bug" in the filter to show only bugs.' },
    el('span', { class: 'tile-label' }, el('i', { class: 'dot' }), 'Bugs'),
    el('span', { class: 'tile-value' }, bugs.length, el('small', {}, ` ${bugs.filter(isOpen).length} open`)));
}

// Shown when the layout sets warnDays on any column.
function stuckTile(result) {
  if (!settings.layout.columns.some((c) => c.warnDays)) return null;
  const stuck = result.columns.flatMap((c) => c.items).filter((i) => aging.get(i.id)?.age?.stale).length;
  return el('div', { class: 'tile stuck-tile', title: 'Cards that have been in their column longer than its warnDays. Type "stuck" in the filter to show only these.' },
    el('span', { class: 'tile-label' }, el('i', { class: 'dot' }), 'Stuck'),
    el('span', { class: 'tile-value' }, stuck));
}

function renderStats(result, visibleCount) {
  const total = visibleCount;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  const tiles = [
    el('div', { class: 'tile total' },
      el('span', { class: 'tile-label' }, items.length === total ? 'Total' : `Shown (of ${items.length})`),
      el('span', { class: 'tile-value' }, total)),
    bugTile(result),
    stuckTile(result),
    ...result.columns.map((c) =>
      el('div', { class: 'tile', style: `--c:${c.color || '#888'}` },
        el('span', { class: 'tile-label' }, el('i', { class: 'dot' }), c.title),
        el('span', { class: 'tile-value' }, c.items.length, el('small', {}, ` ${pct(c.items.length)}%`)))),
    ...result.badges.map((b) =>
      el('div', { class: 'tile badge-tile', style: `--c:${b.color || '#888'}` },
        el('span', { class: 'tile-label' }, el('i', { class: 'dot' }), b.label || b.tag),
        el('span', { class: 'tile-value' }, b.count))),
  ];

  const bar = el('div', { class: 'progress', role: 'img', 'aria-label': result.columns.map((c) => `${c.title} ${c.items.length}`).join(', ') },
    result.columns.filter((c) => c.items.length).map((c) =>
      el('span', { style: `--c:${c.color || '#888'};flex-grow:${c.items.length}`, title: `${c.title}: ${c.items.length} (${pct(c.items.length)}%)` })));

  const lanes = settings.lanes || 'none';
  const me = meState.me;
  const mineButton = el('button', {
    type: 'button', class: mineOnly && me ? 'seg-btn active' : 'seg-btn', 'data-mine-only': '', 'aria-pressed': String(Boolean(mineOnly && me)),
    title: me ? `Show only items assigned to ${me.name}` : 'Pick who you are on the Me tab first',
  }, 'Mine only');
  const toolbar = el('div', { class: 'board-toolbar' },
    mineButton,
    el('div', { class: 'segmented', role: 'group', 'aria-label': 'Swimlanes' },
      el('span', { class: 'muted' }, 'Swimlanes'),
      LANE_MODES.map((m) => el('button', {
        type: 'button', class: m.id === lanes ? 'seg-btn active' : 'seg-btn', 'data-lanes': m.id, 'aria-pressed': String(m.id === lanes),
      }, m.label))),
    lanes !== 'none'
      ? el('button', { type: 'button', class: 'link', 'data-lanes-toggle': '' },
          anyCollapsed(lanes) ? 'Expand all' : 'Collapse all')
      : null);

  els.stats.replaceChildren(el('div', { class: 'tiles' }, tiles), total ? bar : null, toolbar);
}

const anyCollapsed = (mode) => [...collapsedLanes].some((k) => k.startsWith(`${mode}:`));

// The board as a grid: a header row with the columns, then for each lane a
// title row (click to collapse) and one cell per column.
function renderLanes(columns, layout) {
  const mode = settings.lanes;
  const lanes = buildLanes(columns, mode);
  els.board.style.setProperty('--cols', columns.length);
  const stuckIn = (lane) => [...lane.cells.values()].flat().filter((i) => aging.get(i.id)?.age?.stale).length;
  const bugsIn = (lane) => [...lane.cells.values()].flat().filter(isBug).length;

  els.board.replaceChildren(el('div', { class: 'lanes-grid' },
    columns.map((c) => el('div', { class: 'lane-col-head', style: `--c:${c.color || '#888'}` },
      el('h2', {}, c.title), el('span', { class: 'count' }, c.items.length))),
    lanes.length ? null : el('p', { class: 'empty lanes-empty' }, 'Nothing here'),
    lanes.flatMap((lane) => {
      const collapsed = collapsedLanes.has(`${mode}:${lane.key}`);
      const stuck = stuckIn(lane);
      const bugs = mode === 'type' ? 0 : bugsIn(lane);
      return [
        el('button', { type: 'button', class: 'lane-title', 'data-lane': lane.key, 'aria-expanded': String(!collapsed) },
          el('span', { class: 'chevron', 'aria-hidden': 'true' }, collapsed ? '▸' : '▾'),
          el('strong', {}, lane.label),
          el('span', { class: 'count' }, lane.count),
          bugs ? el('span', { class: 'lane-flag bug' }, `${bugs} bug${bugs === 1 ? '' : 's'}`) : null,
          stuck ? el('span', { class: 'lane-flag stuck' }, `⚠ ${stuck} stuck`) : null),
        ...(collapsed ? [] : columns.map((c) => {
          const cellItems = lane.cells.get(c.id);
          return el('div', { class: cellItems.length ? 'lane-cell' : 'lane-cell empty-cell', 'data-col': c.id, style: `--c:${c.color || '#888'}` },
            el('h3', { class: 'lane-cell-title' }, c.title, ' ', el('span', { class: 'count' }, cellItems.length)),
            cellItems.map((i) => renderCard(i, layout)));
        })),
      ];
    })));
}

function isOpen(item) {
  const finalStates = new Set((settings.layout.finalStates || []).map((s) => s.toLowerCase()));
  return !finalStates.has(item.state.toLowerCase());
}

function rebuildAging() {
  const layout = settings.layout;
  aging = new Map(classify(items, layout).columns.flatMap((c) => c.items.map((i) =>
    [i.id, { column: c, age: ageOf(i, c, layout, tagDates.get(i.id)?.added) }])));
}

function render() {
  const layout = settings.layout;
  const query = els.filter.value.trim();
  rebuildAging();
  seen.changes = diffSnapshot(seen.baseline, items, columnOfItem);
  renderChangesBar();
  const visible = items.filter((i) => matchesFilter(i, query));
  const result = classify(visible, layout);
  closeMenu();
  columnsById = new Map(result.columns.map((c) => [c.id, c]));
  placement = new Map(result.columns.flatMap((c) => c.items.map((i) => [i.id, c.id])));

  renderViewSelect();
  const mine = currentMe();
  renderMeBadge(mine);
  if (view === 'me') {
    renderMeView(mine, classify(items, layout).columns); // the filter doesn't apply here
    return;
  }
  if (view === 'timeline') {
    renderTimelineView(query);
    return;
  }
  if (view === 'workload') {
    renderWorkload(els.workload, {
      columns: result.columns,
      finalStates: layout.finalStates || [],
      isStuck: (item) => Boolean(aging.get(item.id)?.age?.stale),
      filtered: Boolean(query),
      onPick: (name) => {
        navigate({ view: 'board', item: null }, { filter: name || 'unassigned' });
        setView('board');
      },
    });
    return;
  }
  if (view === 'enablers') {
    renderEnablerView(query);
    return;
  }
  if (view === 'reviews') {
    renderReviews(els.reviews, { rows: currentReviewRows(), drafts: currentDraftRows(), status: reviewStatus, query });
    return;
  }
  if (view === 'progress') {
    renderProgress(els.progress, {
      items: visible,
      totalCount: items.length,
      layout,
      days: settings.progress.days,
      onDaysChange: (days) => {
        settings = { ...settings, progress: { ...settings.progress, days } };
        saveSettings(settings);
        render();
      },
    });
    return;
  }

  const shown = boardItems(query);
  const boardResult = shown.length === visible.length ? result : classify(shown, layout);
  if (boardResult !== result) {
    columnsById = new Map(boardResult.columns.map((c) => [c.id, c]));
    placement = new Map(boardResult.columns.flatMap((c) => c.items.map((i) => [i.id, c.id])));
  }
  renderBoard(boardResult, shown.length, layout);
}

function renderBoard(result, count, layout) {
  renderStats(result, count);
  els.board.classList.toggle('editable', Boolean(settings.editable));
  const lanesOn = (settings.lanes || 'none') !== 'none';
  els.board.classList.toggle('lanes', lanesOn);
  if (lanesOn) {
    renderLanes(result.columns, layout);
    return;
  }
  els.board.replaceChildren(...result.columns.map((c) =>
    el('section', { class: 'column', style: `--c:${c.color || '#888'}`, 'data-col': c.id },
      el('header', { class: 'column-head' },
        el('h2', {}, c.title),
        el('span', { class: 'count' }, c.items.length)),
      el('div', { class: 'column-body' },
        c.items.length ? c.items.map((i) => renderCard(i, layout)) : el('p', { class: 'empty' }, 'Nothing here')))));
}

function showMessage(text, kind = 'info') {
  els.message.hidden = !text;
  els.message.textContent = text || '';
  els.message.dataset.kind = kind;
}

function updateScope() {
  const where = settings.instanceUrl ? baseUrl(settings).replace(/^https?:\/\//, '') : settings.organization;
  els.scope.textContent = where
    ? `${where} / ${settings.project} · tag "${settings.tag}"${demo ? ' · demo data' : ''}`
    : '';
  updateTitle();
}

// The browser tab title, with the Me tab's "Needs you" count in front, so it
// shows on a background tab: "(3) release-42 · Tag Board".
let titleCount = 0;
function updateTitle() {
  const base = settings.tag ? `${settings.tag} · Tag Board` : 'Tag Board';
  document.title = titleCount ? `(${titleCount}) ${base}` : base;
}

// ---- loading ---------------------------------------------------------------

async function load({ force = false } = {}) {
  if (loading) {
    reloadQueued ||= force;
    return;
  }
  if (!demo && !isComplete(settings)) {
    const w = settings.patWithheld;
    showMessage(w
      ? `This link points to ${w.link || 'another server'}, but your saved token is for ${w.tokenFor}, so it was not sent. Open Settings and enter a token for this server, or open the dashboard without the link.`
      : 'Open Settings to enter your organization (or instance URL), project, tag and a Personal Access Token.');
    openSettings();
    return;
  }
  loading = true;
  const scope = seenKey(); // settings may change while the fetch runs
  els.refresh.disabled = true;
  els.refresh.textContent = 'Loading…';
  try {
    if (demo) {
      items = (await import('./demo.js')).demoItems();
    } else {
      items = await fetchTaggedItems({
        baseUrl: baseUrl(settings),
        apiVersion: settings.apiVersion || DEFAULT_API_VERSION,
        project: settings.project,
        tag: settings.tag,
        workItemTypes: settings.workItemTypes,
        excludeStates: settings.layout.excludeStates || [],
        reviewStates: settings.layout.columns.filter((c) => c.pullRequest).flatMap((c) => c.states),
        finalStates: settings.layout.finalStates || [],
        pat: settings.pat,
      });
    }
    if (seenKey() !== scope) return; // fetched for the old board; the queued reload takes over
    const notes = [...(items.warnings || [])];
    if (settings.migrated) {
      // Once, right after a settings migration.
      notes.unshift(settings.migrated);
      settings = { ...settings, migrated: '' };
    }
    showMessage(items.length ? notes.join(' ') : `No work items tagged "${settings.tag}" were found.`);
    startSeenTracking();
    initMe(); // before render: Mine only and the Me badge need it
    if (view === 'me' && !meState.me && !meState.detecting) detectMe({ quiet: true });
    els.updated.textContent = `Updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    render();
    if (!drawer.dialog.open) showRouteItem(parseRoute().item); // an item in the opening address
    loadTagDates();
    checkForUpdate();
    if (view === 'timeline') loadActivity();
    // The Me badge and title count include enablers, so they load whenever "me" is set.
    if (view === 'enablers' || enablerState.loaded) loadEnablers();
    else if ((view === 'me' || meState.me) && !enablerState.loading) loadEnablers();
    loadMyComments();
    loadReviewChecks(); // for the Reviews tab and the CI dots on In Review cards
  } catch (err) {
    showMessage(err.message, 'error');
  } finally {
    loading = false;
    els.refresh.disabled = false;
    els.refresh.textContent = 'Refresh';
    if (reloadQueued) {
      reloadQueued = false;
      load();
    }
  }
}

function scheduleRefresh() {
  clearInterval(refreshTimer);
  const minutes = Number(settings.refreshMinutes) || 0;
  if (minutes > 0) refreshTimer = setInterval(() => { if (!document.hidden) load(); }, minutes * 60000);
}

// Runs task(entry) over list with `limit` requests at a time. Stops taking new
// entries once isCurrent() is false (a newer run started); the task itself
// must check isCurrent() before writing results.
async function runQueue(list, limit, isCurrent, task) {
  const queue = [...list];
  const worker = async () => {
    while (queue.length && isCurrent()) await task(queue.shift());
  };
  await Promise.all(Array.from({ length: limit }, worker));
}

// Tag column age needs each item's history, so it is loaded after the board,
// only for open items in tag columns, and cached per revision.
async function loadTagDates() {
  const run = ++tagDatesRun;
  const todo = items.filter((i) => {
    const entry = aging.get(i.id);
    const cached = tagDates.get(i.id);
    return entry?.column.tags?.length && isOpen(i) && (!cached || cached.rev !== i.rev);
  });
  if (!todo.length) return;
  const demoModule = demo ? await import('./demo.js') : null;
  const current = () => run === tagDatesRun;
  await runQueue(todo, ACTIVITY_CONCURRENCY, current, async (item) => {
      try {
        const added = demoModule
          ? await demoModule.demoTagDates(item)
          : await fetchTagDates({
              baseUrl: baseUrl(settings),
              apiVersion: settings.apiVersion || DEFAULT_API_VERSION,
              project: settings.project,
              pat: settings.pat,
              id: item.id,
            });
        if (current()) tagDates.set(item.id, { rev: item.rev, added });
      } catch {
        // The card just shows no age; the board itself loaded fine.
      }
  });
  if (!current()) return;
  // Don't rebuild the board under an open menu or a drag in progress.
  if (view === 'board') {
    if (dragId === null && els.menu.hidden) render();
  } else if (view === 'me') {
    render();
  } else if (meState.me) {
    rebuildAging(); // the Me badge and title count stuck tag-column items
    renderMeBadge(currentMe());
  }
}

// ---- timeline --------------------------------------------------------------

function renderTimelineView(query) {
  const all = classify(items, settings.layout);
  const columnById = new Map(all.columns.flatMap((c) => c.items.map((i) => [i.id, c])));
  renderTimeline(els.timeline, {
    items: items.filter(isOpen),
    activity: new Map([...activityCache].map(([id, entry]) => [id, entry.events])),
    status: activityStatus,
    prefs: settings.timeline,
    query,
    matchItem: matchesFilter,
    columnOf: (item) => columnById.get(item.id) || OTHER_COLUMN,
    onPrefsChange: (prefs) => {
      settings = { ...settings, timeline: prefs };
      saveSettings(settings);
      render();
    },
  });
}

// ---- reviews ---------------------------------------------------------------

const prKey = (pr) => `${pr.repoId || pr.repo}/${pr.id}`;

// The open, published pull requests of the items in the In Review columns.
function reviewCandidates() {
  return classify(items, settings.layout).columns.filter((c) => c.pullRequest)
    .flatMap((c) => c.items.flatMap((item) => openReviews(item).map((pr) => ({ item, pr }))));
}
// Draft pull requests of any open item on the board.
const draftCandidates = () => items.filter(isOpen)
  .flatMap((item) => (item.pullRequests || []).filter((pr) => pr.status === 'active' && pr.isDraft).map((pr) => ({ item, pr })));
const checksOf = (pr) => reviewChecks.get(prKey(pr));
const currentReviewRows = () => reviewRows(reviewCandidates(), checksOf);
const currentDraftRows = () => draftRows(draftCandidates(), checksOf);

// The CI dot on an In Review card: the combined state of the CI checks of its
// published pull requests, or null while they haven't been read.
function ciDot(item) {
  const prs = openReviews(item);
  const read = prs.map(checksOf).filter(Boolean);
  if (!prs.length || !read.length) return null;
  const state = combinedCi(read);
  const lines = read.flatMap((r) => (r.checks || []).filter((c) => c.kind !== 'policy').map((c) => `${c.name}: ${c.state}`));
  const text = CI_TEXT[state];
  return el('span', { class: `ci-dot ci-${state}`, role: 'img', 'aria-label': text, title: [text, ...lines].join('\n') });
}

async function loadReviewChecks() {
  const run = ++reviewStatus.run;
  const prs = [...new Map([...reviewCandidates(), ...draftCandidates()].map(({ pr }) => [prKey(pr), pr])).values()];
  reviewStatus = { ...reviewStatus, loading: true, done: 0, total: prs.length, failed: 0 };
  if (view === 'reviews') render();
  const demoModule = demo ? await import('./demo.js') : null;
  const current = () => run === reviewStatus.run;
  await runQueue(prs, REVIEW_CONCURRENCY, current, async (pr) => {
    try {
      const result = demoModule
        ? await demoModule.demoReviewChecks(pr)
        : await fetchReviewChecks({ baseUrl: baseUrl(settings), apiVersion: settings.apiVersion || DEFAULT_API_VERSION, pat: settings.pat, pr });
      if (!current()) return;
      reviewChecks.set(prKey(pr), result);
    } catch {
      if (!current()) return;
      reviewStatus.failed++;
    }
    reviewStatus.done++;
    if (view === 'reviews') render();
  });
  if (!current()) return;
  reviewStatus = { ...reviewStatus, loading: false, updated: new Date().toISOString() };
  if (view === 'reviews' || view === 'me') render();
  else if (view === 'board' && dragId === null && els.menu.hidden) render(); // CI dots
  else if (meState.me) renderMeBadge(currentMe());
}

// ---- me --------------------------------------------------------------------

const instanceKey = () => (demo ? 'demo' : baseUrl(settings));

// Who "me" is for this instance: stored, or (demo) a sample person.
function initMe() {
  const key = instanceKey();
  if (meState.instance === key && meState.me) return;
  meState.instance = key;
  meState.comments.clear();
  const stored = demo ? { name: 'Dana Ruiz', id: '', source: 'token' } : loadMe(key);
  meState.me = stored ? { name: stored.name, id: stored.id || '' } : null;
  meState.source = stored?.source || '';
}

function setMe(me, source) {
  meState.me = me;
  meState.source = source;
  meState.error = '';
  meState.comments.clear();
  if (!demo) saveMe(instanceKey(), me ? { ...me, source } : null);
  render();
  loadMyComments();
  if (me && items.length && !enablerState.loaded && !enablerState.loading) loadEnablers();
}

// Asks Azure DevOps who the token belongs to. quiet: on first visit, where a
// failure just leaves the picker.
async function detectMe({ quiet = false } = {}) {
  if (demo) {
    setMe({ name: 'Dana Ruiz', id: '' }, 'token');
    return;
  }
  meState.detecting = true;
  meState.error = '';
  if (view === 'me') render();
  try {
    setMe(await fetchMe({ baseUrl: baseUrl(settings), pat: settings.pat }), 'token');
  } catch (err) {
    meState.error = quiet ? '' : `Could not detect who you are: ${err.message}`;
  } finally {
    meState.detecting = false;
    if (view === 'me') render();
  }
}

const sameName = (a, b) => Boolean(a) && Boolean(b) && a.toLowerCase() === b.toLowerCase();

// Comments of my open items, for mentions and new comments. Cached per
// revision, so a refresh only reads items that changed.
async function loadMyComments() {
  const me = meState.me;
  if (!me) return;
  const run = ++meState.run;
  const todo = items.filter((i) => isOpen(i) && sameName(i.assignee, me.name) && meState.comments.get(i.id)?.rev !== i.rev);
  if (!todo.length) {
    // A run this one replaced may have left the "reading comments…" hint on.
    if (meState.commentsLoading) {
      meState.commentsLoading = false;
      if (view === 'me') render();
    }
    return;
  }
  meState.commentsLoading = true;
  if (view === 'me') render();
  const m = demo ? await import('./demo.js') : null;
  const current = () => run === meState.run;
  await runQueue(todo, ACTIVITY_CONCURRENCY, current, async (item) => {
      try {
        const events = m
          ? (await m.demoActivity(item, new Date(Date.now() - 30 * 86_400_000))).filter((e) => e.kind === 'comment')
          : await fetchComments({ baseUrl: baseUrl(settings), apiVersion: settings.apiVersion || DEFAULT_API_VERSION, project: settings.project, pat: settings.pat, id: item.id });
        if (current()) meState.comments.set(item.id, { rev: item.rev, events });
      } catch {
        // unreadable: no comment lines for this item
      }
  });
  if (!current()) return;
  meState.commentsLoading = false;
  if (view === 'me') render();
  else renderMeBadge(currentMe());
}

function currentMe() {
  if (!meState.me || !items.length) return null;
  return meData({
    me: meState.me,
    items,
    isOpen,
    columnOf: columnOfItem,
    ageOf: (i) => aging.get(i.id)?.age || null,
    openPreds: openPredecessors,
    checksOf,
    comments: new Map([...meState.comments].map(([id, c]) => [id, c.events])),
    enablers: enablerState.loaded ? enablersWithProgress() : null,
    lastLook: seen.baseline?.at || null,
  });
}

function renderMeBadge(mine) {
  const tab = els.tabs.querySelector('[data-view="me"]');
  if (!tab) return;
  const n = needCount(mine);
  if (n !== titleCount) {
    titleCount = n;
    updateTitle();
  }
  let badge = tab.querySelector('.tab-badge');
  if (!n) {
    badge?.remove();
    tab.removeAttribute('title');
    return;
  }
  if (!badge) {
    badge = el('span', { class: 'tab-badge' });
    tab.append(badge);
  }
  badge.textContent = n;
  tab.title = `${n} thing${n === 1 ? '' : 's'} need${n === 1 ? 's' : ''} you`;
}

// Everyone the dashboard knows by name, to pick "me" from.
function knownPeople() {
  const names = new Set();
  for (const i of items) {
    if (i.assignee) names.add(i.assignee);
    for (const pr of i.pullRequests || []) {
      if (pr.author) names.add(pr.author);
      for (const r of pr.reviewers || []) if (!r.team && r.name) names.add(r.name);
    }
  }
  for (const e of enablerState.list) {
    if (e.assignee) names.add(e.assignee);
    if (e.createdBy) names.add(e.createdBy);
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

function renderMeView(mine, columns) {
  renderMe(els.me, {
    me: meState.me,
    source: meState.source,
    people: knownPeople(),
    data: mine,
    columns,
    cardMarkers: (i) => [
      aging.get(i.id)?.age?.stale ? el('span', { class: 'age stale' }, `⚠ ${formatAge(aging.get(i.id).age.days)}`) : null,
      lockBadge(i),
      ciDot(i),
    ],
    status: { detecting: meState.detecting, error: meState.error, commentsLoading: meState.commentsLoading },
    canDetect: true,
    onPick: (name) => setMe({ name, id: '' }, 'picked'),
    onDetect: () => detectMe(),
  });
}

// Links in the Me tab open the item drawer (board items) or an enabler's
// comments; Ctrl/Shift/middle clicks keep the browser's behaviour.
els.me.addEventListener('click', (e) => {
  const a = e.target.closest('[data-me-open]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  const id = Number(a.dataset.meOpen);
  if (a.dataset.meKind === 'enabler') {
    e.preventDefault();
    openEnablerComments(id);
  } else if (items.some((i) => i.id === id)) {
    e.preventDefault();
    openItem(id);
  }
});

// ---- enablers --------------------------------------------------------------

const closedStates = () => [...(settings.layout.finalStates || []), ...(settings.layout.excludeStates || [])];

async function loadEnablers() {
  const run = ++enablerState.run;
  enablerState.loading = true;
  if (view === 'enablers') render();
  try {
    const ctx = {
      baseUrl: baseUrl(settings), apiVersion: settings.apiVersion || DEFAULT_API_VERSION,
      project: settings.project, pat: settings.pat,
    };
    const m = demo ? await import('./demo.js') : null;
    const related = closedEnablerLinks();
    // The closed list is secondary: if it fails, the active list still shows.
    const [list, closed] = await Promise.all([
      m ? m.demoEnablers() : fetchEnablers({ ...ctx, closedStates: closedStates() }),
      (related.unknown ? Promise.reject(new Error('the predecessor links of the board\'s tasks could not be read.'))
        : m ? Promise.resolve(m.demoClosedEnablers([...related.tasks.keys()]))
          : fetchClosedEnablers({ ...ctx, ids: [...related.tasks.keys()], finalStates: settings.layout.finalStates || [] }))
        .then((c) => ({ c: c.map((e) => ({ ...e, tasks: related.tasks.get(e.id) || [] })) }), (err) => ({ err })),
    ]);
    if (run !== enablerState.run) return;
    enablerState = {
      ...enablerState, list, closed: closed.c || [], closedError: closed.err ? closed.err.message : '',
      loaded: true, loading: false, error: '',
    };
  } catch (err) {
    if (run !== enablerState.run) return;
    enablerState = { ...enablerState, loading: false, error: err.message };
  }
  if (view === 'enablers' || view === 'me') render();
  else if (meState.me) renderMeBadge(currentMe());
}

// Closed enablers related to the board: enablers in a final state that a
// task on the board has as a predecessor, directly or through its parent PBI
// or Bug. tasks: enabler id -> the board items related to it. unknown: the
// predecessor links couldn't be read at all.
function closedEnablerLinks() {
  const final = new Set((settings.layout.finalStates || []).map((st) => st.toLowerCase()));
  const tasks = new Map();
  for (const item of items) {
    for (const p of livePredecessors(item)) {
      if (!isEnabler(p) || !final.has(p.state.toLowerCase())) continue;
      if (!tasks.has(p.id)) tasks.set(p.id, []);
      if (!tasks.get(p.id).includes(item)) tasks.get(p.id).push(item);
    }
  }
  return { tasks, unknown: items.length > 0 && items.every((i) => i.predecessors === null) };
}

// Open board items waiting on each enabler, directly or through their parent.
function enablerWaiting() {
  const byId = new Map();
  for (const item of items.filter(isOpen)) {
    for (const p of openPredecessors(item)) {
      if (!byId.has(p.id)) byId.set(p.id, []);
      byId.get(p.id).push(item);
    }
  }
  return (id) => byId.get(id) || [];
}

// Title and scope line shared by the report and the printed page.
function enablerHeading(query) {
  const where = settings.instanceUrl || settings.organization;
  return {
    title: `Active enablers · ${settings.project} · ${new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`,
    scope: `Tasks with "[Enabler]" in the title in ${where} / ${settings.project}, not in ${closedStates().join(', ') || 'a final state'}. `
      + `"Waiting on this board" counts open items tagged "${settings.tag}".${query ? ` Filter: "${query}".` : ''}`,
  };
}

// The states that count as "In Progress" for the stuck marker: those of the
// layout's plain state columns titled like In Progress.
function activeStates() {
  const states = settings.layout.columns.filter((c) => !c.tags?.length && !c.pullRequest && /progress/i.test(c.title))
    .flatMap((c) => c.states || []);
  return states.length ? states : ['In Progress'];
}
const enablersWithProgress = () => sortEnablers(withProgress(enablerState.list, activeStates()));

function enablerReport(query) {
  const waitingOf = enablerWaiting();
  const shown = enablersWithProgress().filter((e) => matchesEnabler(e, query, waitingOf(e.id)));
  return exportEnablers({
    ...enablerHeading(query),
    enablers: shown,
    closed: enablerState.closed.filter((e) => matchesClosed(e, query)),
    summary: enablerSummary(shown, waitingOf),
    waitingOf,
    openDays,
  });
}

function renderEnablerView(query) {
  renderEnablers(els.enablers, {
    enablers: enablersWithProgress(),
    lastLook: seen.baseline?.at || null,
    onComments: openEnablerComments,
    closed: enablerState.closed,
    closedError: enablerState.closedError,
    status: enablerState,
    waitingOf: enablerWaiting(),
    query,
    heading: enablerHeading(query),
    onRetry: loadEnablers,
    onDownload: () => {
      const name = `${(settings.project || 'project').replace(/[^\w.-]+/g, '_')}-enablers-${new Date().toISOString().slice(0, 10)}.md`;
      const report = enablerReport(query);
      downloadFile(name, report.markdown, 'text/markdown;charset=utf-8');
      showMessage(`Downloaded ${name} (${report.table.length - 1} enablers).`);
    },
  });
}

// Loads activity for open items changed inside the window. Results are cached
// per revision, so a refresh only fetches items that changed since.
async function loadActivity() {
  const run = ++activityRun;
  const since = sinceDate();
  const candidates = items.filter((i) => isOpen(i) && i.changed && new Date(i.changed) >= since);
  const todo = candidates.filter((i) => {
    const cached = activityCache.get(i.id);
    return !cached || cached.rev !== i.rev || cached.since > since;
  });
  activityStatus = { loading: todo.length > 0, done: 0, total: todo.length, failed: 0, error: '' };
  if (view === 'timeline') render();
  if (!todo.length) return;

  const demoModule = demo ? await import('./demo.js') : null;
  const current = () => run === activityRun;
  await runQueue(todo, ACTIVITY_CONCURRENCY, current, async (item) => {
      try {
        const events = demoModule
          ? await demoModule.demoActivity(item, since)
          : await fetchItemActivity({
              baseUrl: baseUrl(settings),
              apiVersion: settings.apiVersion || DEFAULT_API_VERSION,
              project: settings.project,
              pat: settings.pat,
              id: item.id,
              since,
            });
        if (current()) activityCache.set(item.id, { rev: item.rev, since, events });
      } catch (err) {
        if (current()) {
          activityStatus.failed += 1;
          activityStatus.error = err.message;
        }
      }
      if (!current()) return; // activityStatus now belongs to the newer run
      activityStatus.done += 1;
      if (view === 'timeline') {
        const notice = els.timeline.querySelector('.timeline-notice');
        if (notice && activityStatus.loading) notice.textContent = `Loading activity… ${activityStatus.done} of ${activityStatus.total} items`;
      }
  });
  if (!current()) return;
  activityStatus.loading = false;
  if (view === 'timeline') render();
}

function setView(next) {
  view = next;
  for (const tab of els.tabs.querySelectorAll('[role="tab"]')) {
    const selected = tab.dataset.view === view;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  els.stats.hidden = view !== 'board';
  els.board.hidden = view !== 'board';
  els.timeline.hidden = view !== 'timeline';
  els.progress.hidden = view !== 'progress';
  els.workload.hidden = view !== 'workload';
  els.enablers.hidden = view !== 'enablers';
  els.reviews.hidden = view !== 'reviews';
  els.me.hidden = view !== 'me';
  render();
  clearInterval(reviewTimer);
  if (view === 'reviews') {
    const stale = !reviewStatus.updated || Date.now() - new Date(reviewStatus.updated) > REVIEW_REFRESH_MS;
    if (items.length && stale && !reviewStatus.loading) loadReviewChecks();
    reviewTimer = setInterval(() => { if (!document.hidden && !reviewStatus.loading) loadReviewChecks(); }, REVIEW_REFRESH_MS);
  }
  if (view === 'timeline' && items.length && !activityStatus.loading) loadActivity();
  if ((view === 'enablers' || view === 'me') && !enablerState.loaded && !enablerState.loading) loadEnablers();
  if (view === 'me' && !meState.me && !meState.detecting && items.length) detectMe({ quiet: true });
}

els.tabs.addEventListener('click', (e) => {
  const tab = e.target.closest('[role="tab"]');
  if (!tab) return;
  if (tab.dataset.view === view) return;
  navigate({ view: tab.dataset.view, item: null });
  setView(tab.dataset.view);
});
els.tabs.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const tabs = [...els.tabs.querySelectorAll('[role="tab"]')];
  const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  next.focus();
  next.click();
});

// Adds a history entry (or replaces the current one). The entry being left
// keeps the filter it had; filter, when given, is applied for the new one.
function navigate(route, { replace = false, filter } = {}) {
  if (!replace) history.replaceState({ ...history.state, filter: els.filter.value }, '');
  if (filter !== undefined) els.filter.value = filter;
  const state = { ...route, filter: els.filter.value, pushed: replace ? Boolean(history.state?.pushed) : true };
  history[replace ? 'replaceState' : 'pushState'](state, '', routeUrl(route));
}

// Back, Forward, or the hash edited by hand.
window.addEventListener('popstate', (e) => {
  const route = parseRoute();
  const filter = e.state?.filter;
  const filterChanged = typeof filter === 'string' && filter !== els.filter.value;
  if (filterChanged) els.filter.value = filter;
  if (route.view !== view) setView(route.view);
  else if (filterChanged) render();
  showRouteItem(route.item);
});

// ---- editing ---------------------------------------------------------------

// Applies the change on the board right away, then saves it; on failure the
// card goes back to where it was and the error is shown.
async function applyChange(id, changes) {
  const before = items.find((i) => i.id === id);
  if (!before || !changes || saving.has(id)) return;
  const replace = (next) => {
    const idx = items.findIndex((i) => i.id === id);
    if (idx !== -1) items[idx] = next;
  };

  saving.add(id);
  replace({ ...before, ...changes });
  render();
  try {
    const updated = demo
      ? demoUpdate(before, changes)
      : await updateWorkItem({
          baseUrl: baseUrl(settings),
          apiVersion: settings.apiVersion || DEFAULT_API_VERSION,
          project: settings.project,
          pat: settings.pat,
          item: before,
          changes,
        });
    replace(keepLookups(updated, before));
    showMessage('');
    acknowledgeChange(id);
    if (demo && changes.tags) {
      const old = tagDates.get(id)?.added || {};
      const added = Object.fromEntries(changes.tags.map((t) => [t.toLowerCase(), old[t.toLowerCase()] ?? updated.changed]));
      tagDates.set(id, { rev: updated.rev, added });
    }
  } catch (err) {
    replace(before);
    showMessage(`#${id} was not updated: ${err.message}`, 'error');
  } finally {
    saving.delete(id);
    render();
    loadTagDates();
  }
}

function demoUpdate(before, changes) {
  const now = new Date().toISOString();
  const next = { ...before, ...changes, rev: before.rev + 1, changed: now };
  if (changes.state) next.stateChanged = now;
  return next;
}

function moveItem(id, columnId) {
  const item = items.find((i) => i.id === id);
  const column = columnsById.get(columnId);
  if (!item || !column || placement.get(id) === columnId) return;
  try {
    applyChange(id, planMove(item, column, settings.layout));
  } catch (err) {
    showMessage(err.message, 'error');
  }
}

function toggleBadge(id, tag) {
  const item = items.find((i) => i.id === id);
  const badge = (settings.layout.badges || []).find((b) => b.tag === tag);
  if (item && badge) applyChange(id, planBadgeToggle(item, badge));
}

// Drag and drop between columns.
let dragId = null;

els.board.addEventListener('dragstart', (e) => {
  const card = e.target.closest?.('.card[draggable="true"]');
  if (!card) return;
  dragId = Number(card.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', `#${dragId}`);
  card.classList.add('dragging');
});

els.board.addEventListener('dragend', () => {
  dragId = null;
  els.board.querySelectorAll('.dragging, .drop-target').forEach((n) => n.classList.remove('dragging', 'drop-target'));
});

els.board.addEventListener('dragover', (e) => {
  const col = e.target.closest('[data-col]');
  if (dragId === null || !col || col.dataset.col === OTHER_COLUMN.id || columnsById.get(col.dataset.col)?.pullRequest || col.dataset.col === placement.get(dragId)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  els.board.querySelectorAll('.drop-target').forEach((n) => n !== col && n.classList.remove('drop-target'));
  col.classList.add('drop-target');
});

els.board.addEventListener('dragleave', (e) => {
  const col = e.target.closest('[data-col]');
  if (col && !col.contains(e.relatedTarget)) col.classList.remove('drop-target');
});

els.board.addEventListener('drop', (e) => {
  const col = e.target.closest('[data-col]');
  if (dragId === null || !col) return;
  e.preventDefault();
  moveItem(dragId, col.dataset.col);
});

// Card menu: the keyboard/touch alternative to dragging, plus badge toggles.
function openMenu(button) {
  const id = Number(button.dataset.menu);
  const item = items.find((i) => i.id === id);
  if (!item) return;
  const current = placement.get(id);
  const tags = new Set(item.tags.map((t) => t.toLowerCase()));
  const moveTargets = [...columnsById.values()].filter((c) => c.id !== OTHER_COLUMN.id && !c.pullRequest);
  const badges = settings.layout.badges || [];

  els.menu.replaceChildren(...[
    el('p', { class: 'menu-title' }, 'Move to'),
    moveTargets.map((c) => el('button', {
      type: 'button', role: 'menuitem', 'data-move': c.id, style: `--c:${c.color || '#888'}`,
      disabled: c.id === current, 'aria-current': c.id === current ? 'true' : null,
    }, el('i', { class: 'dot' }), c.title)),
    badges.length ? el('p', { class: 'menu-title' }, 'Labels') : null,
    badges.map((b) => el('button', {
      type: 'button', role: 'menuitemcheckbox', 'data-badge': b.tag, style: `--c:${b.color || '#888'}`,
      'aria-checked': tags.has(b.tag.toLowerCase()) ? 'true' : 'false',
    }, el('span', { class: 'check-mark', 'aria-hidden': 'true' }, tags.has(b.tag.toLowerCase()) ? '✓' : ''), b.label || b.tag)),
    el('div', { class: 'menu-action' },
      el('button', { type: 'button', role: 'menuitem', 'data-action': 'comment' }, 'Add comment…')),
  ].flat().filter(Boolean));
  els.menu.dataset.id = id;
  els.menu.hidden = false;

  const r = button.getBoundingClientRect();
  const w = els.menu.offsetWidth;
  const h = els.menu.offsetHeight;
  const left = Math.min(Math.max(8, r.right - w), document.documentElement.clientWidth - w - 8);
  const top = r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4;
  els.menu.style.left = `${left + window.scrollX}px`;
  els.menu.style.top = `${top + window.scrollY}px`;
  els.menu.querySelector('button:not(:disabled)')?.focus();
}

function closeMenu() {
  if (els.menu.hidden) return;
  els.menu.hidden = true;
  const btn = els.board.querySelector(`[data-menu="${els.menu.dataset.id}"]`);
  if (els.menu.contains(document.activeElement)) btn?.focus();
}

els.board.addEventListener('click', (e) => {
  const lane = e.target.closest('[data-lane]');
  if (lane) {
    const key = `${settings.lanes}:${lane.dataset.lane}`;
    if (!collapsedLanes.delete(key)) collapsedLanes.add(key);
    render();
    els.board.querySelector(`[data-lane="${CSS.escape(lane.dataset.lane)}"]`)?.focus();
    return;
  }
  const button = e.target.closest('[data-menu]');
  if (!button) return;
  e.stopPropagation();
  if (!els.menu.hidden && els.menu.dataset.id === button.dataset.menu) closeMenu();
  else openMenu(button);
});

els.menu.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn || btn.disabled) return;
  const id = Number(els.menu.dataset.id);
  closeMenu();
  if (btn.dataset.move) moveItem(id, btn.dataset.move);
  else if (btn.dataset.badge) toggleBadge(id, btn.dataset.badge);
  else if (btn.dataset.action === 'comment') openComment(id);
});

els.menu.addEventListener('keydown', (e) => {
  const buttons = [...els.menu.querySelectorAll('button:not(:disabled)')];
  const i = buttons.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  }
});

document.addEventListener('click', (e) => { if (!els.menu.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
window.addEventListener('resize', closeMenu);
document.addEventListener('scroll', closeMenu, true); // columns scroll independently

els.stats.addEventListener('click', (e) => {
  if (e.target.closest('[data-mine-only]')) {
    if (!meState.me) {
      navigate({ view: 'me', item: null });
      setView('me');
      return;
    }
    mineOnly = !mineOnly;
    try { localStorage.setItem(MINE_ONLY_KEY, mineOnly ? '1' : '0'); } catch { /* this page only */ }
    render();
    return;
  }
  const mode = e.target.closest('[data-lanes]')?.dataset.lanes;
  if (mode && mode !== settings.lanes) {
    settings = { ...settings, lanes: mode };
    saveSettings(settings);
    render();
    return;
  }
  if (e.target.closest('[data-lanes-toggle]')) {
    const mode = settings.lanes;
    if (anyCollapsed(mode)) for (const k of [...collapsedLanes]) { if (k.startsWith(`${mode}:`)) collapsedLanes.delete(k); }
    else for (const lane of buildLanes(classify(boardItems(els.filter.value.trim()), settings.layout).columns, mode)) collapsedLanes.add(`${mode}:${lane.key}`);
    render();
  }
});

// ---- change highlights -----------------------------------------------------

const changesUi = { bar: $('#changes'), text: $('#changes-text') };
const seenTime = () => (seen.baseline ? new Date(seen.baseline.at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '');

function seenKey() {
  return demo ? 'demo' : [baseUrl(settings), settings.project, settings.tag].join('|').toLowerCase();
}

// Called after each load: a new board scope loads its own baseline. The first
// visit to a board has nothing to compare with, so it starts from now.
function startSeenTracking() {
  const key = seenKey();
  if (key === seen.key) return;
  seen.key = key;
  seen.baseline = demo ? null : loadSnapshot(key);
  if (!seen.baseline) {
    const cols = new Map(classify(items, settings.layout).columns.flatMap((c) => c.items.map((i) => [i.id, c])));
    seen.baseline = takeSnapshot(items, (i) => cols.get(i.id));
    storeSnapshot(seen.baseline);
  }
}

// Your own edits from the board are not news: fold them into the baseline.
// The item was re-read after the edit, so its revision and comment count
// already include it.
function acknowledgeChange(id) {
  const item = items.find((i) => i.id === id);
  if (!seen.baseline || !item) return;
  render(); // places the item in its new column first
  seen.baseline.items[id] = snapshotEntry(item, columnOfItem);
}

// Demo data is regenerated on every page load, so demo highlights live in
// memory only.
const storeSnapshot = (snap) => { if (!demo) saveSnapshot(seen.key, snap); };

function markSeen() {
  if (!seen.key) return;
  seen.baseline = takeSnapshot(items, columnOfItem);
  storeSnapshot(seen.baseline);
  if (els.filter.value.trim().toLowerCase() === 'changed') els.filter.value = '';
  render();
}

function renderChangesBar() {
  const { counts, left } = seen.changes;
  const parts = [
    counts.moved && `${counts.moved} moved`,
    counts.new && `${counts.new} new`,
    counts.comments && `${counts.comments} with new comments`,
    counts.updated && `${counts.updated} updated`,
    counts.left && `${counts.left} left the board`,
  ].filter(Boolean);
  changesUi.bar.hidden = view !== 'board' || !parts.length;
  if (!parts.length) return;
  changesUi.text.textContent = `Since ${seenTime()}: ${parts.join(' · ')}.`;
  changesUi.text.title = left.length
    ? `Left the board (done elsewhere, untagged or removed):\n${left.slice(0, 10).map((i) => `#${i.id} ${i.title}`).join('\n')}${left.length > 10 ? '\n…' : ''}`
    : '';
}

$('#changes-seen').addEventListener('click', markSeen);
$('#changes-only').addEventListener('click', () => {
  els.filter.value = 'changed';
  render();
});
// Leaving the page counts as having seen the board.
window.addEventListener('pagehide', () => {
  if (seen.key && items.length) storeSnapshot(takeSnapshot(items, columnOfItem));
});

// ---- export ----------------------------------------------------------------
// Exports what the current tab shows, as filtered on screen (the Me tab ignores the filter).

const exportUi = { button: $('#export'), menu: $('#export-menu'), what: $('#export-what') };
const VIEW_NAMES = { board: 'Board', timeline: 'Timeline', progress: 'Progress', workload: 'Workload', reviews: 'Reviews', enablers: 'Enablers', me: 'Me' };

function buildExport() {
  const query = els.filter.value.trim();
  const layout = settings.layout;
  const visible = items.filter((i) => matchesFilter(i, query));
  const result = classify(visible, layout);
  const title = [settings.tag, VIEW_NAMES[view], new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
    query ? `filter "${query}"` : ''].filter(Boolean).join(' · ');

  if (view === 'enablers') return enablerReport(query);
  if (view === 'me') {
    const mine = currentMe();
    if (!mine) throw new Error('Pick who you are on the Me tab first.');
    return exportMe({ title, me: meState.me, need: mine.need, open: mine.open, columnOf: columnOfItem });
  }
  if (view === 'reviews') {
    return exportReviews({ title, rows: currentReviewRows().filter((r) => matchesReview(r, query)), drafts: currentDraftRows().filter((r) => matchesReview(r, query)) });
  }
  if (view === 'workload') {
    return exportWorkload({ title, ...workloadData(result.columns, layout.finalStates || [], (i) => Boolean(aging.get(i.id)?.age?.stale)) });
  }
  if (view === 'timeline') {
    const { rows } = timelineRows({
      items: items.filter(isOpen),
      activity: new Map([...activityCache].map(([id, entry]) => [id, entry.events])),
      prefs: settings.timeline,
      query,
      matchItem: matchesFilter,
    });
    return exportTimeline({ title, rows });
  }
  if (view === 'progress') {
    const s = progressStats(visible, layout, settings.progress.days);
    return exportProgress({
      title: `${title} · last ${settings.progress.days} days`,
      points: s.points,
      stats: [['Open now', s.now.open], [`Done in ${settings.progress.days} days`, s.doneInRange],
        [`Added in ${settings.progress.days} days`, s.addedInRange], ['Done per week', s.perWeek.toFixed(1)],
        ['Forecast', [s.forecast, s.forecastHint].filter(Boolean).join(', ')]],
    });
  }
  const lanesOn = (settings.lanes || 'none') !== 'none';
  const mine = mineOnly && meState.me;
  const columns = mine ? classify(boardItems(query), layout).columns : result.columns;
  return exportBoard({
    title: mine ? `${title} · ${meState.me.name} only` : title,
    columns,
    lanes: lanesOn ? buildLanes(columns, settings.lanes) : null,
    ageOf: (i) => aging.get(i.id)?.age || null,
    waitingOn: openPredecessors,
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Older browsers or no clipboard permission: copy through a hidden field.
    const field = el('textarea', { style: 'position:fixed;opacity:0' });
    field.value = text;
    document.body.append(field);
    field.select();
    const ok = document.execCommand('copy');
    field.remove();
    if (!ok) throw new Error('The browser blocked the clipboard.');
  }
}

function downloadFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function closeExportMenu() {
  if (exportUi.menu.hidden) return;
  exportUi.menu.hidden = true;
  exportUi.button.setAttribute('aria-expanded', 'false');
  if (exportUi.menu.contains(document.activeElement)) exportUi.button.focus();
}

exportUi.button.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!exportUi.menu.hidden) return closeExportMenu();
  closeMenu();
  exportUi.what.textContent = `Export ${VIEW_NAMES[view]}${els.filter.value.trim() ? ' (filtered)' : ''}`;
  exportUi.menu.hidden = false;
  exportUi.button.setAttribute('aria-expanded', 'true');
  const r = exportUi.button.getBoundingClientRect();
  const w = exportUi.menu.offsetWidth;
  exportUi.menu.style.left = `${Math.max(8, Math.min(r.left, document.documentElement.clientWidth - w - 8)) + window.scrollX}px`;
  exportUi.menu.style.top = `${r.bottom + 4 + window.scrollY}px`;
  exportUi.menu.querySelector('button').focus();
});

exportUi.menu.addEventListener('click', async (e) => {
  const kind = e.target.closest('[data-export]')?.dataset.export;
  if (!kind) return;
  closeExportMenu();
  try {
    const out = buildExport();
    const rows = out.table.length - 1;
    if (kind === 'csv') {
      const name = `${(settings.tag || 'board').replace(/[^\w.-]+/g, '_')}-${view}-${new Date().toISOString().slice(0, 10)}.csv`;
      downloadFile(name, toCsv(out.table), 'text/csv;charset=utf-8');
      showMessage(`Downloaded ${name} (${rows} rows).`);
    } else {
      await copyText(kind === 'markdown' ? out.markdown : toTsv(out.table));
      showMessage(kind === 'markdown'
        ? `Copied ${VIEW_NAMES[view]} as Markdown (${rows} rows).`
        : `Copied ${rows} rows as a table. Paste it into Excel or Sheets.`);
    }
  } catch (err) {
    showMessage(`Export failed: ${err.message}`, 'error');
  }
});

exportUi.menu.addEventListener('keydown', (e) => {
  const buttons = [...exportUi.menu.querySelectorAll('button')];
  const i = buttons.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
  }
});
document.addEventListener('click', (e) => { if (!exportUi.menu.contains(e.target)) closeExportMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeExportMenu(); });
window.addEventListener('resize', closeExportMenu);

// ---- item detail drawer ----------------------------------------------------

const drawer = { dialog: $('#drawer'), body: $('#drawer-body'), id: null, cache: new Map() }; // id -> { rev, details, events }

function drawerContext(item) {
  const entry = aging.get(item.id);
  return { column: entry?.column || null, age: entry?.age || null };
}

function paintDrawer(item, state) {
  renderDrawer(drawer.body, {
    item, ...drawerContext(item), state, editable: settings.editable,
    predecessors: item.predecessors || item.enablers ? livePredecessors(item) : null,
    pullRequests: item.pullRequests,
    onComment: () => openComment(item.id),
    onShowAll: () => paintDrawer(item, { ...state, showAll: true }),
  });
}

// Details and the whole history are fetched on open and cached per revision.
async function openDrawer(id) {
  const item = items.find((i) => i.id === id);
  if (!item) return;
  closeMenu();
  drawer.id = id;
  if (!drawer.dialog.open) drawer.dialog.showModal();
  const cached = drawer.cache.get(id);
  if (cached && cached.rev === item.rev) {
    paintDrawer(item, { details: cached.details, events: cached.events });
    return;
  }
  paintDrawer(item, { loading: true });
  drawer.body.scrollTop = 0;
  try {
    let details;
    let events;
    if (demo) {
      const m = await import('./demo.js');
      [details, events] = await Promise.all([m.demoDetails(item), m.demoActivity(item, new Date(item.created || Date.now() - 30 * 86_400_000))]);
    } else {
      const ctx = { baseUrl: baseUrl(settings), apiVersion: settings.apiVersion || DEFAULT_API_VERSION, project: settings.project, pat: settings.pat, id };
      [details, events] = await Promise.all([fetchItemDetails(ctx), fetchItemActivity({ ...ctx, since: new Date(0) })]);
    }
    drawer.cache.set(id, { rev: item.rev, details, events });
    if (drawer.id === id && drawer.dialog.open) paintDrawer(items.find((i) => i.id === id) || item, { details, events });
  } catch (err) {
    if (drawer.id === id && drawer.dialog.open) paintDrawer(item, { error: `Details could not be loaded: ${err.message}` });
  }
}

// An enabler's comment history (Enablers tab). Not an address of its own:
// the enabler is usually not on the board.
function openEnablerComments(id) {
  const enabler = enablerState.list.find((e) => e.id === id);
  if (!enabler) return;
  drawer.id = `enabler-${id}`;
  renderEnablerComments(drawer.body, { enabler });
  if (!drawer.dialog.open) drawer.dialog.showModal();
  drawer.body.scrollTop = 0;
}

// Opens an item from a click: a new history entry, so Back closes it.
function openItem(id) {
  if (!items.some((i) => i.id === id)) return;
  navigate({ view, item: id });
  openDrawer(id);
}

// Opens or closes the drawer to match the address.
function showRouteItem(id) {
  if (id && items.some((i) => i.id === id)) {
    if (!drawer.dialog.open || drawer.id !== id) openDrawer(id);
  } else {
    if (id) navigate({ view, item: null }, { replace: true }); // not on this board
    if (drawer.dialog.open) {
      drawer.fromHistory = true;
      drawer.dialog.close();
    }
  }
}

$('#close-drawer').addEventListener('click', () => drawer.dialog.close());
drawer.dialog.addEventListener('click', (e) => { if (e.target === drawer.dialog) drawer.dialog.close(); }); // backdrop
// Closing the drawer leaves its history entry: step back over it if we
// added it (Forward then reopens the item), else just drop the id.
drawer.dialog.addEventListener('close', () => {
  drawer.id = null;
  if (drawer.fromHistory) {
    drawer.fromHistory = false;
    return;
  }
  if (parseRoute().item == null) return;
  if (history.state?.pushed) history.back();
  else navigate({ view, item: null }, { replace: true });
});

const branchName = (item) => `${isBug(item) ? 'bugfix' : 'features'}/${item.id}_`;

function copyBranchButton(item) {
  const name = branchName(item);
  return el('button', { type: 'button', class: 'copy-branch', 'data-copy-branch': name, title: `Copy branch name ${name}`, 'aria-label': `Copy branch name ${name}` },
    copyIcon());
}

els.board.addEventListener('click', async (e) => {
  const button = e.target.closest('[data-copy-branch]');
  if (!button) return;
  e.preventDefault();
  const name = button.dataset.copyBranch;
  try {
    await copyText(name);
    button.classList.add('copied');
    button.title = `Copied ${name}`;
  } catch (err) {
    button.classList.add('failed');
    button.title = err.message;
  }
  setTimeout(() => {
    button.classList.remove('copied', 'failed');
    button.title = `Copy branch name ${name}`;
  }, 1500);
});

// A plain click on a card (or its title) opens the drawer. Ctrl/Shift/middle
// click on the title still opens Azure DevOps, and the #id link always does.
function cardClick(e) {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const card = e.target.closest('.card');
  if (!card) return;
  const control = e.target.closest('a, button');
  if (control && !control.classList.contains('card-title')) return;
  e.preventDefault();
  openItem(Number(card.dataset.id));
}
els.board.addEventListener('click', cardClick);
els.timeline.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-item]');
  if (!link || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  openItem(Number(link.dataset.item));
});

// Comment dialog, opened from the card menu.
const comment = {
  dialog: $('#comment-dialog'), form: $('#comment-form'), item: $('#comment-item'),
  error: $('#comment-error'), post: $('#post-comment'), id: null, busy: false,
};

function openComment(id) {
  const item = items.find((i) => i.id === id);
  if (!item) return;
  if (comment.id !== id) comment.form.elements.text.value = ''; // keep a draft for the same item
  comment.id = id;
  comment.item.textContent = `#${item.id} ${item.title}`;
  comment.error.hidden = true;
  comment.dialog.showModal();
  comment.form.elements.text.focus();
}

comment.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = comment.form.elements.text.value.trim();
  const item = items.find((i) => i.id === comment.id);
  if (comment.busy || !item) return;
  if (!text) {
    comment.error.textContent = 'Write something first.';
    comment.error.hidden = false;
    return;
  }
  comment.busy = true;
  comment.post.disabled = true;
  comment.post.textContent = 'Posting…';
  comment.error.hidden = true;
  try {
    let updated;
    if (demo) {
      (await import('./demo.js')).addDemoComment(item, textToCommentHtml(text));
      updated = { ...item, rev: item.rev + 1, changed: new Date().toISOString() };
    } else {
      const ctx = { baseUrl: baseUrl(settings), apiVersion: settings.apiVersion || DEFAULT_API_VERSION, project: settings.project, pat: settings.pat, id: item.id };
      await addComment({ ...ctx, text });
      // A comment is a new revision; re-read the item so later edits pass the revision check.
      updated = await fetchWorkItem(ctx).then((fresh) => keepLookups(fresh, item)).catch(() => ({ ...item, rev: item.rev + 1, changed: new Date().toISOString() }));
    }
    const idx = items.findIndex((i) => i.id === item.id);
    if (idx !== -1) items[idx] = updated;
    acknowledgeChange(item.id);
    comment.form.elements.text.value = '';
    comment.id = null;
    comment.dialog.close();
    showMessage(`Comment added to #${item.id}.`);
    render();
    if (view === 'timeline') loadActivity();
    if (drawer.dialog.open && drawer.id === item.id) openDrawer(item.id);
  } catch (err) {
    comment.error.textContent = err.message;
    comment.error.hidden = false;
  } finally {
    comment.busy = false;
    comment.post.disabled = false;
    comment.post.textContent = 'Post comment';
  }
});
comment.form.elements.text.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) comment.form.requestSubmit();
});
$('#cancel-comment').addEventListener('click', () => comment.dialog.close());

// ---- settings dialog -------------------------------------------------------

function openSettings() {
  const f = els.form.elements;
  f.organization.value = settings.organization;
  f.instanceUrl.value = settings.instanceUrl;
  f.apiVersion.value = settings.apiVersion;
  $('#instance-section').open = Boolean(settings.instanceUrl);
  f.project.value = settings.project;
  f.tag.value = settings.tag;
  f.workItemTypes.value = settings.workItemTypes.join(', ');
  f.pat.value = settings.pat;
  f.rememberPat.checked = settings.rememberPat;
  f.editable.checked = settings.editable;
  f.refreshMinutes.value = settings.refreshMinutes;
  f.layout.value = JSON.stringify(settings.layout, null, 2);
  els.formError.hidden = true;
  if (!els.dialog.open) els.dialog.showModal();
}

function formError(text) {
  els.formError.textContent = text;
  els.formError.hidden = false;
}

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = els.form.elements;
  const next = {
    organization: f.organization.value.trim(),
    instanceUrl: f.instanceUrl.value.trim().replace(/\/+$/, ''),
    apiVersion: f.apiVersion.value.trim() || DEFAULT_API_VERSION,
    project: f.project.value.trim(),
    tag: f.tag.value.trim(),
    workItemTypes: f.workItemTypes.value.split(',').map((s) => s.trim()).filter(Boolean),
    pat: f.pat.value.trim(),
    rememberPat: f.rememberPat.checked,
    editable: f.editable.checked,
    timeline: settings.timeline,
    schema: settings.schema,
    progress: settings.progress,
    lanes: settings.lanes,
    views: settings.views,
    activeView: settings.activeView,
    refreshMinutes: Math.max(0, Number(f.refreshMinutes.value) || 0),
  };
  if (!demo && (!(next.organization || next.instanceUrl) || !next.project || !next.tag || !next.pat)) {
    return formError('Organization (or instance URL), project, tag and token are required.');
  }
  const urlError = validateInstanceUrl(next.instanceUrl);
  if (urlError) return formError(urlError);
  if (!/^\d+\.\d+(-preview(\.\d+)?)?$/.test(next.apiVersion)) {
    return formError('API version must look like 7.1, 6.0 or 7.1-preview.1.');
  }
  try {
    next.layout = JSON.parse(f.layout.value);
  } catch (err) {
    return formError(`Layout is not valid JSON: ${err.message}`);
  }
  const layoutError = validateLayout(next.layout);
  if (layoutError) return formError(layoutError);

  settings = next;
  saveSettings(settings);
  clearBoardParams();
  els.dialog.close();
  reloadBoard();
});

// After a settings change or switching to a saved view, drop ?project=&tag=… from the
// address so a page reload doesn't bring the old board back.
function clearBoardParams() {
  const params = new URLSearchParams(location.search);
  if (!['org', 'url', 'project', 'tag', 'q'].some((k) => params.has(k))) return;
  history.replaceState(null, '', location.pathname + (demo ? '?demo' : '') + location.hash);
}

function reloadBoard() {
  activityCache.clear(); // may now point at another organization or project
  enablerState = { list: [], closed: [], closedError: '', loaded: false, loading: false, error: '', run: enablerState.run + 1 };
  reviewChecks.clear();
  reviewStatus = { loading: false, done: 0, total: 0, failed: 0, updated: null, run: reviewStatus.run + 1 };
  tagDates.clear();
  updateScope();
  scheduleRefresh();
  load({ force: true });
}

$('#cancel-settings').addEventListener('click', () => els.dialog.close());
$('#reset-layout').addEventListener('click', () => {
  els.form.elements.layout.value = JSON.stringify(DEFAULT_LAYOUT, null, 2);
});

// ---- saved views -----------------------------------------------------------
// A view is a named board setup: project, tag, work item types, layout and
// filter. Organization, instance and token stay shared by all views.

function setupOf(source, filter) {
  return {
    project: source.project,
    tag: source.tag,
    workItemTypes: source.workItemTypes,
    layout: source.layout,
    filter,
  };
}
const currentSetup = () => setupOf(settings, els.filter.value.trim());
const sameSetup = (v) => JSON.stringify(setupOf(v, v.filter || '')) === JSON.stringify(currentSetup());
const activeView = () => settings.views.find((v) => v.name === settings.activeView) || null;

function renderViewSelect() {
  const active = activeView();
  const changed = active && !sameSetup(active);
  const option = (value, text, extra = {}) => el('option', { value, ...extra }, text);
  els.viewSelect.replaceChildren(...[
    active ? null : option('', settings.views.length ? 'Unsaved view' : 'Views'),
    settings.views.map((v, i) => option(`view:${i}`, v === active && changed ? `${v.name} (changed)` : v.name)),
    el('optgroup', { label: 'Manage views' },
      option('new', 'Save as new view…'),
      active ? option('update', `Save changes to "${active.name}"`, { disabled: !changed }) : null,
      active ? option('rename', `Rename "${active.name}"…`) : null,
      active ? option('delete', `Delete "${active.name}"`) : null,
      option('link', 'Copy link to this board')),
  ].flat().filter(Boolean));
  els.viewSelect.value = active ? `view:${settings.views.indexOf(active)}` : '';
  els.viewSelect.classList.toggle('changed', Boolean(changed));
}

function saveViews(views, activeName) {
  settings = { ...settings, views, activeView: activeName };
  saveSettings(settings);
  renderViewSelect();
}

function askViewName(question, initial, except) {
  const name = prompt(question, initial)?.trim();
  if (!name) return null;
  if (settings.views.some((v) => v.name === name && v !== except) && !confirm(`A view named "${name}" exists. Replace it?`)) return null;
  return name;
}

function applyView(v) {
  const reload = JSON.stringify(setupOf(v, '')) !== JSON.stringify(setupOf(settings, ''));
  settings = { ...settings, project: v.project, tag: v.tag, workItemTypes: v.workItemTypes, layout: v.layout, activeView: v.name };
  saveSettings(settings);
  els.filter.value = v.filter || '';
  clearBoardParams();
  if (reload) reloadBoard();
  else render();
}

async function copyBoardLink() {
  const params = new URLSearchParams();
  if (settings.instanceUrl) params.set('url', settings.instanceUrl);
  else params.set('org', settings.organization);
  params.set('project', settings.project);
  params.set('tag', settings.tag);
  if (els.filter.value.trim()) params.set('q', els.filter.value.trim());
  const link = `${location.origin}${location.pathname}?${params}${location.hash}`;
  try {
    await navigator.clipboard.writeText(link);
    showMessage('Link copied. It opens this project, tag and filter; the layout and the token are not included.');
  } catch {
    prompt('Copy this link:', link);
  }
}

els.viewSelect.addEventListener('change', () => {
  const value = els.viewSelect.value;
  const active = activeView();
  renderViewSelect(); // actions are not selections: show the active view again
  if (value.startsWith('view:')) {
    const v = settings.views[Number(value.slice(5))];
    if (v) applyView(v);
  } else if (value === 'new') {
    const name = askViewName('Name for this view:', settings.tag);
    if (name) saveViews([...settings.views.filter((v) => v.name !== name), { name, ...currentSetup() }], name);
  } else if (value === 'update' && active) {
    saveViews(settings.views.map((v) => (v === active ? { name: v.name, ...currentSetup() } : v)), active.name);
  } else if (value === 'rename' && active) {
    const name = askViewName('New name:', active.name, active);
    if (name) saveViews(settings.views.filter((v) => v.name !== name || v === active).map((v) => (v === active ? { ...v, name } : v)), name);
  } else if (value === 'delete' && active) {
    if (confirm(`Delete the view "${active.name}"? The board stays as it is.`)) saveViews(settings.views.filter((v) => v !== active), '');
  } else if (value === 'link') {
    copyBoardLink();
  }
});

// ---- help (README) ---------------------------------------------------------

const help = { dialog: $('#help'), body: $('#help-body'), toc: $('#help-toc'), doc: '', docs: new Map() };

// doc is README.md (the guide) or CHANGELOG.md (what's new). Each is fetched
// once per page load.
async function openHelp(doc = 'README.md') {
  if (!help.dialog.open) help.dialog.showModal();
  for (const b of help.dialog.querySelectorAll('[data-doc]')) {
    b.classList.toggle('active', b.dataset.doc === doc);
    b.setAttribute('aria-pressed', String(b.dataset.doc === doc));
  }
  if (help.doc === doc) return;
  help.doc = doc;
  help.body.replaceChildren(el('p', { class: 'muted' }, 'Loading…'));
  help.toc.replaceChildren();
  try {
    if (!help.docs.has(doc)) {
      const res = await fetch(doc, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      help.docs.set(doc, await res.text());
    }
    if (help.doc !== doc) return; // switched again while loading
    help.body.replaceChildren(...renderMarkdown(help.docs.get(doc)));
    help.toc.replaceChildren(...[...help.body.querySelectorAll('h2')].map((h) =>
      el('a', { href: `#${h.id}` }, h.textContent)));
    help.body.scrollTop = 0;
  } catch (err) {
    if (help.doc !== doc) return;
    help.doc = '';
    help.body.replaceChildren(el('p', { class: 'error' },
      `${doc} could not be loaded (${err.message}). When running locally, start the dashboard with serve.bat.`));
  }
}

// In-page links scroll inside the dialog; letting them change location.hash
// would change the tab or open item underneath.
help.dialog.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  e.preventDefault();
  help.body.querySelector(`[id="${CSS.escape(a.getAttribute('href').slice(1))}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('#close-help').addEventListener('click', () => help.dialog.close());
$('#open-help').addEventListener('click', () => openHelp());
help.dialog.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-doc]');
  if (btn) openHelp(btn.dataset.doc);
});
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if (e.key === '?' && !typing && !document.querySelector('dialog[open]')) openHelp();
});

// ---- statuses reference ----------------------------------------------------

const legend = { dialog: $('#legend'), body: $('#legend-body') };
$('#open-legend').addEventListener('click', () => {
  const customLayout = JSON.stringify(settings.layout) !== JSON.stringify(DEFAULT_LAYOUT);
  legend.body.replaceChildren(...renderLegend({ customLayout }));
  legend.dialog.showModal();
  legend.body.scrollTop = 0;
});
$('#close-legend').addEventListener('click', () => legend.dialog.close());

// ---- version and update check ----------------------------------------------
// Deployed pages poll version.json (written by the Pages workflow). When it
// names another commit than the running code, offer a reload. Locally there is
// no version.json and no build info, so nothing is checked.

const UPDATE_CHECK_MINUTES = 15;
const update = { banner: $('#update-banner'), text: $('#update-text'), dismissed: '', lastCheck: 0 };

function renderVersion() {
  const label = $('#app-version');
  label.textContent = `v${VERSION}`;
  const built = BUILD.built ? new Date(BUILD.built).toLocaleString() : '';
  label.title = BUILD.commit
    ? `Version ${VERSION}, commit ${BUILD.commit}, deployed ${built}. Click to see what's new.`
    : `Version ${VERSION} (local copy). Click to see what's new.`;
  label.setAttribute('aria-label', `Version ${VERSION}: what's new`);
}

async function checkForUpdate() {
  if (!BUILD.commit || Date.now() - update.lastCheck < 60_000) return;
  update.lastCheck = Date.now();
  let latest;
  try {
    const res = await fetch('version.json', { cache: 'no-store' });
    if (!res.ok) return;
    latest = await res.json();
  } catch {
    return; // offline or blocked: try again next time
  }
  if (!latest?.commit || latest.commit === BUILD.commit) return;
  const key = `${latest.version}@${latest.commit}`;
  if (update.dismissed === key) return;
  update.banner.dataset.key = key;
  update.text.textContent = latest.version === VERSION
    ? `A newer build of version ${VERSION} is available.`
    : `Version ${latest.version} is available (you have ${VERSION}).`;
  update.banner.hidden = false;
}

$('#app-version').addEventListener('click', () => openHelp('CHANGELOG.md'));
$('#update-reload').addEventListener('click', () => location.reload());
$('#update-notes').addEventListener('click', () => {
  help.docs.delete('CHANGELOG.md'); // the cached copy is the old one
  if (help.doc === 'CHANGELOG.md') help.doc = '';
  openHelp('CHANGELOG.md');
});
$('#update-dismiss').addEventListener('click', () => {
  update.dismissed = update.banner.dataset.key;
  update.banner.hidden = true;
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
setInterval(() => { if (!document.hidden) checkForUpdate(); }, UPDATE_CHECK_MINUTES * 60_000);

// ---- wiring ----------------------------------------------------------------

els.openSettings.addEventListener('click', openSettings);
els.refresh.addEventListener('click', () => load());
els.filter.addEventListener('input', render);

if (demo && !settings.organization) {
  settings = { ...settings, organization: 'contoso', project: 'Demo', tag: 'release-42' };
}
els.filter.value = new URLSearchParams(location.search).get('q') ?? activeView()?.filter ?? '';
history.replaceState({ ...parseRoute(), filter: els.filter.value, pushed: false }, '');
renderVersion();
updateScope();
scheduleRefresh();
setView(view);
load();

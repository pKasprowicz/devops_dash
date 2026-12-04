import { fetchTaggedItems, updateWorkItem, fetchItemActivity } from './ado.js';
import { classify, validateLayout, planMove, planBadgeToggle, DEFAULT_LAYOUT, OTHER_COLUMN } from './board.js';
import { el, initials, relativeTime, isBug, typeBadge } from './dom.js';
import { renderTimeline, sinceDate, DEFAULT_TIMELINE_PREFS } from './timeline.js';
import { renderMarkdown } from './markdown.js';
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

const ACTIVITY_CONCURRENCY = 6;
let view = location.hash === '#timeline' ? 'timeline' : 'board';
const activityCache = new Map(); // item id -> { rev, since, events }
let activityStatus = { loading: false, done: 0, total: 0, failed: 0, error: '' };
let activityRun = 0; // bumps on each load so a stale run stops writing

// ---- rendering -------------------------------------------------------------

function matchesFilter(item, query) {
  if (!query) return true;
  const q = query.toLowerCase().replace(/^#/, '');
  return String(item.id) === q
    || item.title.toLowerCase().includes(q)
    || item.assignee.toLowerCase().includes(q)
    || item.state.toLowerCase().includes(q)
    || item.type.toLowerCase() === q
    || item.tags.some((t) => t.toLowerCase().includes(q));
}

function renderCard(item, layout) {
  const statusTags = new Set([
    settings.tag,
    ...layout.columns.flatMap((c) => c.tags || []),
    ...(layout.badges || []).map((b) => b.tag),
  ].map((t) => t.toLowerCase()));
  const otherTags = item.tags.filter((t) => !statusTags.has(t.toLowerCase()));

  const isSaving = saving.has(item.id);
  return el('article', {
    class: ['card', isBug(item) && 'bug', isSaving && 'saving'].filter(Boolean).join(' '),
    'data-id': item.id,
    draggable: settings.editable && !isSaving ? 'true' : null,
    'aria-busy': isSaving ? 'true' : null,
  },
    el('div', { class: 'card-head' },
      el('a', { href: item.url, target: '_blank', rel: 'noopener', class: 'card-id' }, `#${item.id}`),
      typeBadge(item),
      item.byTag ? el('span', { class: 'state', title: 'Azure DevOps state' }, item.state) : null,
      item.priority ? el('span', { class: 'prio', title: 'Priority' }, `P${item.priority}`) : null,
      settings.editable
        ? el('button', { type: 'button', class: 'card-menu-btn', 'data-menu': item.id, 'aria-label': `Change status of #${item.id}`, 'aria-haspopup': 'menu', disabled: isSaving }, '⋯')
        : null,
    ),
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

function renderStats(result, visibleCount) {
  const total = visibleCount;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  const tiles = [
    el('div', { class: 'tile total' },
      el('span', { class: 'tile-label' }, items.length === total ? 'Total' : `Shown (of ${items.length})`),
      el('span', { class: 'tile-value' }, total)),
    bugTile(result),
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

  els.stats.replaceChildren(el('div', { class: 'tiles' }, tiles), total ? bar : null);
}

function isOpen(item) {
  const finalStates = new Set((settings.layout.finalStates || []).map((s) => s.toLowerCase()));
  return !finalStates.has(item.state.toLowerCase());
}

function render() {
  const layout = settings.layout;
  const query = els.filter.value.trim();
  const visible = items.filter((i) => matchesFilter(i, query));
  const result = classify(visible, layout);
  closeMenu();
  columnsById = new Map(result.columns.map((c) => [c.id, c]));
  placement = new Map(result.columns.flatMap((c) => c.items.map((i) => [i.id, c.id])));

  if (view === 'timeline') {
    renderTimelineView(query);
    return;
  }

  renderStats(result, visible.length);
  els.board.classList.toggle('editable', Boolean(settings.editable));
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
  document.title = settings.tag ? `${settings.tag} · Tag Board` : 'Tag Board';
}

// ---- loading ---------------------------------------------------------------

async function load({ force = false } = {}) {
  if (loading) {
    reloadQueued ||= force;
    return;
  }
  if (!demo && !isComplete(settings)) {
    showMessage('Open Settings to enter your organization (or instance URL), project, tag and a Personal Access Token.');
    openSettings();
    return;
  }
  loading = true;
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
        pat: settings.pat,
      });
    }
    showMessage(items.length ? '' : `No work items tagged "${settings.tag}" were found.`);
    els.updated.textContent = `Updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    render();
    if (view === 'timeline') loadActivity();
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
  const queue = [...todo];
  const worker = async () => {
    while (queue.length && run === activityRun) {
      const item = queue.shift();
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
        if (run === activityRun) activityCache.set(item.id, { rev: item.rev, since, events });
      } catch (err) {
        activityStatus.failed += 1;
        activityStatus.error = err.message;
      }
      activityStatus.done += 1;
      if (view === 'timeline' && run === activityRun) {
        const notice = els.timeline.querySelector('.timeline-notice');
        if (notice && activityStatus.loading) notice.textContent = `Loading activity… ${activityStatus.done} of ${activityStatus.total} items`;
      }
    }
  };
  await Promise.all(Array.from({ length: ACTIVITY_CONCURRENCY }, worker));
  if (run !== activityRun) return;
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
  render();
  if (view === 'timeline' && items.length && !activityStatus.loading) loadActivity();
}

els.tabs.addEventListener('click', (e) => {
  const tab = e.target.closest('[role="tab"]');
  if (!tab) return;
  history.replaceState(null, '', tab.dataset.view === 'timeline' ? '#timeline' : location.pathname + location.search);
  setView(tab.dataset.view);
});
els.tabs.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const next = els.tabs.querySelector(`[role="tab"]:not([aria-selected="true"])`);
  next?.focus();
  next?.click();
});
window.addEventListener('hashchange', () => setView(location.hash === '#timeline' ? 'timeline' : 'board'));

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
      ? { ...before, ...changes, rev: before.rev + 1, changed: new Date().toISOString() }
      : await updateWorkItem({
          baseUrl: baseUrl(settings),
          apiVersion: settings.apiVersion || DEFAULT_API_VERSION,
          project: settings.project,
          pat: settings.pat,
          item: before,
          changes,
        });
    replace(updated);
    showMessage('');
  } catch (err) {
    replace(before);
    showMessage(`#${id} was not updated: ${err.message}`, 'error');
  } finally {
    saving.delete(id);
    render();
  }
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
  const col = e.target.closest('.column');
  if (dragId === null || !col || col.dataset.col === OTHER_COLUMN.id || col.dataset.col === placement.get(dragId)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  els.board.querySelectorAll('.drop-target').forEach((n) => n !== col && n.classList.remove('drop-target'));
  col.classList.add('drop-target');
});

els.board.addEventListener('dragleave', (e) => {
  const col = e.target.closest('.column');
  if (col && !col.contains(e.relatedTarget)) col.classList.remove('drop-target');
});

els.board.addEventListener('drop', (e) => {
  const col = e.target.closest('.column');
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
  const moveTargets = [...columnsById.values()].filter((c) => c.id !== OTHER_COLUMN.id);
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
  activityCache.clear(); // may now point at another organization or project
  els.dialog.close();
  updateScope();
  scheduleRefresh();
  load({ force: true });
});

$('#cancel-settings').addEventListener('click', () => els.dialog.close());
$('#reset-layout').addEventListener('click', () => {
  els.form.elements.layout.value = JSON.stringify(DEFAULT_LAYOUT, null, 2);
});

// ---- help (README) ---------------------------------------------------------

const help = { dialog: $('#help'), body: $('#help-body'), toc: $('#help-toc'), loaded: false };

async function openHelp() {
  if (!help.dialog.open) help.dialog.showModal();
  if (help.loaded) return;
  help.body.replaceChildren(el('p', { class: 'muted' }, 'Loading…'));
  try {
    const res = await fetch('README.md', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    help.body.replaceChildren(...renderMarkdown(await res.text()));
    help.toc.replaceChildren(...[...help.body.querySelectorAll('h2')].map((h) =>
      el('a', { href: `#${h.id}` }, h.textContent)));
    help.loaded = true;
  } catch (err) {
    help.body.replaceChildren(el('p', { class: 'error' },
      `The README could not be loaded (${err.message}). When running locally, start the dashboard with serve.bat.`));
  }
}

// In-page links scroll inside the dialog; letting them change location.hash
// would switch the Board/Timeline tab underneath.
help.dialog.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  e.preventDefault();
  help.body.querySelector(`[id="${CSS.escape(a.getAttribute('href').slice(1))}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('#close-help').addEventListener('click', () => help.dialog.close());
$('#open-help').addEventListener('click', openHelp);
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if (e.key === '?' && !typing && !document.querySelector('dialog[open]')) openHelp();
});

// ---- wiring ----------------------------------------------------------------

els.openSettings.addEventListener('click', openSettings);
els.refresh.addEventListener('click', () => load());
els.filter.addEventListener('input', render);

if (demo && !settings.organization) {
  settings = { ...settings, organization: 'contoso', project: 'Demo', tag: 'release-42' };
}
updateScope();
scheduleRefresh();
setView(view);
load();

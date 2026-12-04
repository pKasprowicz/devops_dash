import { fetchTaggedItems } from './ado.js';
import { classify, validateLayout, DEFAULT_LAYOUT } from './board.js';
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
};

const demo = new URLSearchParams(location.search).has('demo');
let settings = loadSettings();
let items = [];
let loading = false;
let reloadQueued = false; // settings changed mid-load: load again when done
let refreshTimer = null;

// ---- rendering -------------------------------------------------------------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c !== null && c !== undefined && c !== false) node.append(c);
  }
  return node;
}

function matchesFilter(item, query) {
  if (!query) return true;
  const q = query.toLowerCase().replace(/^#/, '');
  return String(item.id) === q
    || item.title.toLowerCase().includes(q)
    || item.assignee.toLowerCase().includes(q)
    || item.state.toLowerCase().includes(q)
    || item.tags.some((t) => t.toLowerCase().includes(q));
}

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

function relativeTime(iso) {
  if (!iso) return '';
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function renderCard(item, layout) {
  const statusTags = new Set([
    settings.tag,
    ...layout.columns.flatMap((c) => c.tags || []),
    ...(layout.badges || []).map((b) => b.tag),
  ].map((t) => t.toLowerCase()));
  const otherTags = item.tags.filter((t) => !statusTags.has(t.toLowerCase()));

  return el('article', { class: 'card' },
    el('div', { class: 'card-head' },
      el('a', { href: item.url, target: '_blank', rel: 'noopener', class: 'card-id' }, `#${item.id}`),
      item.type && item.type !== 'Task' ? el('span', { class: 'type' }, item.type) : null,
      item.byTag ? el('span', { class: 'state', title: 'Azure DevOps state' }, item.state) : null,
      item.priority ? el('span', { class: 'prio', title: 'Priority' }, `P${item.priority}`) : null,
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

function renderStats(result, visibleCount) {
  const total = visibleCount;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  const tiles = [
    el('div', { class: 'tile total' },
      el('span', { class: 'tile-label' }, items.length === total ? 'Total' : `Shown (of ${items.length})`),
      el('span', { class: 'tile-value' }, total)),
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

function render() {
  const layout = settings.layout;
  const query = els.filter.value.trim();
  const visible = items.filter((i) => matchesFilter(i, query));
  const result = classify(visible, layout);

  renderStats(result, visible.length);
  els.board.replaceChildren(...result.columns.map((c) =>
    el('section', { class: 'column', style: `--c:${c.color || '#888'}` },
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
  els.dialog.close();
  updateScope();
  scheduleRefresh();
  load({ force: true });
});

$('#cancel-settings').addEventListener('click', () => els.dialog.close());
$('#reset-layout').addEventListener('click', () => {
  els.form.elements.layout.value = JSON.stringify(DEFAULT_LAYOUT, null, 2);
});

// ---- wiring ----------------------------------------------------------------

els.openSettings.addEventListener('click', openSettings);
els.refresh.addEventListener('click', load);
els.filter.addEventListener('input', render);

if (demo && !settings.organization) {
  settings = { ...settings, organization: 'contoso', project: 'Demo', tag: 'release-42' };
}
updateScope();
scheduleRefresh();
load();

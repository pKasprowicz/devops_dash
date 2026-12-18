// Persists settings in browser storage. The PAT lives in localStorage only when
// the user opts in; otherwise in sessionStorage. Storage may be unavailable
// (private mode, blocked site data), so every access is guarded.

import { DEFAULT_LAYOUT, validateLayout, migrateLayout, migrateReviewColumn } from './board.js';
import { DEFAULT_TIMELINE_PREFS } from './timeline.js';

const SETTINGS_KEY = 'tagboard.settings';
const PAT_KEY = 'tagboard.pat';
const PAT_ORIGIN_KEY = 'tagboard.pat.origin'; // where the stored token may be sent

export const DEFAULT_API_VERSION = '7.1';

// Bumped when saved settings need a one-time migration (see migrate()).
const SCHEMA = 3;

const DEFAULTS = {
  organization: '',
  instanceUrl: '',
  apiVersion: DEFAULT_API_VERSION,
  project: '',
  tag: '',
  workItemTypes: ['Task'],
  refreshMinutes: 0,
  rememberPat: false,
  editable: false,
  layout: DEFAULT_LAYOUT,
  timeline: DEFAULT_TIMELINE_PREFS,
  progress: { days: 28 },
  lanes: 'none', // swimlanes: none | assignee | priority | parent | type
  views: [], // saved views: { name, project, tag, workItemTypes, layout, filter }
  activeView: '',
};

function read(storage, key) {
  try { return storage.getItem(key); } catch { return null; }
}
function write(storage, key, value) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch { /* storage unavailable */ }
}

// Migrations run once; the result is written back so later choices stick.
// Schema 2 (version 2.0): the board follows Tasks with To Do, In Progress and
// Done. Old default types and old-process layouts (also in saved views) are
// moved over. Schema 3 (version 3.0): an In-Review tag column becomes the pull
// request column. `migrated` is the notice to show once, or ''.
const NOTICE_V2 = 'The board now follows Tasks: To Do, In Progress and Done, with Blocked from a tag and In Review from pull requests. Your saved layout and views were updated; your badges were kept.';
const NOTICE_V3 = 'In Review now follows pull requests instead of the In-Review tag: an assigned In Progress item with a published, unmerged pull request is In Review. Your saved layout and views were updated. Reading pull requests needs a PAT with the "Code: Read" scope.';

function migrate(saved) {
  const from = saved.schema || 1;
  if (!Object.keys(saved).length || from >= SCHEMA) return { saved, migrated: '' };
  let v2 = false;
  let v3 = false;
  const types = (list) => {
    if (from < 2 && Array.isArray(list) && list.length === 2 && list.includes('Task') && list.includes('Bug')) {
      v2 = true;
      return ['Task'];
    }
    return list;
  };
  const layout = (value) => {
    if (!value || validateLayout(value)) return value;
    let next = value;
    if (from < 2) {
      const result = migrateLayout(next);
      v2 ||= result.migrated;
      next = result.layout;
    }
    const review = migrateReviewColumn(next);
    v3 ||= review.migrated;
    return review.layout;
  };
  const next = {
    ...saved,
    schema: SCHEMA,
    workItemTypes: types(saved.workItemTypes),
    layout: layout(saved.layout),
    views: Array.isArray(saved.views)
      ? saved.views.map((v) => (v && typeof v === 'object' ? { ...v, workItemTypes: types(v.workItemTypes), layout: layout(v.layout) } : v))
      : saved.views,
  };
  write(localStorage, SETTINGS_KEY, JSON.stringify(next));
  return { saved: next, migrated: v2 ? NOTICE_V2 : v3 ? NOTICE_V3 : '' };
}

export function loadSettings() {
  let stored = {};
  try { stored = JSON.parse(read(localStorage, SETTINGS_KEY) || '{}'); } catch { /* corrupt */ }
  const { saved, migrated } = migrate(stored);
  const settings = { ...DEFAULTS, ...saved, schema: SCHEMA, migrated };
  if (validateLayout(settings.layout)) settings.layout = DEFAULT_LAYOUT;
  settings.views = Array.isArray(settings.views)
    ? settings.views.filter((v) => v && typeof v.name === 'string' && v.name && !validateLayout(v.layout))
    : [];
  if (!settings.views.some((v) => v.name === settings.activeView)) settings.activeView = '';
  settings.timeline = {
    ...DEFAULT_TIMELINE_PREFS,
    ...settings.timeline,
    kinds: { ...DEFAULT_TIMELINE_PREFS.kinds, ...settings.timeline?.kinds },
  };

  const savedOrigin = originOf(settings);

  // ?org=|url=, &project=, &tag= (and &q= for the filter, read by app.js) make
  // a board link shareable, never the token.
  const params = new URLSearchParams(location.search);
  if (params.get('org')) settings.organization = params.get('org');
  if (params.get('url') && !validateInstanceUrl(params.get('url'))) settings.instanceUrl = params.get('url');
  if (params.get('project')) settings.project = params.get('project');
  if (params.get('tag')) settings.tag = params.get('tag');

  // The stored token only goes to the server it was entered for. A link that
  // points elsewhere must not send it there: anyone can craft such a link.
  // Tokens saved before the origin was recorded belong to the saved settings.
  const pat = read(sessionStorage, PAT_KEY) || read(localStorage, PAT_KEY) || '';
  let patOrigin = read(localStorage, PAT_ORIGIN_KEY);
  if (pat && !patOrigin && savedOrigin) {
    patOrigin = savedOrigin;
    write(localStorage, PAT_ORIGIN_KEY, patOrigin); // before a link's server can be saved over it
  }
  const origin = originOf(settings);
  if (pat && patOrigin !== origin) {
    settings.pat = '';
    settings.patWithheld = { tokenFor: patOrigin, link: origin };
  } else {
    settings.pat = pat;
  }
  return settings;
}

function originOf(settings) {
  try { return new URL(baseUrl(settings)).origin; } catch { return ''; }
}

export function saveSettings(settings) {
  const { pat, migrated, patWithheld, ...rest } = settings;
  write(localStorage, SETTINGS_KEY, JSON.stringify(rest));
  // A token withheld from a link's server stays stored, bound to its own server.
  if (!pat && patWithheld) return;
  write(sessionStorage, PAT_KEY, settings.rememberPat ? null : pat || null);
  write(localStorage, PAT_KEY, settings.rememberPat ? pat || null : null);
  write(localStorage, PAT_ORIGIN_KEY, pat ? originOf(settings) || null : null);
}

// A custom instance URL (Azure DevOps Server collection, legacy
// *.visualstudio.com, or a proxy) replaces https://dev.azure.com/{organization}.
export function baseUrl(settings) {
  if (settings.instanceUrl) return settings.instanceUrl.trim().replace(/\/+$/, '');
  return `https://dev.azure.com/${encodeURIComponent(settings.organization)}`;
}

// Returns an error message for an unusable instance URL, or null.
export function validateInstanceUrl(value) {
  if (!value) return null;
  let url;
  try { url = new URL(value); } catch { return 'Instance URL must be a full URL, e.g. https://devops.example.com/tfs/DefaultCollection.'; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Instance URL must start with https://.';
  if (url.protocol === 'http:' && location.protocol === 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    return 'This page is served over HTTPS, so the browser will block an http:// instance URL. Use https://.';
  }
  if (url.search || url.hash) return 'Instance URL must not contain ? or #.';
  return null;
}

export function isComplete(settings) {
  return Boolean((settings.organization || settings.instanceUrl) && settings.project && settings.tag && settings.pat);
}

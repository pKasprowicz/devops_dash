// Persists settings in browser storage. The PAT lives in localStorage only when
// the user opts in; otherwise in sessionStorage. Storage may be unavailable
// (private mode, blocked site data), so every access is guarded.

import { DEFAULT_LAYOUT, validateLayout, migrateLayout } from './board.js';
import { DEFAULT_TIMELINE_PREFS } from './timeline.js';

const SETTINGS_KEY = 'tagboard.settings';
const PAT_KEY = 'tagboard.pat';

export const DEFAULT_API_VERSION = '7.1';

// Bumped when saved settings need a one-time migration (see migrate()).
const SCHEMA = 2;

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
  lanes: 'none', // swimlanes: none | assignee | priority | type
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

// Schema 2 (version 2.0): the board follows Tasks with To Do, In Progress and
// Done. Old default types and old-process layouts (also in saved views) are
// moved over once; the result is written back so later choices stick.
function migrate(saved) {
  if (!Object.keys(saved).length || (saved.schema || 1) >= SCHEMA) return { saved, migrated: false };
  let migrated = false;
  const types = (list) => {
    if (Array.isArray(list) && list.length === 2 && list.includes('Task') && list.includes('Bug')) {
      migrated = true;
      return ['Task'];
    }
    return list;
  };
  const layout = (value) => {
    if (!value || validateLayout(value)) return value;
    const result = migrateLayout(value);
    migrated ||= result.migrated;
    return result.layout;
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
  return { saved: next, migrated };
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

  // ?org=|url=, &project=, &tag= (and &q= for the filter, read by app.js) make
  // a board link shareable, never the token.
  const params = new URLSearchParams(location.search);
  if (params.get('org')) settings.organization = params.get('org');
  if (params.get('url')) settings.instanceUrl = params.get('url');
  if (params.get('project')) settings.project = params.get('project');
  if (params.get('tag')) settings.tag = params.get('tag');

  settings.pat = read(sessionStorage, PAT_KEY) || read(localStorage, PAT_KEY) || '';
  return settings;
}

export function saveSettings(settings) {
  const { pat, migrated, ...rest } = settings;
  write(localStorage, SETTINGS_KEY, JSON.stringify(rest));
  write(sessionStorage, PAT_KEY, settings.rememberPat ? null : pat || null);
  write(localStorage, PAT_KEY, settings.rememberPat ? pat || null : null);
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

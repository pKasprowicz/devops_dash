// Board layout defaults and the rules that place a work item into a column.
//
// A column matches either by state (`states`) or by tag (`tags`). Tag columns win
// over state columns, so a "Blocked" tag pulls a Committed item into Blocked, except
// when the item is in one of `finalStates` (a done item stays done).
// `badges` never move a card; they add a label and get their own counter.
// A tag column's optional `state` is applied when a card in a final state is
// moved into it (dragging a Done item to Blocked reopens it as Committed).
// A column's optional `warnDays` marks cards that stay in it that long as stuck.

export const DEFAULT_LAYOUT = {
  excludeStates: ['Removed'],
  finalStates: ['Done'],
  columns: [
    { id: 'new', title: 'New', states: ['New'], color: '#6b7a90' },
    { id: 'approved', title: 'Approved', states: ['Approved'], color: '#0f8b8d' },
    { id: 'committed', title: 'Committed', states: ['Committed'], color: '#2f6fdb', warnDays: 7 },
    { id: 'blocked', title: 'Blocked', tags: ['Blocked'], state: 'Committed', color: '#d23b3b', warnDays: 3 },
    { id: 'review', title: 'In Review', tags: ['In-Review'], state: 'Committed', color: '#c27c0e', warnDays: 3 },
    { id: 'resolved', title: 'Resolved', states: ['Resolved'], color: '#7a8f2e', warnDays: 5 },
    { id: 'done', title: 'Done', states: ['Done'], color: '#2e9b5f' },
  ],
  badges: [
    { tag: 'On-Hold', label: 'On hold', color: '#8a6fd1' },
    { tag: 'Urgent', label: 'Urgent', color: '#d2551e' },
  ],
};

export const OTHER_COLUMN = { id: '__other', title: 'Other', color: '#8a8f98' };

export function validateLayout(layout) {
  if (!layout || typeof layout !== 'object') return 'Layout must be a JSON object.';
  if (!Array.isArray(layout.columns) || !layout.columns.length) return '"columns" must be a non-empty array.';
  const ids = new Set();
  for (const [i, c] of layout.columns.entries()) {
    if (!c.id || !c.title) return `Column ${i + 1} needs an "id" and a "title".`;
    if (ids.has(c.id)) return `Duplicate column id "${c.id}".`;
    ids.add(c.id);
    const hasStates = Array.isArray(c.states) && c.states.length;
    const hasTags = Array.isArray(c.tags) && c.tags.length;
    if (!hasStates && !hasTags) return `Column "${c.title}" needs a "states" or "tags" array.`;
    if (c.state !== undefined && typeof c.state !== 'string') return `Column "${c.title}": "state" must be a string.`;
    if (c.warnDays !== undefined && !(typeof c.warnDays === 'number' && c.warnDays > 0)) {
      return `Column "${c.title}": "warnDays" must be a positive number of days.`;
    }
  }
  for (const key of ['excludeStates', 'finalStates', 'badges']) {
    if (layout[key] !== undefined && !Array.isArray(layout[key])) return `"${key}" must be an array.`;
  }
  for (const [i, b] of (layout.badges || []).entries()) {
    if (!b.tag) return `Badge ${i + 1} needs a "tag".`;
  }
  return null;
}

const lc = (s) => String(s).toLowerCase();

// Returns columns in display order (plus "Other" when something matched nothing),
// each with its items, and a count per badge.
export function classify(items, layout) {
  const finalStates = new Set((layout.finalStates || []).map(lc));
  const tagColumns = layout.columns.filter((c) => c.tags?.length);
  const badges = layout.badges || [];
  const buckets = new Map(layout.columns.map((c) => [c.id, []]));
  const other = [];
  const badgeCounts = new Map(badges.map((b) => [b.tag, 0]));

  for (const item of items) {
    const tags = new Set(item.tags.map(lc));
    let column = null;
    if (!finalStates.has(lc(item.state))) {
      column = tagColumns.find((c) => c.tags.some((t) => tags.has(lc(t))));
    }
    column ??= layout.columns.find((c) => c.states?.some((s) => lc(s) === lc(item.state)));

    const itemBadges = badges.filter((b) => tags.has(lc(b.tag)));
    for (const b of itemBadges) badgeCounts.set(b.tag, badgeCounts.get(b.tag) + 1);

    const placed = { ...item, badges: itemBadges, byTag: Boolean(column?.tags?.length) };
    (column ? buckets.get(column.id) : other).push(placed);
  }

  const columns = layout.columns.map((c) => ({ ...c, items: buckets.get(c.id) }));
  if (other.length) columns.push({ ...OTHER_COLUMN, items: other });
  return { columns, badges: badges.map((b) => ({ ...b, count: badgeCounts.get(b.tag) })) };
}

// ---- editing ---------------------------------------------------------------
// These return the { state?, tags? } changes that make an item land where the
// user put it, or null when nothing would change. They throw when a move is
// impossible under the layout.

function changesFor(item, state, tags) {
  const changes = {};
  if (state !== item.state) changes.state = state;
  const key = (list) => list.map(lc).sort().join(';');
  if (key(tags) !== key(item.tags)) changes.tags = tags;
  return Object.keys(changes).length ? changes : null;
}

// Status tags are exclusive: moving a card clears the tags of every tag column,
// then adds the target column's tag (if it is a tag column).
export function planMove(item, column, layout) {
  if (column.id === OTHER_COLUMN.id) throw new Error('Items cannot be moved to "Other".');
  const statusTags = new Set(layout.columns.flatMap((c) => c.tags || []).map(lc));
  const finalStates = new Set((layout.finalStates || []).map(lc));
  const tags = item.tags.filter((t) => !statusTags.has(lc(t)));
  let state = item.state;

  if (column.tags?.length) {
    tags.push(column.tags[0]);
    if (finalStates.has(lc(state))) {
      if (!column.state) {
        throw new Error(`A ${state} item can't be moved to "${column.title}". Add a "state" to that column in the layout to reopen it.`);
      }
      state = column.state;
    }
  } else if (!column.states.some((s) => lc(s) === lc(state))) {
    state = column.states[0];
  }
  return changesFor(item, state, tags);
}

export function planBadgeToggle(item, badge) {
  const has = item.tags.some((t) => lc(t) === lc(badge.tag));
  const tags = has ? item.tags.filter((t) => lc(t) !== lc(badge.tag)) : [...item.tags, badge.tag];
  return changesFor(item, item.state, tags);
}

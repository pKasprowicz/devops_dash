// Board layout defaults and the rules that place a work item into a column.
//
// A column matches either by state (`states`) or by tag (`tags`). Tag columns win
// over state columns, so a "Blocked" tag pulls an Active task into Blocked, except
// when the item is in one of `finalStates` (a closed task stays closed).
// `badges` never move a card; they add a label and get their own counter.

export const DEFAULT_LAYOUT = {
  excludeStates: ['Removed'],
  finalStates: ['Closed'],
  columns: [
    { id: 'new', title: 'New', states: ['New'], color: '#6b7a90' },
    { id: 'active', title: 'Active', states: ['Active'], color: '#2f6fdb' },
    { id: 'blocked', title: 'Blocked', tags: ['Blocked'], color: '#d23b3b' },
    { id: 'review', title: 'In Review', tags: ['In-Review'], color: '#c27c0e' },
    { id: 'closed', title: 'Closed', states: ['Closed'], color: '#2e9b5f' },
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

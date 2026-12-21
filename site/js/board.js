// Board layout defaults and the rules that place a work item into a column.
//
// A column matches either by state (`states`) or by tag (`tags`). Tag columns win
// over state columns, so a "Blocked" tag pulls an In Progress item into Blocked, except
// when the item is in one of `finalStates` (a done item stays done).
// `badges` never move a card; they add a label and get their own counter.
// A tag column's optional `state` is applied when a card in a final state is
// moved into it (dragging a Done item to Blocked reopens it as In Progress).
// A column's optional `warnDays` marks cards that stay in it that many working
// days (weekends don't count) as stuck.

export const DEFAULT_LAYOUT = {
  excludeStates: ['Removed'],
  finalStates: ['Done'],
  columns: [
    { id: 'todo', title: 'To Do', states: ['To Do'], color: '#6b7a90' },
    { id: 'inprogress', title: 'In Progress', states: ['In Progress'], color: '#2f6fdb', warnDays: 5 },
    { id: 'blocked', title: 'Blocked', tags: ['Blocked'], state: 'In Progress', color: '#d23b3b', warnDays: 3 },
    { id: 'review', title: 'In Review', states: ['In Progress'], pullRequest: true, color: '#c27c0e', warnDays: 3 },
    { id: 'done', title: 'Done', states: ['Done'], color: '#2e9b5f' },
  ],
  badges: [
    { tag: 'On-Hold', label: 'On hold', color: '#8a6fd1' },
    { tag: 'Urgent', label: 'Urgent', color: '#d2551e' },
  ],
};

export const OTHER_COLUMN = { id: '__other', title: 'Other', color: '#8a8f98' };

// A pullRequest column holds items in its states that are assigned and have a
// linked pull request that is published (not a draft) and not yet completed or
// abandoned. Cards get there only through their pull requests.
export function openReviews(item) {
  return (item.pullRequests || []).filter((pr) => pr.status === 'active' && !pr.isDraft);
}
const inReview = (item, column) => Boolean(item.assignee)
  && column.states.some((s) => lc(s) === lc(item.state))
  && openReviews(item).length > 0;

// Version 3.0 replaced the In-Review tag column with the pull request rule. A
// saved column whose only tag is In-Review becomes a pullRequest column with
// the same title, colour and warnDays.
export function migrateReviewColumn(layout) {
  let migrated = false;
  const columns = layout.columns.map((c) => {
    if (c.tags?.length !== 1 || lc(c.tags[0]) !== 'in-review' || c.states?.length) return c;
    migrated = true;
    const { tags, state, ...rest } = c;
    return { ...rest, states: [state || 'In Progress'], pullRequest: true };
  });
  return { layout: migrated ? { ...layout, columns } : layout, migrated };
}

// Before 2.0 the default board followed New, Approved, Committed, Resolved and
// Done. A saved layout built on those states (and none of the Task states) is
// replaced by the current default; its badges are kept.
const OLD_STATES = ['new', 'approved', 'committed', 'resolved'];
const TASK_STATES = ['to do', 'in progress'];

export function migrateLayout(layout) {
  const states = layout.columns.flatMap((c) => c.states || []).map((s) => String(s).toLowerCase());
  const usesOld = states.some((s) => OLD_STATES.includes(s)) && !states.some((s) => TASK_STATES.includes(s));
  if (!usesOld) return { layout, migrated: false };
  return { layout: { ...DEFAULT_LAYOUT, badges: layout.badges ?? DEFAULT_LAYOUT.badges }, migrated: true };
}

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
    if (c.pullRequest !== undefined && typeof c.pullRequest !== 'boolean') return `Column "${c.title}": "pullRequest" must be true or false.`;
    if (c.pullRequest && !hasStates) return `Column "${c.title}": a "pullRequest" column needs a "states" array.`;
    if (c.pullRequest && hasTags) return `Column "${c.title}": a "pullRequest" column can't also have "tags".`;
    if (c.warnDays !== undefined && !(typeof c.warnDays === 'number' && c.warnDays > 0)) {
      return `Column "${c.title}": "warnDays" must be a positive number of working days.`;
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
  const reviewColumns = layout.columns.filter((c) => c.pullRequest);
  const stateColumns = layout.columns.filter((c) => !c.pullRequest);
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
    column ??= reviewColumns.find((c) => inReview(item, c));
    column ??= stateColumns.find((c) => c.states?.some((s) => lc(s) === lc(item.state)));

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
  if (column.pullRequest) {
    throw new Error(`Cards are in "${column.title}" while they have a published, unmerged pull request. Publish a pull request linked to the item instead.`);
  }
  const review = layout.columns.find((c) => c.pullRequest && inReview(item, c));
  if (review && !column.tags?.length && column.states?.some((s) => lc(s) === lc(item.state))) {
    const prs = openReviews(item).map((pr) => `!${pr.id}`).join(', ');
    throw new Error(`This card is in "${review.title}" because of pull request ${prs}. Complete or abandon it, or set it back to draft, to move the card back.`);
  }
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

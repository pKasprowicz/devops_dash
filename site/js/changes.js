// Change highlights: what happened to the board's items since you last looked.
//
// A snapshot (per organization/instance, project and tag) records each item's
// revision, column and comment count in localStorage. It is saved when you
// leave the page or click "Mark as seen"; the next visit compares against it.

const PREFIX = 'tagboard.seen.';
const MAX_SNAPSHOTS = 20; // other boards' snapshots beyond this are dropped

export function loadSnapshot(key) {
  try {
    const snap = JSON.parse(localStorage.getItem(PREFIX + key) || 'null');
    return snap && typeof snap.items === 'object' ? snap : null;
  } catch {
    return null;
  }
}

export function saveSnapshot(key, snap) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(snap));
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
    if (keys.length > MAX_SNAPSHOTS) {
      keys.map((k) => [k, JSON.parse(localStorage.getItem(k) || '{}').at || ''])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1])))
        .slice(0, keys.length - MAX_SNAPSHOTS)
        .forEach(([k]) => localStorage.removeItem(k));
    }
  } catch { /* storage full or blocked: highlights just won't persist */ }
}

// columnOf(item) -> { id, title } of the column it is shown in.
export function snapshotEntry(item, columnOf) {
  const col = columnOf(item);
  return { rev: item.rev, col: col?.id || '', colTitle: col?.title || '', comments: item.commentCount ?? null, title: item.title };
}

export function takeSnapshot(items, columnOf) {
  return { at: new Date().toISOString(), items: Object.fromEntries(items.map((i) => [i.id, snapshotEntry(i, columnOf)])) };
}

// Returns { byId: Map(id -> change), left: [{ id, title }], counts }.
// change: { isNew, moved, fromTitle, comments, updated }
export function diffSnapshot(snap, items, columnOf) {
  const byId = new Map();
  const counts = { new: 0, moved: 0, comments: 0, updated: 0, left: 0 };
  if (!snap) return { byId, left: [], counts };
  const present = new Set();
  for (const item of items) {
    present.add(String(item.id));
    const old = snap.items[item.id];
    if (!old) {
      byId.set(item.id, { isNew: true });
      counts.new += 1;
      continue;
    }
    if (old.rev === item.rev) continue;
    const col = columnOf(item);
    const moved = Boolean(old.col && col && old.col !== col.id);
    const comments = old.comments != null && item.commentCount != null ? Math.max(0, item.commentCount - old.comments) : 0;
    byId.set(item.id, { moved, fromTitle: old.colTitle, comments, updated: !moved && !comments });
    if (moved) counts.moved += 1;
    if (comments) counts.comments += 1;
    if (!moved && !comments) counts.updated += 1;
  }
  const left = Object.entries(snap.items)
    .filter(([id]) => !present.has(id))
    .map(([id, e]) => ({ id: Number(id), title: e.title || '' }));
  counts.left = left.length;
  return { byId, left, counts };
}

export function changeLabels(change) {
  if (!change) return [];
  if (change.isNew) return ['New here'];
  const labels = [];
  if (change.moved) labels.push(`Moved from ${change.fromTitle || 'another column'}`);
  if (change.comments) labels.push(`+${change.comments} comment${change.comments === 1 ? '' : 's'}`);
  if (change.updated) labels.push('Updated');
  return labels;
}

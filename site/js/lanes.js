// Swimlanes: rows that split the board by assignee, priority, parent or work item type.

import { isBug } from './dom.js';

export const LANE_MODES = [
  { id: 'none', label: 'None' },
  { id: 'assignee', label: 'Assignee' },
  { id: 'priority', label: 'Priority' },
  { id: 'parent', label: 'Parent' },
  { id: 'type', label: 'Type' },
];

// { key, label, rank }: lanes sort by rank, then label. "Nobody" lanes go last.
function laneOf(item, mode) {
  if (mode === 'assignee') {
    return item.assignee
      ? { key: `a:${item.assignee}`, label: item.assignee, rank: 0 }
      : { key: 'a:', label: 'Unassigned', rank: 1 };
  }
  if (mode === 'priority') {
    return item.priority != null && item.priority !== ''
      ? { key: `p:${item.priority}`, label: `Priority ${item.priority}`, rank: Number(item.priority) || 0 }
      : { key: 'p:', label: 'No priority', rank: Infinity };
  }
  if (mode === 'parent') {
    return item.parent
      ? { key: `r:${item.parent.id}`, label: `${item.parent.title} (#${item.parent.id})`, rank: 0 }
      : { key: 'r:', label: 'No parent', rank: 1 };
  }
  // Tasks under a Bug count as bugs here too.
  const type = isBug(item) ? 'Bug' : item.type || 'Unknown';
  return { key: `t:${type}`, label: type, rank: isBug(item) ? 0 : 1 };
}

// Splits classified columns into lanes:
// [{ key, label, count, cells: Map(column id -> items) }] in display order.
export function buildLanes(columns, mode) {
  const lanes = new Map();
  for (const column of columns) {
    for (const item of column.items) {
      const info = laneOf(item, mode);
      let lane = lanes.get(info.key);
      if (!lane) {
        lane = { ...info, count: 0, cells: new Map(columns.map((c) => [c.id, []])) };
        lanes.set(info.key, lane);
      }
      lane.cells.get(column.id).push(item);
      lane.count += 1;
    }
  }
  return [...lanes.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
}

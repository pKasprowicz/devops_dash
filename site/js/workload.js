// Workload tab: open items per person, split by board column, with bug and
// stuck counts. Clicking a person filters the board to their items.

import { el, initials, isBug } from './dom.js';

// A column of active work: a state column (no tags, no pull request rule)
// holding the In Progress state. Blocked and In Review cards don't count.
export const isActiveColumn = (c) =>
  !c.tags?.length && !c.pullRequest && (c.states || []).some((s) => /^in progress$/i.test(s));

// Per-person open item counts. columns: classified columns (already
// filtered); items in final states are left out. Returns the open columns and
// rows sorted most loaded first, Unassigned last.
export function workloadData(columns, finalStates, isStuck) {
  const final = new Set(finalStates.map((s) => s.toLowerCase()));
  const open = columns
    .map((c) => ({ ...c, items: c.items.filter((i) => !final.has(i.state.toLowerCase())) }))
    .filter((c) => c.items.length || !(c.states || []).every((s) => final.has(s.toLowerCase())));

  const people = new Map();
  for (const column of open) {
    for (const item of column.items) {
      const name = item.assignee || '';
      let p = people.get(name);
      if (!p) {
        p = { name, total: 0, bugs: 0, stuck: 0, active: [], byColumn: new Map() };
        people.set(name, p);
      }
      p.total += 1;
      if (isBug(item)) p.bugs += 1;
      if (isStuck(item)) p.stuck += 1;
      if (name && isActiveColumn(column)) p.active.push(item);
      p.byColumn.set(column.id, (p.byColumn.get(column.id) || 0) + 1);
    }
  }
  const rows = [...people.values()].sort((a, b) =>
    (a.name === '') - (b.name === '') || b.total - a.total || a.name.localeCompare(b.name));
  for (const p of people.values()) p.multitasking = p.active.length > 1;
  return { open, rows, people };
}

export function renderWorkload(root, { columns, finalStates, isStuck, onPick, filtered }) {
  const { open, rows, people } = workloadData(columns, finalStates, isStuck);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const assigned = rows.filter((r) => r.name);
  const openTotal = rows.reduce((n, r) => n + r.total, 0);
  const average = assigned.length ? assigned.reduce((n, r) => n + r.total, 0) / assigned.length : 0;

  const legend = el('div', { class: 'legend workload-legend' },
    open.map((c) => el('span', { class: 'swatch', style: `--c:${c.color || '#888'}` }, c.title)));

  const table = el('table', { class: 'workload' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col' }, 'Person'),
      el('th', { scope: 'col', class: 'bar-col' }, 'Open items by column'),
      el('th', { scope: 'col', class: 'num' }, 'Open'),
      el('th', { scope: 'col', class: 'num' }, 'Bugs'),
      el('th', { scope: 'col', class: 'num' }, 'Stuck'))),
    el('tbody', {}, rows.map((r) => {
      const label = r.name || 'Unassigned';
      const parts = open.filter((c) => r.byColumn.get(c.id));
      const breakdown = parts.map((c) => `${c.title} ${r.byColumn.get(c.id)}`).join(', ');
      // A short bar must still fit every segment at its minimum width
      // (18px + 2px gap, see .load-bar); otherwise the last ones are clipped.
      const minWidth = parts.length * 20 - 2;
      const pill = r.multitasking && el('span', {
        class: 'multitask',
        title: [`${r.active.length} tasks in progress at once:`, ...r.active.map((i) => `#${i.id} ${i.title}`)].join('\n'),
      }, `${r.active.length} in progress`);
      return el('tr', { class: r.multitasking ? 'suspicious' : null },
        el('th', { scope: 'row' },
          el('button', { type: 'button', class: 'person', 'data-person': r.name, title: `Show ${label}'s items on the board` },
            el('span', { class: r.name ? 'avatar' : 'avatar none', 'aria-hidden': 'true' }, r.name ? initials(r.name) : '?'),
            label),
          pill),
        el('td', { class: 'bar-col' },
          el('div', { class: 'load-bar', role: 'img', 'aria-label': breakdown, style: `width:${(r.total / max) * 100}%;min-width:${minWidth}px` },
            parts.map((c) => el('span', {
              style: `--c:${c.color || '#888'};flex-grow:${r.byColumn.get(c.id)}`,
              title: `${c.title}: ${r.byColumn.get(c.id)}`,
            }, String(r.byColumn.get(c.id)))))),
        el('td', { class: 'num' }, r.total),
        el('td', { class: r.bugs ? 'num flag-bug' : 'num muted' }, r.bugs || '–'),
        el('td', { class: r.stuck ? 'num flag-stuck' : 'num muted' }, r.stuck ? `⚠ ${r.stuck}` : '–'));
    })));
  table.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-person]');
    if (btn) onPick(btn.dataset.person);
  });

  root.replaceChildren(
    el('div', { class: 'tiles' },
      el('div', { class: 'tile' }, el('span', { class: 'tile-label' }, 'Open items'), el('span', { class: 'tile-value' }, openTotal)),
      el('div', { class: 'tile' }, el('span', { class: 'tile-label' }, 'People'), el('span', { class: 'tile-value' }, assigned.length)),
      el('div', { class: 'tile' }, el('span', { class: 'tile-label' }, 'Average per person'), el('span', { class: 'tile-value' }, average.toFixed(1))),
      el('div', { class: 'tile' }, el('span', { class: 'tile-label' }, 'Unassigned'), el('span', { class: 'tile-value' }, people.get('')?.total || 0))),
    rows.length
      ? el('div', { class: 'workload-card' }, legend, el('div', { class: 'workload-scroll' }, table))
      : el('p', { class: 'empty' }, filtered ? 'No open items match the filter.' : 'No open items.'),
    el('p', { class: 'hint' }, 'Counts open items only (not in ', finalStates.join(', ') || 'a final state',
      '). An amber row marks someone with more than one task In Progress at once. Click a person to show their items on the board.'),
  );
}

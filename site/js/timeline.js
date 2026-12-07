// Timeline tab: comments, state changes and tag changes of the items that are
// not done yet, over the last TIMELINE_DAYS calendar days (today included).

import { el, initials, relativeTime, isBug, typeBadge } from './dom.js';

export const TIMELINE_DAYS = 7;

export const DEFAULT_TIMELINE_PREFS = {
  group: 'day', // 'day' | 'item'
  kinds: { comment: true, state: true, tags: true },
};

const KIND_LABELS = { comment: 'Comments', state: 'State changes', tags: 'Tag changes' };
const KIND_SHORT = { comment: 'Comment', state: 'State', tags: 'Tags' };

export function sinceDate(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (TIMELINE_DAYS - 1));
  return d;
}

// Comment text arrives as HTML. It is parsed in an inert document (no scripts
// run, no images load) and reduced to plain text, so nothing from a comment is
// ever inserted as markup.
export function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, template').forEach((n) => n.remove());
  doc.querySelectorAll('img').forEach((n) => n.replaceWith('[image]'));
  doc.querySelectorAll('br').forEach((n) => n.replaceWith('\n'));
  doc.querySelectorAll('li').forEach((n) => n.prepend('• '));
  doc.querySelectorAll('p, div, li, tr, pre, blockquote, h1, h2, h3, h4, h5, h6').forEach((n) => n.append('\n'));
  return doc.body.textContent
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const dayKey = (date) => new Date(date).toDateString();

function dayLabel(date) {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
}

const timeOf = (date) => new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateTimeOf = (date) => new Date(date).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function eventText(ev) {
  if (ev.kind === 'comment') return htmlToText(ev.html);
  if (ev.kind === 'state') return `${ev.from ?? ''} ${ev.to}`;
  return [...ev.added, ...ev.removed].join(' ');
}

// ---- rendering -------------------------------------------------------------

function itemLink(item) {
  return el('a', { href: item.url, target: '_blank', rel: 'noopener', class: isBug(item) ? 'event-item bug' : 'event-item', 'data-item': item.id },
    isBug(item) ? [typeBadge(item), ' '] : null,
    el('span', { class: 'card-id' }, `#${item.id}`), ' ',
    item.parent ? el('span', { class: 'event-parent', title: `Parent #${item.parent.id}` }, `${item.parent.title} › `) : null,
    item.title);
}

function eventBody(ev) {
  if (ev.kind === 'comment') {
    return el('div', { class: 'comment-text' }, htmlToText(ev.html) || '(empty comment)');
  }
  if (ev.kind === 'state') {
    return el('div', { class: 'event-change' },
      ev.from ? el('span', { class: 'state-pill' }, ev.from) : el('span', { class: 'muted' }, 'Created as'),
      ev.from ? ' → ' : ' ',
      el('span', { class: 'state-pill strong' }, ev.to));
  }
  return el('div', { class: 'event-change' },
    ev.added.map((t) => el('span', { class: 'tag added' }, `+ ${t}`)),
    ev.removed.map((t) => el('span', { class: 'tag removed' }, `− ${t}`)));
}

export function eventNode(ev, item, { withItem, withDate }) {
  return el('li', { class: `event ${ev.kind}` },
    el('div', { class: 'event-meta' },
      el('span', { class: 'event-kind' }, KIND_SHORT[ev.kind]),
      el('time', { datetime: ev.date, title: new Date(ev.date).toLocaleString() }, withDate ? dateTimeOf(ev.date) : timeOf(ev.date)),
      ev.author
        ? el('span', { class: 'assignee' }, el('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(ev.author)), ev.author)
        : null,
      ev.edited ? el('span', { class: 'muted' }, '(edited)') : null),
    withItem ? itemLink(item) : null,
    eventBody(ev));
}

function renderChart(rows, since) {
  const days = Array.from({ length: TIMELINE_DAYS }, (_, i) => {
    const d = new Date(since);
    d.setDate(d.getDate() + i);
    return { key: d.toDateString(), date: d, counts: { comment: 0, state: 0, tags: 0 }, total: 0 };
  });
  const byKey = new Map(days.map((d) => [d.key, d]));
  for (const { ev } of rows) {
    const day = byKey.get(dayKey(ev.date));
    if (!day) continue;
    day.counts[ev.kind] += 1;
    day.total += 1;
  }
  const max = Math.max(1, ...days.map((d) => d.total));
  return el('div', { class: 'activity-chart', role: 'img', 'aria-label': days.map((d) => `${dayLabel(d.date)}: ${d.total}`).join(', ') },
    days.map((d) => el('div', { class: 'chart-day', title: `${dayLabel(d.date)}: ${d.counts.comment} comments, ${d.counts.state} state changes, ${d.counts.tags} tag changes` },
      el('span', { class: 'chart-total' }, d.total || ''),
      el('div', { class: 'chart-bar' },
        ['tags', 'state', 'comment'].map((k) => (d.counts[k]
          ? el('span', { class: `seg ${k}`, style: `height:${(d.counts[k] / max) * 100}%` })
          : null))),
      el('span', { class: 'chart-label' }, d.date.toLocaleDateString([], { weekday: 'short' }), el('br'), d.date.getDate()))));
}

function renderToolbar(prefs, onPrefsChange, summary) {
  const groupBtn = (value, label) => el('button', {
    type: 'button', class: prefs.group === value ? 'seg-btn active' : 'seg-btn', 'aria-pressed': String(prefs.group === value), 'data-group': value,
  }, label);
  const kindBox = (kind) => {
    const input = el('input', { type: 'checkbox', 'data-kind': kind, checked: prefs.kinds[kind] ? '' : null });
    return el('label', { class: `kind-toggle ${kind}` }, input, el('i', { class: 'dot' }), KIND_LABELS[kind]);
  };
  const bar = el('div', { class: 'timeline-toolbar' },
    el('div', { class: 'segmented', role: 'group', 'aria-label': 'Group by' }, el('span', { class: 'muted' }, 'Group by'), groupBtn('day', 'Day'), groupBtn('item', 'Item')),
    el('div', { class: 'kinds' }, ['comment', 'state', 'tags'].map(kindBox)),
    el('span', { class: 'muted timeline-summary' }, summary));

  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-group]');
    if (btn) onPrefsChange({ ...prefs, group: btn.dataset.group });
  });
  bar.addEventListener('change', (e) => {
    const kind = e.target.dataset.kind;
    if (kind) onPrefsChange({ ...prefs, kinds: { ...prefs.kinds, [kind]: e.target.checked } });
  });
  return bar;
}

function renderByDay(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = dayKey(row.ev.date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()].map((dayRows) =>
    el('section', { class: 'day-group' },
      el('h3', {}, dayLabel(dayRows[0].ev.date), el('span', { class: 'count' }, dayRows.length)),
      el('ol', { class: 'events' }, dayRows.map(({ item, ev }) => eventNode(ev, item, { withItem: true, withDate: false })))));
}

function renderByItem(rows, quietItems, columnOf) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.item.id)) groups.set(row.item.id, { item: row.item, events: [] });
    groups.get(row.item.id).events.push(row.ev);
  }
  const itemHead = (item, extra) => {
    const col = columnOf(item);
    return el('header', { class: 'item-head', style: `--c:${col.color || '#888'}` },
      el('i', { class: 'dot' }),
      itemLink(item),
      el('span', { class: 'state-pill' }, col.title),
      item.assignee ? el('span', { class: 'muted' }, item.assignee) : el('span', { class: 'muted' }, 'Unassigned'),
      extra);
  };

  const active = [...groups.values()].map(({ item, events }) =>
    el('section', { class: 'item-group' },
      itemHead(item, el('span', { class: 'count' }, events.length)),
      el('ol', { class: 'events' }, events.map((ev) => eventNode(ev, item, { withItem: false, withDate: true })))));

  const quiet = quietItems.length
    ? el('section', { class: 'quiet' },
        el('h3', {}, `No activity in the last ${TIMELINE_DAYS} days`, el('span', { class: 'count' }, quietItems.length)),
        el('ul', { class: 'quiet-list' }, quietItems.map((item) =>
          el('li', {}, itemHead(item, el('span', { class: 'muted', title: item.changed ? new Date(item.changed).toLocaleString() : '' },
            item.changed ? `changed ${relativeTime(item.changed)}` : ''))))))
    : null;
  return [...active, quiet];
}

// The events the timeline shows, newest first, as { item, ev }, plus the items
// that pass the filter. items: open (not done) items.
export function timelineRows({ items, activity, prefs, query, matchItem }) {
  const since = sinceDate();
  const q = query.toLowerCase();
  const rows = [];
  const visibleItems = [];
  for (const item of items) {
    const itemMatches = matchItem(item, query);
    const events = (activity.get(item.id) || []).filter((ev) => prefs.kinds[ev.kind] && new Date(ev.date) >= since);
    const shown = itemMatches ? events : events.filter((ev) => eventText(ev).toLowerCase().includes(q) || ev.author.toLowerCase().includes(q));
    if (itemMatches || shown.length) visibleItems.push(item);
    for (const ev of shown) rows.push({ item, ev });
  }
  rows.sort((a, b) => new Date(b.ev.date) - new Date(a.ev.date));
  return { rows, visibleItems, since };
}

export function renderTimeline(root, { items, activity, status, prefs, query, matchItem, columnOf, onPrefsChange }) {
  const { rows, visibleItems, since } = timelineRows({ items, activity, prefs, query, matchItem });

  const withActivity = new Set(rows.map((r) => r.item.id));
  const quietItems = visibleItems
    .filter((i) => !withActivity.has(i.id))
    .sort((a, b) => new Date(a.changed || 0) - new Date(b.changed || 0));

  const counts = { comment: 0, state: 0, tags: 0 };
  for (const { ev } of rows) counts[ev.kind] += 1;
  const summary = `${counts.comment} comments · ${counts.state} state changes · ${counts.tags} tag changes on ${withActivity.size} of ${visibleItems.length} open items since ${since.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}`;

  let notice = null;
  if (status.loading) notice = el('p', { class: 'timeline-notice' }, `Loading activity… ${status.done} of ${status.total} items`);
  else if (status.failed) notice = el('p', { class: 'timeline-notice error' }, `Activity could not be loaded for ${status.failed} item(s): ${status.error}`);

  let body;
  if (!rows.length && !status.loading) {
    body = el('p', { class: 'empty' }, visibleItems.length
      ? `No ${Object.keys(counts).filter((k) => prefs.kinds[k]).map((k) => KIND_LABELS[k].toLowerCase()).join(', ') || 'activity'} in the last ${TIMELINE_DAYS} days.`
      : 'No open items.');
    if (prefs.group === 'item' && quietItems.length) body = [body, ...renderByItem([], quietItems, columnOf)];
  } else {
    body = prefs.group === 'item' ? renderByItem(rows, quietItems, columnOf) : renderByDay(rows);
  }

  root.replaceChildren(...[
    renderToolbar(prefs, onPrefsChange, summary),
    notice,
    renderChart(rows, since),
    el('div', { class: 'timeline-body' }, body),
  ].filter(Boolean));
}

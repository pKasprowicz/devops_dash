// Export of the current tab as Markdown (for notes, mail, Teams), as a
// tab-separated table (pastes into Excel or Sheets in any locale) or as CSV.
// Every builder returns { title, markdown, table } where table is rows of cells.

import { isBug } from './dom.js';
import { htmlToText, eventText } from './timeline.js';

const KIND = { comment: 'Comment', state: 'State', tags: 'Tags' };

// Local calendar date as YYYY-MM-DD.
const day = (value) => {
  if (!value) return '';
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const stamp = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '');
const oneLine = (s, max = Infinity) => {
  const text = String(s ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

// Markdown: escape what would otherwise format or break a table.
const md = (s) => oneLine(s).replace(/([\\`*_[\]<>|#])/g, '\\$1');
const link = (item) => (/^https?:/i.test(item.url) ? `[#${item.id}](${item.url})` : `#${item.id}`);
const mdTable = (rows) => {
  const [head, ...body] = rows;
  const line = (cells) => `| ${cells.map((c) => md(c)).join(' | ')} |`;
  return [line(head), `|${head.map(() => '---').join('|')}|`, ...body.map(line)].join('\n');
};

// Spreadsheet formula injection: a cell starting with = + @ (or - before a
// non-space) would run as a formula, so it gets a leading apostrophe.
const safeCell = (v) => {
  const s = String(v ?? '');
  return /^[=+@\t\r]|^-\S/.test(s) ? `'${s}` : s;
};

export function toTsv(table) {
  return table.map((row) => row.map((c) => safeCell(oneLine(c))).join('\t')).join('\r\n');
}

export function toCsv(table) {
  const cell = (v) => {
    const s = safeCell(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${table.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`; // BOM: Excel reads UTF-8
}

function itemLine(item, age, waiting) {
  const parts = [item.assignee || 'Unassigned', item.state];
  if (age) parts.push(`${age.stale ? '⚠ ' : ''}${Math.floor(age.days)}d in column`);
  const meta = parts.map(md);
  if (waiting.length) meta.push(`waiting on ${waiting.map((p) => `#${p.id}`).join(', ')}`); // ids need no escaping
  const parent = item.parent ? `_${md(item.parent.title)}_ › ` : '';
  return `- ${link(item)} ${isBug(item) ? '**Bug** ' : ''}${parent}${md(item.title)} (${meta.join(', ')})`;
}

// columns: classified, filtered columns. lanes: buildLanes() output or null.
export function exportBoard({ title, columns, lanes, ageOf, waitingOn = () => [] }) {
  const head = ['ID', 'Title', 'Parent', 'Type', 'State', 'Column', ...(lanes ? ['Lane'] : []), 'Assignee', 'Priority', 'Tags', 'Days in column', 'Stuck', 'Waiting on', 'Changed', 'URL'];
  const line = (i) => itemLine(i, ageOf(i), waitingOn(i));
  const table = [head];
  const laneOf = new Map();
  for (const lane of lanes || []) for (const list of lane.cells.values()) for (const i of list) laneOf.set(i.id, lane.label);
  for (const c of columns) {
    for (const i of c.items) {
      const age = ageOf(i);
      table.push([i.id, i.title, i.parent ? `#${i.parent.id} ${i.parent.title}` : '', i.type, i.state, c.title, ...(lanes ? [laneOf.get(i.id) || ''] : []), i.assignee, i.priority ?? '',
        i.tags.join('; '), age ? Math.floor(age.days) : '', age?.stale ? 'yes' : '',
        waitingOn(i).map((p) => `#${p.id} ${p.title} (${p.state})${p.via ? `, enabler of parent #${p.via.id}` : ''}`).join('; '), day(i.changed), i.url]);
    }
  }

  const sections = [`# ${md(title)}`];
  if (lanes) {
    for (const lane of lanes) {
      sections.push(`## ${md(lane.label)} (${lane.count})`);
      for (const c of columns) {
        const list = lane.cells.get(c.id) || [];
        if (list.length) sections.push(`### ${md(c.title)} (${list.length})\n${list.map(line).join('\n')}`);
      }
    }
  } else {
    for (const c of columns) {
      if (c.items.length) sections.push(`## ${md(c.title)} (${c.items.length})\n${c.items.map(line).join('\n')}`);
    }
  }
  if (table.length === 1) sections.push('_No items._');
  return { title, markdown: sections.join('\n\n'), table };
}

export function exportWorkload({ title, open, rows }) {
  const table = [['Person', ...open.map((c) => c.title), 'Open', 'Bugs', 'Stuck'],
    ...rows.map((r) => [r.name || 'Unassigned', ...open.map((c) => r.byColumn.get(c.id) || 0), r.total, r.bugs, r.stuck])];
  const markdown = `# ${md(title)}\n\n${rows.length ? mdTable(table) : '_No open items._'}`;
  return { title, markdown, table };
}

export function exportTimeline({ title, rows }) {
  const detail = (ev) => (ev.kind === 'comment'
    ? htmlToText(ev.html)
    : ev.kind === 'state' ? `${ev.from ? `${ev.from} → ` : 'Created as '}${ev.to}`
      : [...ev.added.map((t) => `+${t}`), ...ev.removed.map((t) => `-${t}`)].join(' '));
  const table = [['Date', 'Kind', 'ID', 'Title', 'Author', 'Details'],
    ...rows.map(({ item, ev }) => [stamp(ev.date), KIND[ev.kind], item.id, item.title, ev.author, oneLine(detail(ev))])];

  const byDay = new Map();
  for (const r of rows) {
    const key = new Date(r.ev.date).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(r);
  }
  const sections = [`# ${md(title)}`];
  for (const [label, list] of byDay) {
    sections.push(`## ${md(label)}\n${list.map(({ item, ev }) => {
      const time = new Date(ev.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const text = ev.kind === 'comment' ? `: ${md(oneLine(eventText(ev), 300))}` : `: ${md(oneLine(detail(ev)))}`;
      return `- ${time} **${KIND[ev.kind]}** on ${link(item)} ${md(item.title)} by ${md(ev.author || 'unknown')}${text}`;
    }).join('\n')}`);
  }
  if (!rows.length) sections.push('_No activity._');
  return { title, markdown: sections.join('\n\n'), table };
}

export function exportProgress({ title, points, stats }) {
  const table = [['Date', 'Open', 'Done', 'In scope'], ...points.map((p) => [day(p.date), p.open, p.done, p.scope])];
  const summary = stats.map(([label, value]) => `- **${md(label)}:** ${md(value)}`).join('\n');
  return { title, markdown: `# ${md(title)}\n\n${summary}\n\n${mdTable(table)}`, table };
}

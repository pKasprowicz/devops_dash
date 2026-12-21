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

// Spreadsheet formula injection: a cell starting with =, +, @, tab, CR, or -
// before a non-space could run as a formula, so it gets a leading apostrophe.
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
  if (age) parts.push(`${age.stale ? '⚠ ' : ''}${Math.floor(age.days)} working days in column`);
  const meta = parts.map(md);
  if (waiting.length) meta.push(`waiting on ${waiting.map((p) => `#${p.id}`).join(', ')}`); // ids need no escaping
  const parent = item.parent ? `_${md(item.parent.title)}_ › ` : '';
  return `- ${link(item)} ${isBug(item) ? '**Bug** ' : ''}${parent}${md(item.title)} (${meta.join(', ')})`;
}

// columns: classified, filtered columns. lanes: buildLanes() output or null.
export function exportBoard({ title, columns, lanes, ageOf, waitingOn = () => [] }) {
  const head = ['ID', 'Title', 'Parent', 'Type', 'State', 'Column', ...(lanes ? ['Lane'] : []), 'Assignee', 'Priority', 'Tags', 'Working days in column', 'Stuck', 'Waiting on', 'Changed', 'URL'];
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

// One line of multi-line text: escaped, but kept as its own line.
const mdLine = (s) => s.replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/^(\s*)(#|[+-]\s|\d+\.\s)/, '$1\\$2');
// Plain text as a Markdown block quote: "• " lines become list items, other
// lines paragraphs, so a renderer doesn't run them together.
function quoteBlock(text) {
  const out = [];
  let prevList = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const isList = line.startsWith('• ');
    if (out.length && !(isList && prevList)) out.push('>');
    out.push(isList ? `> - ${mdLine(line.slice(2))}` : `> ${mdLine(line)}`);
    prevList = isList;
  }
  return out;
}
const linkTo = (item) => (/^https?:/i.test(item.url) ? item.url : '');

// A Mermaid flowchart of what the enablers hold up: enabler -> blocked item
// (usually a PBI) -> tasks on this board that wait on it through that parent,
// or enabler -> task when the task waits on it directly. Shown by Azure DevOps
// wikis, GitHub and most Markdown editors. Returns '' with nothing to draw.
export const DIAGRAM_MAX = 25; // enablers; past this a diagram stops being readable
export function enablerDiagram(enablers, waitingOf, max = DIAGRAM_MAX) {
  // Enablers that block this board first, then the most connected.
  const ranked = enablers
    .filter((e) => (e.blocks || []).length || waitingOf(e.id).length)
    .sort((a, b) => waitingOf(b.id).length - waitingOf(a.id).length || (b.blocks || []).length - (a.blocks || []).length || a.id - b.id);
  if (!ranked.length) return '';
  const shown = ranked.slice(0, max);
  // Inside a quoted Mermaid label, "#word;" is a character code: drop ";" so
  // titles can't form one, then encode quotes; <> could open HTML.
  const label = (item) => `#${item.id} ${oneLine(item.title, 48).replace(/;/g, ',')}`.replace(/"/g, '#quot;').replace(/[<>]/g, ' ');
  const nodes = new Map(); // id -> [label, class]
  const edges = new Set();
  const node = (item, cls) => {
    if (!nodes.has(item.id) || cls === 'enabler') nodes.set(item.id, [label(item), cls]);
    return `W${item.id}`;
  };
  for (const e of shown) node(e, 'enabler');
  for (const e of shown) {
    const blocked = new Set();
    for (const b of e.blocks || []) {
      edges.add(`${node(e, 'enabler')} --> ${node(b, nodes.get(b.id)?.[1] || 'blocked')}`);
      blocked.add(b.id);
    }
    for (const t of waitingOf(e.id)) {
      const from = t.parentId && blocked.has(t.parentId) ? `W${t.parentId}` : `W${e.id}`;
      edges.add(`${from} --> ${node(t, nodes.get(t.id)?.[1] === 'enabler' ? 'enabler' : 'waiting')}`);
    }
  }
  const lines = ['```mermaid', 'flowchart LR',
    ...[...nodes].map(([id, [text, cls]]) => `  W${id}["${text}"]:::${cls}`),
    ...[...edges].map((e) => `  ${e}`),
    '  classDef enabler fill:#fdf0dc,stroke:#b45309,color:#5a2d00',
    '  classDef blocked fill:#e8effc,stroke:#2f6fdb,color:#0b2d6b',
    '  classDef waiting fill:#fdf1f2,stroke:#cc293d,color:#5c0d18',
    '```'];
  const note = ranked.length > max ? `\n\n_Shows the ${max} most connected of ${ranked.length} linked enablers._` : '';
  return `${lines.join('\n')}${note}`;
}

// The Enablers report: a summary, then each enabler with its name, number,
// link, status, assignee, what it blocks and its description.
// summary: enablerSummary() output. waitingOf(id) -> board items waiting on it.
export function exportEnablers({ title, scope, enablers, closed = [], summary: s, waitingOf, openDays }) {
  const table = [['ID', 'Name', 'Status', 'Assigned to', 'Iteration', 'Open (days)', 'Blocks', 'Waiting on this board', 'Link', 'Description'],
    ...enablers.map((e) => [e.id, e.title, e.state, e.assignee || 'Unassigned', e.iteration, openDays(e) ?? '',
      e.blocks === null ? '(unknown)' : e.blocks.map((b) => `#${b.id} ${b.title}`).join('; '),
      waitingOf(e.id).map((t) => `#${t.id}`).join(', '), linkTo(e), oneLine(htmlToText(e.description || ''))])];

  const out = [`# ${md(title)}`, '', md(scope), '', '## Summary', '',
    `- **Active enablers:** ${s.total}`,
    ...(s.byState.length ? [`- **By status:** ${s.byState.map(([state, n]) => `${md(state)} ${n}`).join(', ')}`] : []),
    ...(s.byPerson.length ? [`- **By assignee:** ${s.byPerson.map(([who, n]) => `${md(who)} ${n}`).join(', ')}`] : []),
    `- **Unassigned:** ${s.unassigned}`,
    ...(s.stuck ? [`- **In Progress for more than a working week:** ${s.stuck}`] : []),
    `- **Blocking this board:** ${s.blockingBoard} enabler${s.blockingBoard === 1 ? '' : 's'}, ${s.waitingTasks} waiting task${s.waitingTasks === 1 ? '' : 's'}`,
    ...(s.oldest !== null ? [`- **Oldest open:** ${s.oldest} days`] : []),
    ''];
  if (enablers.length) {
    out.push('| ID | Name | Status | Assigned to |', '|---|---|---|---|',
      ...enablers.map((e) => `| ${link(e)} | ${md(e.title)} | ${md(e.state)} | ${md(e.assignee || 'Unassigned')} |`), '');
  }
  const diagram = enablerDiagram(enablers, waitingOf);
  if (diagram) {
    out.push('## Dependencies', '',
      'Amber: enablers. Blue: what they block. Red: tasks on this board waiting on them.', '', diagram, '');
  }
  out.push('## Enablers', '');
  if (!enablers.length) out.push('_No active enablers._', '');
  for (const e of enablers) {
    const waiting = waitingOf(e.id);
    const description = htmlToText(e.description || '');
    out.push(`### ${md(e.title)}`, '',
      `- **ID:** ${e.id}`,
      `- **Link:** ${linkTo(e) ? `<${linkTo(e)}>` : '–'}`,
      `- **Status:** ${md(e.state)}`,
      `- **Assigned to:** ${md(e.assignee || 'Unassigned')}`,
      ...(e.iteration ? [`- **Iteration:** ${md(e.iteration)}`] : []),
      ...(e.createdBy ? [`- **Reported by:** ${md(e.createdBy)}`] : []),
      ...(openDays(e) !== null ? [`- **Open for:** ${openDays(e)} days`] : []),
      ...(e.progress ? [`- **In ${md(e.state)} for:** ${Math.floor(e.progress.days)} working days${e.progress.stale ? ' ⚠ more than a working week' : ''}`] : []),
      ...(e.assigneeComment && htmlToText(e.assigneeComment.html).trim()
        ? [`- **Latest comment by ${md(e.assignee)}** (${day(e.assigneeComment.date)}): ${md(htmlToText(e.assigneeComment.html))}`] : []),
      `- **Blocks:** ${e.blocks === null ? 'could not be read' : e.blocks.length ? e.blocks.map((b) => `${link(b)} ${md(b.title)} (${md(b.state)})`).join(', ') : '–'}`,
      ...(waiting.length ? [`- **Waiting on this board:** ${waiting.map((t) => `${link(t)} ${md(t.title)}`).join(', ')}`] : []),
      '', '**Description**', '',
      ...(description ? quoteBlock(description) : ['_No description._']),
      '');
  }
  // Closed enablers: one line each, as on the tab.
  out.push(`## Closed enablers (${closed.length})`, '', 'Finished enablers that tasks on this board depend on, directly or through their parent PBI or Bug.', '');
  if (!closed.length) out.push('_None._', '');
  for (const e of closed) {
    const meta = [e.state, day(e.closed), e.assignee].filter(Boolean).map(md).join(' · ');
    const tasks = (e.tasks || []).map((t) => `#${t.id}`).join(', '); // ids need no escaping
    out.push(`- ${link(e)} ${md(e.title.replace(/\s*\[enabler\]\s*/i, ' ').trim())}${meta ? ` — ${meta}` : ''}${tasks ? ` — for ${tasks}` : ''}`);
  }
  return { title, markdown: `${out.join('\n').trimEnd()}\n`, table };
}

// Reviews tab rows: reviewRows() output.
export function exportReviews({ title, rows, drafts = [] }) {
  const checkText = (r) => (!r.checks ? '' : r.checks.checks === null ? 'unknown'
    : r.checks.checks.map((c) => `${c.name}: ${c.state}`).join('; '));
  const voteText = { 10: 'approved', 5: 'approved with suggestions', 0: 'no vote', '-5': 'waiting for author', '-10': 'rejected' };
  const reviewerText = (pr) => pr.reviewers.map((v) => `${v.name} (${voteText[v.vote] || v.vote}${v.required ? ', required' : ''})`).join('; ');
  const table = [['Item', 'Title', 'Assigned to', 'PR', 'PR title', 'Repository', 'Branches', 'Opened', 'CI checks', 'Reviewers', 'Open comments', 'Verdict', 'PR link'],
    ...[...rows, ...drafts].map((r) => [r.item.id, r.item.title, r.item.assignee, r.pr.id, r.pr.title, r.pr.repo,
      r.pr.source && r.pr.target ? `${r.pr.source} -> ${r.pr.target}` : '', day(r.pr.created), checkText(r), reviewerText(r.pr),
      r.checks?.comments ?? '', r.verdict.label, linkTo(r.pr)])];
  const line = (r) => {
    const pr = /^https?:/i.test(r.pr.url) ? `[PR ${r.pr.id}](${r.pr.url})` : `PR ${r.pr.id}`;
    const extra = [checkText(r) && `CI: ${checkText(r)}`, r.pr.reviewers.length && `reviewers: ${reviewerText(r.pr)}`,
      r.checks?.comments ? `${r.checks.comments} open comments` : ''].filter(Boolean).map(md).join(', ');
    return `- **${md(r.verdict.label)}**: ${link(r.item)} ${md(r.item.title)} (${pr}${extra ? `, ${extra}` : ''})`;
  };
  const markdown = [`# ${md(title)}`, '', rows.length ? rows.map(line).join('\n') : '_Nothing is In Review._',
    '', '## Drafts', '', drafts.length ? drafts.map(line).join('\n') : '_No draft pull requests._'].join('\n');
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

// Me tab: what needs you, then your open items.
export function exportMe({ title, me, need, open, columnOf }) {
  const ref = (n) => (n.ref.pr ? `!${n.ref.pr.id}` : `#${(n.ref.item || n.ref.enabler).id}`);
  const refLink = (n) => {
    const url = n.ref.pr ? n.ref.pr.url : (n.ref.item || n.ref.enabler).url;
    return /^https?:/i.test(url) ? `[${ref(n)}](${url})` : ref(n);
  };
  const table = [['Kind', 'Ref', 'Item', 'What', 'Note'],
    ...need.map((n) => [n.kind, ref(n), n.item.id, n.text, n.meta || '']),
    ...open.map((i) => ['My work', `#${i.id}`, i.id, i.title, columnOf(i)?.title || i.state])];
  const out = [`# ${md(title)}`, '', `For **${md(me.name)}**.`, '', `## Needs you (${need.length})`, ''];
  if (!need.length) out.push('_Nothing._');
  for (const n of need) out.push(`- **${md(n.kind)}:** ${refLink(n)} ${md(n.text)}${n.meta ? ` — ${md(n.meta)}` : ''}`);
  out.push('', `## My open items (${open.length})`, '');
  if (!open.length) out.push('_None._');
  for (const i of open) out.push(`- ${link(i)} ${md(i.title)} — ${md(columnOf(i)?.title || i.state)}`);
  return { title, markdown: `${out.join('\n')}\n`, table };
}

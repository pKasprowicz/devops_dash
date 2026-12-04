// Minimal Markdown renderer for the README: headings, paragraphs, nested
// lists, tables, fenced code, **bold**, `code` and links. It builds DOM nodes
// (never HTML strings), so the source cannot inject markup.

import { el } from './dom.js';

const LIST_ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const FENCE = /^```(\S*)\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

export function slugify(text) {
  return text.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');
}

// Only absolute http(s) links and in-page anchors become links; relative
// paths point into the repository, not the site, so they stay plain text.
function link(text, href) {
  if (/^https?:\/\//i.test(href)) return el('a', { href, target: '_blank', rel: 'noopener' }, inline(text));
  if (href.startsWith('#')) return el('a', { href }, inline(text));
  return el('span', { title: href }, inline(text));
}

function inline(text) {
  const out = [];
  const pattern = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|<(https?:\/\/[^>\s]+)>/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(el('code', {}, m[1]));
    else if (m[2] !== undefined) out.push(el('strong', {}, inline(m[2])));
    else if (m[3] !== undefined) out.push(link(m[3], m[4]));
    else out.push(link(m[5], m[5]));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

function parseTable(lines, i) {
  const head = cells(lines[i]);
  const rows = [];
  i += 2;
  while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
  const table = el('table', {},
    el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, inline(h))))),
    el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, inline(c)))))));
  return [el('div', { class: 'md-table' }, table), i];
}

// Parses list lines starting at i whose indent is >= `indent`; deeper items
// become nested lists, other indented lines continue the current item.
function parseList(lines, i, indent) {
  const first = lines[i].match(LIST_ITEM);
  const list = el(/\d/.test(first[2]) ? 'ol' : 'ul');
  let item = null;
  let text = [];
  const flush = () => { if (item) item.prepend(...inline(text.join(' '))); text = []; };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // A blank line ends the list unless the next line still belongs to it.
      const next = lines[i + 1];
      if (next && (LIST_ITEM.test(next) || /^\s+\S/.test(next)) && next.search(/\S/) >= indent) { i++; continue; }
      break;
    }
    const m = line.match(LIST_ITEM);
    const lineIndent = line.search(/\S/);
    if (m && lineIndent === m[1].length && lineIndent < indent) break;
    if (m && lineIndent > indent && item) {
      flush();
      const [nested, next] = parseList(lines, i, lineIndent);
      item.append(nested);
      i = next;
      continue;
    }
    if (m && lineIndent <= indent) {
      flush();
      item = el('li');
      list.append(item);
      text.push(m[3]);
    } else if (lineIndent > indent && item) {
      text.push(line.trim());
    } else {
      break;
    }
    i++;
  }
  flush();
  return [list, i];
}

export function renderMarkdown(source) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = [];
  const flushPara = () => {
    if (para.length) blocks.push(el('p', {}, inline(para.join(' '))));
    para = [];
  };

  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const fence = line.match(FENCE);
    if (fence) {
      flushPara();
      const code = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) code.push(lines[i++]);
      i++; // closing fence
      blocks.push(el('pre', {}, el('code', fence[1] ? { 'data-lang': fence[1] } : {}, code.join('\n'))));
      continue;
    }
    const heading = line.match(HEADING);
    if (heading) {
      flushPara();
      const level = heading[1].length;
      blocks.push(el(`h${level}`, { id: slugify(heading[2]) }, inline(heading[2])));
      i++;
      continue;
    }
    if (line.trim().startsWith('|') && TABLE_SEPARATOR.test(lines[i + 1] || '')) {
      flushPara();
      const [table, next] = parseTable(lines, i);
      blocks.push(table);
      i = next;
      continue;
    }
    if (LIST_ITEM.test(line) && !para.length) {
      const [list, next] = parseList(lines, i, line.search(/\S/));
      blocks.push(list);
      i = next;
      continue;
    }
    if (!line.trim()) flushPara();
    else para.push(line.trim());
    i++;
  }
  flushPara();
  return blocks;
}

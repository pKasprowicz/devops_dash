// Small DOM and formatting helpers shared by the board and the timeline.

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c !== null && c !== undefined && c !== false) node.append(c);
  }
  return node;
}

export function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

export function relativeTime(iso) {
  if (!iso) return '';
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

// A bug is a task whose parent is a Bug (the team fixes bugs through tasks).
// A work item that is itself of type Bug also counts, in case Bugs are loaded.
const BUG_TYPE = /^bug$/i;
export const isBug = (item) => BUG_TYPE.test(item.type || '') || BUG_TYPE.test(item.parent?.type || '');

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, v);
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
}

function bugIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'bug-icon');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('fill', 'currentColor');
  // Head with antennae, round body, three legs per side.
  path.setAttribute('d', 'M5.2 1.5 6.5 2.8A3 3 0 0 1 8 2.5a3 3 0 0 1 1.5.3l1.3-1.3.7.7-1.2 1.2A3 3 0 0 1 11 5H5a3 3 0 0 1 .7-1.6L4.5 2.2zM4.5 6h7v3.5a3.5 3.5 0 0 1-7 0zM1 6.5h3v1H1zm11 0h3v1h-3zM1 9h3v1H1zm11 0h3v1h-3zM1.5 11.5 4.2 10.6l.3 1-2.7.9zm13 0-2.7-.9-.3 1 2.7.9z');
  svg.append(path);
  return svg;
}

// The parent (usually a PBI) in small muted text above a task's title: task
// titles are often vague without it. Links to the parent in Azure DevOps.
export function parentLine(item, { tag = 'a' } = {}) {
  const p = item.parent;
  if (!p) return null;
  const label = `${p.type || 'Parent'} #${p.id}: ${p.title}`;
  return tag === 'a'
    ? el('a', { href: p.url, target: '_blank', rel: 'noopener', class: 'card-parent', title: label }, p.title)
    : el(tag, { class: 'card-parent', title: label }, p.title);
}

// Two overlapping sheets, the usual "copy" symbol.
export function copyIcon(size = 12) {
  return svgEl('svg', { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linejoin': 'round' },
    svgEl('rect', { x: '5.5', y: '5.5', width: '8', height: '8', rx: '1.5' }),
    svgEl('path', { d: 'M10.5 3.5V3a1 1 0 0 0-1-1H3.5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.5' }));
}

// Small closed padlock, drawn in the current text colour.
export function lockIcon(size = 12) {
  return svgEl('svg', { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round' },
    svgEl('rect', { x: '3', y: '7', width: '10', height: '7.5', rx: '1.5', fill: 'currentColor', stroke: 'none' }),
    svgEl('path', { d: 'M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2' }));
}

// Work item type label: a filled red pill with an icon for bugs, a plain
// outline pill for other non-Task types, nothing for tasks.
export function typeBadge(item) {
  if (isBug(item)) return el('span', { class: 'type-bug', title: 'Bug' }, bugIcon(), 'Bug');
  if (item.type && item.type !== 'Task') return el('span', { class: 'type' }, item.type);
  return null;
}

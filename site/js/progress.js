// Progress tab: open vs. done over the last weeks, rebuilt from each item's
// creation date and the date it reached a final state.

import { el, svgEl } from './dom.js';

export const PROGRESS_RANGES = [
  { days: 14, label: '2 weeks' },
  { days: 28, label: '4 weeks' },
  { days: 56, label: '8 weeks' },
];

const lc = (s) => String(s).toLowerCase();

// ClosedDate where the process sets it; otherwise the last state change, which
// for an item still in a final state is when it got there.
const doneDate = (item) => item.closed || item.stateChanged || item.changed;

// One point per day (end of day), oldest first: { date, scope, done, open }.
export function progressSeries(items, finalStates, days) {
  const final = new Set(finalStates.map(lc));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const points = [];
  for (let n = days - 1; n >= 0; n--) {
    const date = new Date(today);
    date.setDate(today.getDate() - n);
    const end = new Date(date);
    end.setDate(date.getDate() + 1);
    let scope = 0;
    let done = 0;
    for (const item of items) {
      if (item.created && new Date(item.created) >= end) continue;
      scope += 1;
      if (final.has(lc(item.state)) && new Date(doneDate(item)) < end) done += 1;
    }
    points.push({ date, scope, done, open: scope - done });
  }
  return points;
}

function niceStep(raw) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  return [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) || pow * 10;
}

const shortDate = (d) => d.toLocaleDateString([], { day: 'numeric', month: 'short' });

function chart(points) {
  const W = 720;
  const H = 240;
  const m = { l: 36, r: 12, t: 12, b: 28 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const step = niceStep(Math.max(...points.map((p) => p.scope), 1) / 4);
  const max = Math.ceil(Math.max(...points.map((p) => p.scope), 1) / step) * step;
  const x = (i) => m.l + (points.length > 1 ? (i * pw) / (points.length - 1) : pw / 2);
  const y = (v) => m.t + ph - (v / max) * ph;
  const line = (key) => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');

  const grid = [];
  for (let v = 0; v <= max; v += step) {
    grid.push(svgEl('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }),
      svgEl('text', { class: 'axis', x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
  }
  const last = points.length - 1;
  const labels = points.map((p, i) => ((last - i) % 7 === 0
    ? svgEl('text', { class: 'axis', x: x(i), y: H - 8, 'text-anchor': i === last ? 'end' : 'middle' }, i === last ? 'Today' : shortDate(p.date))
    : null));
  const slot = points.length > 1 ? pw / (points.length - 1) : pw;
  const hover = points.map((p, i) => svgEl('rect', { class: 'hover', x: x(i) - slot / 2, y: m.t, width: slot, height: ph },
    svgEl('title', {}, `${p.date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}: ${p.open} open, ${p.done} done, ${p.scope} in scope`)));

  return svgEl('svg', {
    class: 'progress-chart', viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `From ${shortDate(points[0].date)} to today, open items went from ${points[0].open} to ${points[last].open} and done items from ${points[0].done} to ${points[last].done}.`,
  },
    grid,
    labels,
    hover,
    svgEl('path', { class: 'series scope', d: line('scope') }),
    svgEl('path', { class: 'series done', d: line('done') }),
    svgEl('path', { class: 'series open', d: line('open') }),
    svgEl('circle', { class: 'dot open', cx: x(last), cy: y(points[last].open), r: 4 }),
    svgEl('circle', { class: 'dot done', cx: x(last), cy: y(points[last].done), r: 4 }));
}

function tile(label, value, hint, title) {
  return el('div', { class: 'tile', title: title || null },
    el('span', { class: 'tile-label' }, label),
    el('span', { class: 'tile-value' }, value, hint ? el('small', {}, ` ${hint}`) : null));
}

// The numbers behind the tiles, shared with the export.
export function progressStats(items, layout, days) {
  const finalStates = layout.finalStates || [];
  const final = new Set(finalStates.map(lc));
  const points = progressSeries(items, finalStates, days);
  const start = points[0].date;
  const now = points[points.length - 1];
  const doneInRange = items.filter((i) => final.has(lc(i.state)) && new Date(doneDate(i)) >= start).length;
  const addedInRange = items.filter((i) => i.created && new Date(i.created) >= start).length;
  const perWeek = doneInRange / (days / 7);

  let forecast = '—';
  let forecastHint = '';
  if (now.open === 0) forecast = 'All done';
  else if (perWeek > 0) {
    const weeks = now.open / perWeek;
    const eta = new Date(Date.now() + weeks * 7 * 86_400_000);
    forecast = weeks < 1 ? '< 1 week' : `~${Math.round(weeks)} week${Math.round(weeks) === 1 ? '' : 's'}`;
    forecastHint = shortDate(eta);
  }
  return { finalStates, points, now, doneInRange, addedInRange, perWeek, forecast, forecastHint };
}

export function renderProgress(root, { items, totalCount, layout, days, onDaysChange }) {
  const { finalStates, points, now, doneInRange, addedInRange, perWeek, forecast, forecastHint } = progressStats(items, layout, days);

  const toolbar = el('div', { class: 'timeline-toolbar' },
    el('div', { class: 'segmented', role: 'group', 'aria-label': 'Range' },
      el('span', { class: 'muted' }, 'Range'),
      PROGRESS_RANGES.map((r) => el('button', {
        type: 'button', class: r.days === days ? 'seg-btn active' : 'seg-btn', 'aria-pressed': String(r.days === days), 'data-days': r.days,
      }, r.label))),
    el('span', { class: 'muted timeline-summary' },
      items.length === totalCount ? `${items.length} items` : `${items.length} of ${totalCount} items (filtered)`));
  toolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-days]');
    if (btn) onDaysChange(Number(btn.dataset.days));
  });

  const legend = el('div', { class: 'legend' },
    el('span', { class: 'key open' }, 'Open'),
    el('span', { class: 'key done' }, 'Done'),
    el('span', { class: 'key scope' }, 'In scope'));

  const missingDates = items.some((i) => !i.created);
  root.replaceChildren(
    toolbar,
    el('div', { class: 'tiles progress-tiles' },
      tile('Open now', now.open),
      tile('Done', doneInRange, `in ${days} days`),
      tile('Added', addedInRange, `in ${days} days`),
      tile('Done per week', perWeek.toFixed(perWeek < 10 ? 1 : 0)),
      tile('Forecast', forecast, forecastHint, 'When the open items would be done if the team keeps finishing items at the pace of this range.')),
    items.length
      ? el('figure', { class: 'progress-figure' }, legend, chart(points))
      : el('p', { class: 'empty' }, 'No items to chart.'),
    el('p', { class: 'hint' },
      'Rebuilt from each item\'s creation date and the date it reached a final state (',
      finalStates.join(', ') || 'none',
      '). Items reopened later, or tagged after they were created, are approximate, and removed items are not counted.',
      missingDates ? ' Some items have no creation date and are counted from the start.' : ''),
  );
}

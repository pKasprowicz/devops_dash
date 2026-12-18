// Enablers tab: every active [Enabler] task in the project, with a summary,
// what each one blocks and which tasks on this board wait on it. The list can
// be downloaded as a Markdown report.

import { el, initials, relativeTime } from './dom.js';
import { htmlToText } from './timeline.js';

const DAY = 86_400_000;
export const openDays = (e, now = Date.now()) => (e.created ? Math.max(0, Math.floor((now - new Date(e.created)) / DAY)) : null);

// ---- In Progress for longer than a working week ----

export const WORKING_WEEK = 5; // working days

// Working days (Monday to Friday, no holidays) between two times, as a
// fraction: Friday 15:00 to Monday 09:00 is 0.75.
export function workingDays(from, to = new Date()) {
  let t = new Date(from);
  const end = new Date(to);
  let ms = 0;
  while (t < end) {
    const next = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
    const stop = next < end ? next : end;
    const day = t.getDay();
    if (day !== 0 && day !== 6) ms += stop - t;
    t = stop;
  }
  return ms / DAY;
}

// Adds `progress` to each enabler in one of activeStates (the layout's In
// Progress states): { days: working days in the state, stale: over a week }.
export function withProgress(enablers, activeStates, now = new Date()) {
  const active = new Set(activeStates.map((st) => st.toLowerCase()));
  return enablers.map((e) => {
    if (!active.has(e.state.toLowerCase()) || !e.stateChanged) return { ...e, progress: null };
    const days = workingDays(e.stateChanged, now);
    return { ...e, progress: { days, stale: days > WORKING_WEEK } };
  });
}

// Default order: enablers the assignee has commented on first, by their
// latest comment; then the rest, by their last change. Newest first in both.
export function sortEnablers(enablers) {
  const when = (e) => new Date(e.assigneeComment?.date || e.changed || 0).getTime();
  return [...enablers].sort((a, b) => Boolean(b.assigneeComment) - Boolean(a.assigneeComment) || when(b) - when(a) || a.id - b.id);
}

// Text filter over what the tab shows. Keywords: unassigned, waiting, stuck.
export function matchesEnabler(e, query, waiting = []) {
  if (!query) return true;
  const q = query.toLowerCase().replace(/^#/, '');
  if (q === 'unassigned') return !e.assignee;
  if (q === 'waiting') return waiting.length > 0;
  if (q === 'stuck') return Boolean(e.progress?.stale);
  return String(e.id) === q
    || [e.title, e.assignee, e.state, e.iteration, htmlToText(e.description || '')].some((s) => (s || '').toLowerCase().includes(q))
    || (e.blocks || []).some((b) => String(b.id) === q || b.title.toLowerCase().includes(q));
}

// Counts for the tiles and the report. waitingOf(id) -> open board items.
export function enablerSummary(enablers, waitingOf) {
  const byState = new Map();
  const byPerson = new Map();
  for (const e of enablers) {
    byState.set(e.state, (byState.get(e.state) || 0) + 1);
    const who = e.assignee || 'Unassigned';
    byPerson.set(who, (byPerson.get(who) || 0) + 1);
  }
  const ages = enablers.map((e) => openDays(e)).filter((d) => d !== null);
  return {
    total: enablers.length,
    byState: [...byState].sort((a, b) => b[1] - a[1]),
    byPerson: [...byPerson].sort((a, b) => (a[0] === 'Unassigned') - (b[0] === 'Unassigned') || b[1] - a[1] || a[0].localeCompare(b[0])),
    unassigned: enablers.filter((e) => !e.assignee).length,
    blockingBoard: enablers.filter((e) => waitingOf(e.id).length).length,
    waitingTasks: new Set(enablers.flatMap((e) => waitingOf(e.id).map((i) => i.id))).size,
    oldest: ages.length ? Math.max(...ages) : null,
    stuck: enablers.filter((e) => e.progress?.stale).length,
  };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const itemLink = (item) => el('a', { href: item.url, target: '_blank', rel: 'noopener', class: 'enabler-ref' }, `#${item.id}`);

function stuckMarker(e) {
  if (!e.progress?.stale) return null;
  const wd = Math.floor(e.progress.days);
  return el('span', { class: 'age stale enabler-stuck', title: `In ${e.state} for ${wd} working days, since ${new Date(e.stateChanged).toLocaleDateString()}: longer than a working week (${WORKING_WEEK} days). Filter: stuck.` },
    '⚠ ', `${wd} wd`);
}

// A green pill with the assignee's name when they commented (a dot when
// that's newer than lastLook), and a button for the comment history.
function commentsRow(e, lastLook) {
  const c = e.assigneeComment;
  if (!c) return null;
  const isNew = lastLook && new Date(c.date) > new Date(lastLook);
  const n = e.comments?.length || 1;
  return el('p', { class: 'enabler-row enabler-comments' },
    el('span', { class: 'pill ok commenter', title: `${e.assignee} commented on this enabler, latest ${new Date(c.date).toLocaleString()}${isNew ? ' (new since your last look)' : ''}` },
      isNew ? el('span', { class: 'new-dot', role: 'img', 'aria-label': 'New since your last look' }) : null,
      '💬 ', e.assignee),
    el('span', { class: 'muted' }, relativeTime(c.date)),
    el('button', { type: 'button', class: 'link', 'data-enabler-comments': e.id, title: 'Show all comments on this enabler' },
      `Comments (${n})`));
}

// The cards in two collapsible groups. Collapsed groups stay collapsed
// across refreshes (module state), and open for printing.
const ENABLER_GROUPS = [
  { key: 'commented', title: 'Commented by the assignee', test: (e) => Boolean(e.assigneeComment) },
  { key: 'quiet', title: 'Not commented by the assignee', test: (e) => !e.assigneeComment },
];
const collapsedGroups = new Set();

function enablerGroup(g, list, card) {
  if (!list.length) return null;
  const details = el('details', { class: 'enabler-group', open: !collapsedGroups.has(g.key) },
    el('summary', { class: 'enablers-subhead' }, g.title, ' ', el('span', { class: 'count' }, list.length)),
    el('div', { class: 'enablers-list' }, list.map(card)));
  details.addEventListener('toggle', () => {
    if (details.dataset.printing) return;
    if (details.open) collapsedGroups.delete(g.key);
    else collapsedGroups.add(g.key);
  });
  return details;
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', () => {
    for (const d of document.querySelectorAll('details.enabler-group:not([open])')) {
      d.dataset.printing = '1';
      d.open = true;
    }
  });
  window.addEventListener('afterprint', () => {
    for (const d of document.querySelectorAll('details.enabler-group[data-printing]')) {
      d.open = false;
      setTimeout(() => delete d.dataset.printing); // after its toggle event
    }
  });
}

function enablerCard(e, waiting, lastLook) {
  const description = htmlToText(e.description || '');
  const days = openDays(e);
  return el('article', { class: waiting.length ? 'enabler waiting' : 'enabler' },
    el('header', { class: 'enabler-head' },
      el('a', { href: e.url, target: '_blank', rel: 'noopener', class: 'enabler-id', title: 'Open in Azure DevOps' }, `#${e.id}`),
      el('h3', {}, e.title,
        e.createdBy ? el('span', { class: 'reported-by' }, ' reported by ', el('span', { class: 'reporter' }, e.createdBy)) : null),
      stuckMarker(e),
      el('span', { class: 'enabler-state' }, e.state)),
    el('p', { class: 'enabler-meta' },
      e.assignee
        ? [el('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(e.assignee)), e.assignee]
        : el('span', { class: 'muted' }, 'Unassigned'),
      e.iteration ? ` · ${e.iteration.split('\\').pop()}` : '',
      days !== null ? ` · open ${plural(days, 'day')}` : '',
      e.progress && !e.progress.stale ? ` · ${Math.floor(e.progress.days)} working days in ${e.state}` : ''),
    commentsRow(e, lastLook),
    e.blocks === null
      ? el('p', { class: 'enabler-row muted' }, 'Blocks: could not be read.')
      : e.blocks.length
        ? el('p', { class: 'enabler-row' }, el('span', { class: 'enabler-label' }, 'Blocks'),
          e.blocks.map((b, i) => [i ? ', ' : '', itemLink(b), ` ${b.title} (${b.state})`]))
        : null,
    waiting.length
      ? el('p', { class: 'enabler-row enabler-waiting' }, el('span', { class: 'enabler-label' }, 'Waiting on this board'),
        waiting.map((t, i) => [i ? ', ' : '', `#${t.id} ${t.title}`]))
      : null,
    description
      ? el('p', { class: 'enabler-desc' }, description)
      : el('p', { class: 'enabler-desc muted' }, 'No description.'));
}

// status: { loading, error, loaded }.
// ---- closed enablers: one short line each ----

const CLOSED_SHOWN = 15; // more behind "Show all"
let closedExpanded = false; // survives re-renders

// "[Enabler]" says nothing in a list of enablers.
export const shortTitle = (title) => title.replace(/\s*\[enabler\]\s*/i, ' ').trim();

export function matchesClosed(e, query) {
  if (!query) return true;
  const q = query.toLowerCase().replace(/^#/, '');
  if (q === 'unassigned') return !e.assignee;
  if (q === 'waiting') return false; // a closed enabler blocks nothing
  return String(e.id) === q || [e.title, e.assignee, e.state].some((s) => (s || '').toLowerCase().includes(q))
    || (e.tasks || []).some((t) => String(t.id) === q);
}

const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function closedSection(closed, error, query) {
  const head = el('h2', { class: 'enablers-subhead' }, 'Closed ', el('span', { class: 'count' }, error ? '?' : closed.length));
  const about = el('p', { class: 'hint closed-about' }, 'Finished enablers that tasks on this board depend on, directly or through their parent PBI or Bug.');
  if (error) return el('section', { class: 'closed-enablers' }, head, el('p', { class: 'hint' }, `Closed enablers could not be loaded: ${error}`));
  if (!closed.length) {
    return el('section', { class: 'closed-enablers' }, head,
      el('p', { class: 'hint' }, query ? 'No closed enablers match the filter.' : 'No closed enablers are linked to tasks on this board.'));
  }
  const list = el('ul', { class: closedExpanded ? 'closed-list expanded' : 'closed-list' }, closed.map((e, i) => el('li', { class: i >= CLOSED_SHOWN ? 'extra' : null },
    el('a', { href: e.url, target: '_blank', rel: 'noopener', class: 'enabler-ref' }, `#${e.id}`),
    el('span', { class: 'closed-title', title: [e.title, ...(e.tasks?.length ? ['For:', ...e.tasks.map((t) => `#${t.id} ${t.title}`)] : [])].join('\n') }, shortTitle(e.title)),
    el('span', { class: 'closed-meta' }, [e.state !== 'Done' ? e.state : '', shortDate(e.closed), e.assignee,
      e.tasks?.length ? `${e.tasks.length} task${e.tasks.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')))));
  const more = closed.length > CLOSED_SHOWN
    ? el('button', { type: 'button', class: 'link closed-toggle' }, closedExpanded ? 'Show fewer' : `Show all ${closed.length}`)
    : null;
  more?.addEventListener('click', () => {
    closedExpanded = !closedExpanded;
    list.classList.toggle('expanded', closedExpanded);
    more.textContent = closedExpanded ? 'Show fewer' : `Show all ${closed.length}`;
  });
  return el('section', { class: 'closed-enablers' }, head, about, list, more);
}

// heading: { title, scope } for the printed page.
// lastLook: when you last looked at the board (ISO), for the new-comment dot.
export function renderEnablers(root, { enablers, closed = [], closedError = '', status, waitingOf, query, heading, lastLook, onDownload, onRetry, onComments }) {
  if (status.error) {
    root.replaceChildren(el('p', { class: 'empty' }, `Enablers could not be loaded: ${status.error} `,
      el('button', { type: 'button', 'data-retry': '' }, 'Try again')));
    root.querySelector('[data-retry]').addEventListener('click', onRetry);
    return;
  }
  if (!status.loaded) {
    root.replaceChildren(el('p', { class: 'empty' }, 'Loading enablers…'));
    return;
  }
  const shown = enablers.filter((e) => matchesEnabler(e, query, waitingOf(e.id)));
  const s = enablerSummary(shown, waitingOf);
  const download = el('button', { type: 'button', class: 'primary' }, 'Download report (.md)');
  download.addEventListener('click', onDownload);
  // The browser's print dialog also saves as PDF; print styles show only this tab.
  const print = el('button', { type: 'button', title: 'Print this list, or choose "Save as PDF" as the printer' }, 'Print / Save as PDF');
  print.addEventListener('click', () => window.print());
  root.onclick = (ev) => {
    const id = ev.target.closest('[data-enabler-comments]')?.dataset.enablerComments;
    if (id) onComments?.(Number(id));
  };

  root.replaceChildren(
    el('header', { class: 'print-only print-head' }, el('h1', {}, heading.title), el('p', {}, heading.scope)),
    el('div', { class: 'tiles' },
      el('div', { class: 'tile' }, el('span', { class: 'tile-label' }, 'Active enablers'), el('span', { class: 'tile-value' }, s.total)),
      s.byState.map(([state, n]) => el('div', { class: 'tile' }, el('span', { class: 'tile-label' }, state), el('span', { class: 'tile-value' }, n))),
      el('div', { class: 'tile' }, el('span', { class: 'tile-label' }, 'Unassigned'), el('span', { class: 'tile-value' }, s.unassigned)),
      el('div', { class: 'tile', title: `In Progress for more than a working week (${WORKING_WEEK} working days). Type "stuck" in the filter to show them.` },
        el('span', { class: 'tile-label' }, 'Stuck > 1 week'), el('span', { class: s.stuck ? 'tile-value tone-warn' : 'tile-value' }, s.stuck)),
      el('div', { class: 'tile', title: 'Enablers that tasks on this board wait on, through their parent PBI or directly' },
        el('span', { class: 'tile-label' }, 'Blocking this board'), el('span', { class: 'tile-value' }, s.blockingBoard)),
      s.oldest !== null
        ? el('div', { class: 'tile' }, el('span', { class: 'tile-label' }, 'Oldest open'), el('span', { class: 'tile-value' }, `${s.oldest}d`))
        : null),
    el('div', { class: 'enablers-bar' },
      el('p', { class: 'hint' }, s.waitingTasks
        ? `${plural(s.waitingTasks, 'task')} on this board ${s.waitingTasks === 1 ? 'waits' : 'wait'} on ${plural(s.blockingBoard, 'enabler')}.`
        : 'No task on this board waits on these enablers.'),
      el('div', { class: 'enablers-actions' }, print, download)),
    ...(shown.length
      ? ENABLER_GROUPS.map((g) => enablerGroup(g, shown.filter((e) => g.test(e)), (e) => enablerCard(e, waitingOf(e.id), lastLook))).filter(Boolean)
      : [el('p', { class: 'empty' }, query ? 'No enablers match the filter.' : 'No active enablers in this project.')]),
    el('p', { class: 'hint' }, 'All Tasks in the project with "[Enabler]" in the title that are not finished or removed. '
      + 'Filter keywords: unassigned, waiting, stuck. ⚠ wd: In Progress for more than a working week (working days, Monday to Friday). '
      + '💬 Name: the assignee has commented (blue dot: new since your last look); Comments opens the history.'),
    closedSection(closed.filter((e) => matchesClosed(e, query)), closedError, query),
  );
}

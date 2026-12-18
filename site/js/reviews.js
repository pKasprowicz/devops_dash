// Reviews tab: one row per open pull request of the items In Review, with
// its CI checks, reviewer votes, open comments, merge state and a verdict.

import { el, relativeTime } from './dom.js';

// Verdicts in priority order: the first that applies wins.
export const VERDICTS = [
  { id: 'conflicts', label: 'Merge conflicts', tone: 'bad' },
  { id: 'failing', label: 'CI failing', tone: 'bad' },
  { id: 'changes', label: 'Changes requested', tone: 'bad' },
  { id: 'running', label: 'CI running', tone: 'run' },
  { id: 'expired', label: 'Build expired', tone: 'wait' },
  { id: 'reviewers', label: 'Waiting for reviewers', tone: 'wait' },
  { id: 'unknown', label: 'CI unknown', tone: 'muted' },
  { id: 'ready', label: 'Ready to merge', tone: 'ok' },
];
const VERDICT = Object.fromEntries(VERDICTS.map((v) => [v.id, v]));

const isCi = (c) => c.kind !== 'policy';
const approved = (r) => r.vote >= 5;

// Which verdict applies to a pull request. checks: fetchReviewChecks() result
// or undefined while not read yet.
export function verdictOf(pr, checks) {
  const ci = (checks?.checks || []).filter(isCi);
  const people = pr.reviewers || [];
  if (pr.mergeStatus === 'conflicts') return VERDICT.conflicts;
  if (ci.some((c) => c.blocking && (c.state === 'failed' || c.state === 'error'))) return VERDICT.failing;
  if (people.some((r) => r.vote < 0)) return VERDICT.changes;
  if (ci.some((c) => c.state === 'running' || c.state === 'queued')) return VERDICT.running;
  if (ci.some((c) => c.blocking && c.state === 'expired')) return VERDICT.expired;
  const policiesOpen = (checks?.checks || []).some((c) => c.kind === 'policy' && c.blocking && c.state !== 'succeeded');
  if (!people.some(approved) || people.some((r) => r.required && !approved(r)) || policiesOpen) return VERDICT.reviewers;
  if (!checks || checks.checks === null) return VERDICT.unknown;
  return VERDICT.ready;
}

// rows: [{ item, pr }] from the In Review columns. checksOf(pr) -> fetched
// checks or undefined. Adds the fresh pull request and verdict to each row.
export function reviewRows(rows, checksOf) {
  return rows.map(({ item, pr }) => {
    const checks = checksOf(pr);
    const fresh = checks?.pr || pr;
    return { item, pr: fresh, checks, verdict: verdictOf(fresh, checks) };
  }).sort((a, b) => VERDICTS.indexOf(a.verdict) - VERDICTS.indexOf(b.verdict)
    || new Date(a.pr.created || 0) - new Date(b.pr.created || 0));
}

// Draft pull requests: same shape as reviewRows(), with a Draft verdict,
// newest first.
const DRAFT = { id: 'draft', label: 'Draft', tone: 'muted' };
export function draftRows(rows, checksOf) {
  return rows.map(({ item, pr }) => {
    const checks = checksOf(pr);
    return { item, pr: checks?.pr || pr, checks, verdict: DRAFT };
  }).sort((a, b) => new Date(b.pr.created || 0) - new Date(a.pr.created || 0));
}

// One CI state for several pull requests' checks (the dot on a card):
// failed, running, expired, passed, none (no CI checks) or unknown.
export const CI_TEXT = {
  failed: 'CI failing', running: 'CI running', expired: 'Build expired', passed: 'CI passed', none: 'No CI checks', unknown: 'CI unknown',
};
export function combinedCi(results) {
  if (results.some((r) => r.checks === null)) {
    if (!results.some((r) => r.checks?.length)) return 'unknown';
  }
  const ci = results.flatMap((r) => (r.checks || []).filter((c) => c.kind !== 'policy'));
  if (ci.some((c) => c.blocking && (c.state === 'failed' || c.state === 'error'))) return 'failed';
  if (ci.some((c) => c.state === 'running' || c.state === 'queued')) return 'running';
  if (ci.some((c) => c.blocking && c.state === 'expired')) return 'expired';
  if (results.some((r) => r.checks === null)) return 'unknown';
  return ci.length ? 'passed' : 'none';
}

export function matchesReview(row, query) {
  if (!query) return true;
  const q = query.toLowerCase().replace(/^#/, '');
  return String(row.item.id) === q || String(row.pr.id) === q
    || [row.item.title, row.item.assignee, row.pr.title, row.pr.repo, row.pr.author, row.pr.source, row.pr.target, row.verdict.label]
      .some((s) => (s || '').toLowerCase().includes(q))
    || row.pr.reviewers.some((r) => r.name.toLowerCase().includes(q));
}

const CHECK_ICON = { succeeded: '✓', failed: '✗', error: '✗', running: '⟳', queued: '⟳', expired: '⏱' };
const CHECK_TONE = { succeeded: 'ok', failed: 'bad', error: 'bad', running: 'run', queued: 'run', expired: 'wait' };
const VOTE = { 10: ['✓', 'ok', 'approved'], 5: ['✓', 'ok', 'approved with suggestions'], 0: ['…', 'wait', 'no vote yet'], '-5': ['✗', 'bad', 'waiting for the author'], '-10': ['✗', 'bad', 'rejected'] };

function pill(tone, text, { title, href } = {}) {
  return href
    ? el('a', { class: `pill ${tone}`, href, target: '_blank', rel: 'noopener', title }, text)
    : el('span', { class: `pill ${tone}`, title }, text);
}

function checksCell(row) {
  if (!row.checks) return el('span', { class: 'muted' }, 'Loading…');
  if (row.checks.checks === null) return el('span', { class: 'muted', title: "The checks couldn't be read. Older Azure DevOps Server versions lack this API." }, 'Unknown');
  const shown = row.checks.checks.filter((c) => isCi(c) || (c.blocking && c.state !== 'succeeded'));
  if (!shown.length) return el('span', { class: 'muted' }, 'No checks');
  return shown.map((c) => pill(c.kind === 'policy' ? 'muted' : CHECK_TONE[c.state], `${CHECK_ICON[c.state]} ${c.name}`, {
    title: `${c.name}: ${c.state}${c.blocking ? '' : ' (optional)'}${c.kind === 'status' ? ' · posted by an outside system' : ''}`,
    href: c.url,
  }));
}

function reviewersCell(pr) {
  const people = pr.reviewers.filter((r) => !r.team || r.vote !== 0 || r.required);
  if (!people.length) return el('span', { class: 'muted' }, 'None');
  return people.map((r) => {
    const [icon, tone, text] = VOTE[r.vote] || VOTE[0];
    return pill(tone, `${icon} ${r.name}`, { title: `${r.name}: ${text}${r.required ? ' (required)' : ''}` });
  });
}

function itemCell(r) {
  return el('td', {},
    el('div', {}, el('a', { href: r.item.url, target: '_blank', rel: 'noopener', class: 'review-id' }, `#${r.item.id}`), ' ', r.item.title),
    el('div', { class: 'review-pr' },
      el('a', { href: r.pr.url, target: '_blank', rel: 'noopener' }, `PR ${r.pr.id}`),
      ` · ${[r.pr.repo, r.pr.source && r.pr.target ? `${r.pr.source} → ${r.pr.target}` : ''].filter(Boolean).join(' · ')}`,
      r.pr.created ? ` · opened ${relativeTime(r.pr.created)}` : '',
      r.item.assignee ? ` · ${r.item.assignee}` : ''));
}

const commentsCell = (r) => el('td', { class: r.checks?.comments ? 'num' : 'num muted' },
  r.checks ? (r.checks.comments === null ? '?' : r.checks.comments ? `${r.checks.comments} open` : '–') : '');

// status: { loading, done, total, failed, updated }.
export function renderReviews(root, { rows, drafts = [], status, query }) {
  const shown = rows.filter((r) => matchesReview(r, query));
  const shownDrafts = drafts.filter((r) => matchesReview(r, query));
  const count = (id) => shown.filter((r) => r.verdict.id === id).length;
  const tile = (label, value, tone) => el('div', { class: 'tile' },
    el('span', { class: 'tile-label' }, label), el('span', { class: `tile-value${tone ? ` tone-${tone}` : ''}` }, value));

  const progress = status.loading
    ? `Reading checks… ${status.done} of ${status.total}`
    : status.updated ? `Checks read ${Date.now() - new Date(status.updated) < 60_000 ? 'just now' : relativeTime(status.updated)}. They refresh every minute while this tab is open.` : '';

  root.replaceChildren(
    el('div', { class: 'tiles' },
      tile('Pull requests in review', shown.length),
      tile('Ready to merge', count('ready'), count('ready') ? 'ok' : ''),
      tile('CI failing', count('failing'), count('failing') ? 'bad' : ''),
      tile('CI running', count('running')),
      tile('Changes requested', count('changes'), count('changes') ? 'bad' : ''),
      tile('Waiting for reviewers', count('reviewers')),
      tile('Merge conflicts', count('conflicts'), count('conflicts') ? 'bad' : '')),
    el('p', { class: 'hint' }, progress, status.failed ? ` ${status.failed} could not be read.` : ''),
    shown.length
      ? el('div', { class: 'workload-card reviews-card' }, el('div', { class: 'workload-scroll' }, el('table', { class: 'workload reviews' },
        el('thead', {}, el('tr', {},
          el('th', { scope: 'col' }, 'Item · pull request'),
          el('th', { scope: 'col' }, 'CI checks'),
          el('th', { scope: 'col' }, 'Reviewers'),
          el('th', { scope: 'col', class: 'num' }, 'Comments'),
          el('th', { scope: 'col' }, 'Verdict'))),
        el('tbody', {}, shown.map((r) => el('tr', {},
          itemCell(r),
          el('td', { class: 'pills' }, checksCell(r)),
          el('td', { class: 'pills' }, reviewersCell(r.pr)),
          commentsCell(r),
          el('td', {}, pill(r.verdict.tone, r.verdict.label))))))))
      : el('p', { class: 'empty' }, query ? 'No pull requests match the filter.' : 'Nothing is In Review: no assigned item has an open, published pull request.'),
    el('p', { class: 'hint' }, 'Pull requests of the items in the In Review column. CI checks are build validation policies and statuses posted by other systems; '
      + 'grey ones are other branch policies not met yet. The verdict is the first that applies: '
      + `${VERDICTS.map((v) => v.label).join(', ')}.`),
    el('h2', { class: 'reviews-subhead' }, 'Drafts ', el('span', { class: 'count' }, shownDrafts.length)),
    el('p', { class: 'hint' }, 'Draft pull requests linked to open items on this board, newest first. They don\'t put a card in In Review until they are published.'),
    shownDrafts.length
      ? el('div', { class: 'workload-card reviews-card' }, el('div', { class: 'workload-scroll' }, el('table', { class: 'workload reviews drafts' },
        el('thead', {}, el('tr', {},
          el('th', { scope: 'col' }, 'Item · draft pull request'),
          el('th', { scope: 'col' }, 'State'),
          el('th', { scope: 'col' }, 'CI checks'),
          el('th', { scope: 'col', class: 'num' }, 'Comments'))),
        el('tbody', {}, shownDrafts.map((r) => el('tr', {},
          itemCell(r),
          el('td', { class: 'nowrap' }, r.item.state),
          el('td', { class: 'pills' }, checksCell(r)),
          commentsCell(r)))))))
      : el('p', { class: 'empty' }, query ? 'No drafts match the filter.' : 'No draft pull requests are linked to open items.'),
  );
}

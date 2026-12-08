// How long each card has been in its current column, and whether that is past
// the column's `warnDays`.
//
// State columns count from Microsoft.VSTS.Common.StateChangeDate. Tag columns
// count from when the column's tag was last added, which only the item history
// has (`tagDates`, loaded separately). Pull request columns count from when the
// oldest open pull request was created. Items in a final state get no age.

import { openReviews } from './board.js';

const DAY = 86_400_000;

// Returns { since, days, stale } or null when the start is unknown.
export function ageOf(item, column, layout, tagDates) {
  const finalStates = new Set((layout.finalStates || []).map((s) => s.toLowerCase()));
  if (!column || finalStates.has(item.state.toLowerCase())) return null;

  let since = null;
  if (column.pullRequest) {
    since = openReviews(item).map((pr) => pr.created).filter(Boolean).sort()[0] || null;
  } else if (column.tags?.length) {
    const tag = column.tags.find((t) => item.tags.some((x) => x.toLowerCase() === t.toLowerCase()));
    since = tag ? tagDates?.[tag.toLowerCase()] ?? null : null;
  } else {
    since = item.stateChanged;
  }
  if (!since) return null;

  const days = Math.max(0, (Date.now() - new Date(since)) / DAY);
  return { since, days, stale: Boolean(column.warnDays && days >= column.warnDays) };
}

export function formatAge(days) {
  if (days < 1) return `${Math.max(1, Math.floor(days * 24))}h`;
  return `${Math.floor(days)}d`;
}

export function describeAge(age, column) {
  const whole = Math.floor(age.days);
  const span = whole < 1 ? 'less than a day' : `${whole} day${whole === 1 ? '' : 's'}`;
  const since = new Date(age.since).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const limit = column.warnDays ? ` Marked as stuck after ${column.warnDays} day${column.warnDays === 1 ? '' : 's'}.` : '';
  return `In ${column.title} for ${span} (since ${since}).${limit}`;
}

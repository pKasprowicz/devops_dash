// How long each card has been in its current column, in working days (Monday
// to Friday: weekends don't count), and whether that is past the column's
// `warnDays`.
//
// State columns count from Microsoft.VSTS.Common.StateChangeDate. Tag columns
// count from when the column's tag was last added, which only the item history
// has (`tagDates`, loaded separately). Pull request columns count from when the
// oldest open pull request was created. Items in a final state get no age.

import { openReviews } from './board.js';

const DAY = 86_400_000;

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

// Returns { since, days, stale } or null when the start is unknown. days are
// working days.
export function ageOf(item, column, layout, tagDates, now = Date.now()) {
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

  const days = workingDays(since, now);
  return { since, days, stale: Boolean(column.warnDays && days >= column.warnDays) };
}

export function formatAge(days) {
  if (days < 1) return `${Math.max(1, Math.floor(days * 24))}h`;
  return `${Math.floor(days)}d`;
}

export function describeAge(age, column) {
  const whole = Math.floor(age.days);
  const span = whole < 1 ? 'less than a working day' : `${whole} working day${whole === 1 ? '' : 's'}`;
  const since = new Date(age.since).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const limit = column.warnDays ? ` Marked as stuck after ${column.warnDays} working day${column.warnDays === 1 ? '' : 's'}.` : '';
  return `In ${column.title} for ${span} (since ${since}; weekends don't count).${limit}`;
}

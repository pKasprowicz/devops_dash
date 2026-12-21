// Card age: working days in the current column (site/js/aging.js).
// Dates are built in local time, so the results don't depend on the time zone.

import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageOf, workingDays, formatAge, describeAge } from '../site/js/aging.js';

// December 2026: Mon 14, Fri 18, Sat 19, Sun 20, Mon 21.
const at = (day, hour = 0) => new Date(2026, 11, day, hour);
const layout = { finalStates: ['Done'] };
const stateColumn = { title: 'In Progress', states: ['In Progress'], warnDays: 5 };
const task = (over = {}) => ({ id: 1, state: 'In Progress', tags: [], pullRequests: [], stateChanged: at(14, 9).toISOString(), ...over });

test('weekends do not count', () => {
  assert.equal(workingDays(at(18, 15), at(21, 9)), 0.75); // Friday 15:00 to Monday 09:00
  assert.equal(workingDays(at(19, 9), at(20, 18)), 0); // the whole weekend
  assert.equal(workingDays(at(14), at(21)), 5); // Monday to Monday
  assert.equal(workingDays(at(21), at(14)), 0); // backwards
});

test('a card that changed column on Friday is one working day old on Monday', () => {
  const age = ageOf(task({ stateChanged: at(18, 9).toISOString() }), stateColumn, layout, null, at(21, 9).getTime());
  assert.equal(age.days, 1);
  assert.equal(formatAge(age.days), '1d');
});

test('stuck after warnDays working days, not calendar days', () => {
  const since = task({ stateChanged: at(14).toISOString() }); // Monday 00:00
  // Sunday: 7 calendar days, but only 5 working days (Mon to Fri) -> exactly the limit
  assert.equal(ageOf(since, stateColumn, layout, null, at(20, 9).getTime()).stale, true);
  // Friday 00:00: 4 working days -> not yet
  const friday = ageOf(since, stateColumn, layout, null, at(18).getTime());
  assert.equal(friday.days, 4);
  assert.equal(friday.stale, false);
  // A 3-working-day limit is not reached over a weekend alone
  const blocked = { ...stateColumn, warnDays: 3 };
  const friAfternoon = task({ stateChanged: at(18, 9).toISOString() });
  assert.equal(ageOf(friAfternoon, blocked, layout, null, at(21, 9).getTime()).stale, false);
});

test('tag and pull request columns count from their own start, in working days', () => {
  const now = at(21, 9).getTime();
  const tagColumn = { title: 'Blocked', tags: ['Blocked'], warnDays: 3 };
  const tagged = task({ tags: ['blocked'] });
  assert.equal(ageOf(tagged, tagColumn, layout, { blocked: at(18, 9).toISOString() }, now).days, 1);
  assert.equal(ageOf(tagged, tagColumn, layout, null, now), null, 'unknown until the history is read');

  const prColumn = { title: 'In Review', pullRequest: true, warnDays: 3 };
  const reviewed = task({ pullRequests: [
    { status: 'active', isDraft: false, created: at(17, 9).toISOString() },
    { status: 'active', isDraft: false, created: at(18, 9).toISOString() },
  ] });
  assert.equal(ageOf(reviewed, prColumn, layout, null, now).days, 2, 'from the oldest open pull request');
});

test('finished items and unknown starts get no age', () => {
  assert.equal(ageOf(task({ state: 'Done' }), stateColumn, layout, null, at(21).getTime()), null);
  assert.equal(ageOf(task({ stateChanged: null }), stateColumn, layout, null, at(21).getTime()), null);
});

test('under a working day shows hours; the tooltip says working days', () => {
  assert.equal(formatAge(0.25), '6h');
  assert.equal(formatAge(0.01), '1h');
  const text = describeAge({ days: 3.4, since: at(14, 9).toISOString() }, stateColumn);
  assert.match(text, /In Progress for 3 working days/);
  assert.match(text, /weekends don't count/);
  assert.match(text, /stuck after 5 working days/);
});

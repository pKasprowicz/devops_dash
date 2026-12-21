// The Me tab's "Needs you" rules (meData in site/js/me.js).
// Run: node --test tests/

import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meData, needCount, MENTION_DAYS } from '../site/js/me.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 18, 12);
const ago = (ms) => new Date(NOW - ms).toISOString();
const ME = { name: 'Dana Ruiz', id: 'aaaa-1111' };

const item = (id, over = {}) => ({ id, title: `Item ${id}`, assignee: ME.name, state: 'Active', url: `#${id}`, pullRequests: [], ...over });
const pr = (id, over = {}) => ({ id, repo: 'web', repoId: 'r1', title: `PR ${id}`, status: 'active', isDraft: false, author: 'Ben Carter', reviewers: [], url: `#pr${id}`, ...over });
const comment = (key, author, html, date) => ({ kind: 'comment', key, author, html, date });

// meData with everything empty; each test passes what it needs.
function needs(over = {}) {
  return meData({
    me: ME,
    items: [],
    isOpen: (i) => i.state !== 'Done',
    columnOf: () => ({ title: 'In Progress' }),
    ageOf: () => null,
    openPreds: () => [],
    checksOf: () => undefined,
    comments: new Map(),
    enablers: [],
    lastLook: ago(2 * HOUR),
    now: NOW,
    ...over,
  });
}
const kinds = (data) => data.need.map((n) => `${n.kind} #${n.item.id}`);

test('nothing to do gives an empty list and a zero badge', () => {
  const data = needs({ items: [item(1)] });
  assert.deepEqual(data.need, []);
  assert.equal(needCount(data), 0);
  assert.equal(needCount(null), 0);
});

// ---- my pull requests in trouble -------------------------------------------

test('my pull request with failing CI is listed, with the failed check names', () => {
  const mine = pr(7, { author: ME.name });
  const data = needs({
    items: [item(1, { pullRequests: [mine] })],
    checksOf: () => ({ checks: [{ name: 'PR build', kind: 'build', blocking: true, state: 'failed' }] }),
  });
  assert.deepEqual(kinds(data), ['CI failing #1']);
  assert.equal(data.need[0].meta, 'PR build');
  assert.equal(data.need[0].ref.pr.id, 7);
});

test('merge conflicts and requested changes on my pull requests are listed', () => {
  const data = needs({
    items: [
      item(1, { pullRequests: [pr(7, { author: ME.name, mergeStatus: 'conflicts' })] }),
      item(2, { pullRequests: [pr(8, { author: ME.name, reviewers: [{ name: 'Ben Carter', vote: -5 }] })] }),
    ],
  });
  assert.deepEqual(data.need.map((n) => n.kind).sort(), ['Changes requested', 'Merge conflicts']);
});

test("draft, completed and other people's pull requests are not listed as mine", () => {
  const failing = () => ({ checks: [{ name: 'b', kind: 'build', blocking: true, state: 'failed' }] });
  const data = needs({
    items: [item(1, { pullRequests: [
      pr(1, { author: ME.name, isDraft: true }),
      pr(2, { author: ME.name, status: 'completed' }),
      pr(3, { author: 'Ben Carter' }),
    ] })],
    checksOf: failing,
  });
  assert.deepEqual(data.need, []);
});

test('a pull request linked to two items is listed once', () => {
  const shared = pr(7, { author: ME.name, mergeStatus: 'conflicts' });
  const data = needs({ items: [item(1, { pullRequests: [shared] }), item(2, { pullRequests: [{ ...shared }] })] });
  assert.equal(data.need.length, 1);
});

// ---- reviews waiting on me -------------------------------------------------

test('reviews waiting on my vote: required before optional, voted ones left out', () => {
  const data = needs({
    items: [item(1, { assignee: 'Ben Carter', pullRequests: [
      pr(1, { reviewers: [{ name: ME.name, vote: 0, required: false }], created: ago(DAY) }),
      pr(2, { reviewers: [{ name: ME.name, vote: 0, required: true }], created: ago(HOUR) }),
      pr(3, { reviewers: [{ name: ME.name, vote: 10, required: true }] }),
    ] })],
  });
  assert.deepEqual(data.need.map((n) => [n.kind, n.ref.pr.id]), [['Review me', 2], ['Review me', 1]]);
  assert.match(data.need[0].hint, /required reviewer/);
  assert.match(data.need[1].hint, /optional reviewer/);
  assert.equal(data.reviews.length, 2);
});

test('my own pull request is not a review for me', () => {
  const data = needs({ items: [item(1, { pullRequests: [pr(1, { author: ME.name, reviewers: [{ name: ME.name, vote: 0 }] })] })] });
  assert.deepEqual(data.need, []);
});

// ---- comments --------------------------------------------------------------

test(`a mention is listed for ${MENTION_DAYS} days, by id or by name`, () => {
  const byId = `<a data-vss-mention="version:2.0,${ME.id}">@Dana</a> can you check?`;
  const data = needs({
    items: [item(1), item(2), item(3)],
    comments: new Map([
      [1, [comment(1, 'Ben Carter', byId, ago(3 * HOUR))]],
      [2, [comment(1, 'Anna Nowak', 'ping @dana ruiz', ago(3 * DAY))]],
      [3, [comment(1, 'Anna Nowak', 'old: @Dana Ruiz', ago((MENTION_DAYS + 1) * DAY))]],
    ]),
  });
  assert.deepEqual(kinds(data).filter((k) => k.startsWith('Mentioned')), ['Mentioned #1', 'Mentioned #2']);
});

test('a mention of someone whose name starts like mine is not a mention of me', () => {
  const data = needs({
    me: { name: 'Ann Lee', id: '' },
    items: [item(1, { assignee: 'Ann Lee' })],
    comments: new Map([[1, [comment(1, 'Ben Carter', 'ping @Ann Leeson', ago(DAY))]]]),
    lastLook: ago(HOUR),
  });
  assert.deepEqual(data.need, []);
});

test('others\' new comments on my open items since my last look are listed; older ones and mine are not', () => {
  const data = needs({
    items: [item(1)],
    comments: new Map([[1, [
      comment(1, 'Ben Carter', 'new one', ago(HOUR)),
      comment(2, 'Ben Carter', 'before my last look', ago(5 * HOUR)),
      comment(3, ME.name, 'my own', ago(HOUR)),
    ]]]),
  });
  assert.deepEqual(kinds(data), ['New comment #1']);
  assert.equal(data.need[0].isNew, true);
});

test('without a last look, comments from the last day count as new', () => {
  const data = needs({
    lastLook: null,
    items: [item(1)],
    comments: new Map([[1, [comment(1, 'Ben Carter', 'today', ago(20 * HOUR)), comment(2, 'Ben Carter', 'yesterday', ago(30 * HOUR))]]]),
  });
  assert.equal(data.need.length, 1);
});

test('a mention on an enabler points at the enabler, not a board item', () => {
  const enabler = { id: 900, title: '[Enabler] Secrets', assignee: 'Anna Nowak', state: 'Active', comments: [comment(1, 'Anna Nowak', 'over to @Dana Ruiz', ago(HOUR))] };
  const data = needs({ enablers: [enabler] });
  assert.deepEqual(kinds(data), ['Mentioned #900']);
  assert.equal(data.need[0].ref.enabler, enabler);
  assert.equal(data.need[0].ref.item, undefined);
});

// ---- stuck -----------------------------------------------------------------

test('my stuck cards and enablers are listed; other people\'s are not', () => {
  const data = needs({
    items: [item(1), item(2, { assignee: 'Ben Carter' }), item(3)],
    ageOf: (i) => (i.id === 3 ? { stale: false, days: 1 } : { stale: true, days: 6 }),
    enablers: [
      { id: 900, title: '[Enabler] a', assignee: ME.name, state: 'Active', progress: { stale: true, days: 7.5 } },
      { id: 901, title: '[Enabler] b', assignee: 'Anna Nowak', state: 'Active', progress: { stale: true, days: 9 } },
      { id: 902, title: '[Enabler] c', assignee: ME.name, state: 'Active', progress: { stale: false, days: 2 } },
    ],
  });
  assert.deepEqual(kinds(data), ['Stuck #1', 'Stuck #900']);
  assert.match(data.need[1].meta, /7 wd/);
});

// ---- blocked ---------------------------------------------------------------

test('blocked is listed only when I can act on the blocker', () => {
  const preds = { 1: [100], 2: [20], 3: [101], 4: [21], 5: [999] };
  const data = needs({
    items: [
      item(1), item(2), item(3), item(4), item(5),
      item(20), // mine
      item(21, { assignee: 'Ben Carter' }),
    ],
    openPreds: (i) => (preds[i.id] || []).map((id) => ({ id })),
    ageOf: (i) => (i.id === 21 ? { stale: true, days: 9 } : null),
    enablers: [
      { id: 100, title: '[Enabler] moving', assignee: 'Anna Nowak', progress: { stale: false, days: 2 } },
      { id: 101, title: '[Enabler] stuck', assignee: 'Anna Nowak', progress: { stale: true, days: 7.5 } },
    ],
  });
  const blocked = data.need.filter((n) => n.kind === 'Blocked');
  assert.deepEqual(blocked.map((n) => [n.item.id, n.meta]), [
    [2, 'waits on your #20'],
    [3, 'waits on #101 stuck 7 wd (Anna Nowak)'],
    [4, 'waits on #21 stuck 9 wd (Ben Carter)'],
  ]);
  assert.match(blocked[0].hint, /finish that one first/);
  assert.match(blocked[1].hint, /ask its owner/);
});

test('before enablers load, only blockers on the board are judged', () => {
  const data = needs({
    items: [item(1), item(20)],
    openPreds: (i) => (i.id === 1 ? [{ id: 20 }, { id: 101 }] : []),
    enablers: null,
  });
  assert.deepEqual(data.need.map((n) => n.meta), ['waits on your #20']);
  assert.equal(data.enablersLoaded, false);
});

test('closed items are not checked for blockers', () => {
  const data = needs({ items: [item(1, { state: 'Done' }), item(20)], openPreds: (i) => (i.id === 1 ? [{ id: 20 }] : []) });
  assert.deepEqual(data.need, []);
});

// ---- the list as a whole ---------------------------------------------------

test('the list is ordered by urgency and every line says what to do', () => {
  const data = needs({
    items: [
      item(1, { pullRequests: [pr(7, { author: ME.name, mergeStatus: 'conflicts' })] }),
      item(2, { assignee: 'Ben Carter', pullRequests: [pr(8, { reviewers: [{ name: ME.name, vote: 0, required: true }] })] }),
      item(3), item(4), item(20),
    ],
    comments: new Map([[3, [comment(1, 'Ben Carter', '@Dana Ruiz?', ago(HOUR)), comment(2, 'Anna Nowak', 'fyi', ago(HOUR))]]]),
    ageOf: (i) => (i.id === 4 ? { stale: true, days: 5 } : null),
    openPreds: (i) => (i.id === 3 ? [{ id: 20 }] : []),
  });
  assert.deepEqual(data.need.map((n) => n.kind), ['Merge conflicts', 'Review me', 'Mentioned', 'New comment', 'Stuck', 'Blocked']);
  for (const n of data.need) assert.ok(n.hint, `${n.kind} has a tooltip`);
  assert.equal(needCount(data), 6);
});

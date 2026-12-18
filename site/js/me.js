// The Me tab: what needs the dashboard's user ("me") right now, and their
// work. Who "me" is comes from the token (connectionData) or is picked by
// hand, and is kept in localStorage per Azure DevOps instance; board links and
// saved views never carry it.

import { el, initials, relativeTime } from './dom.js';
import { htmlToText } from './timeline.js';
import { verdictOf } from './reviews.js';

const ME_KEY = 'tagboard.me';
const DAY = 86_400_000;
export const MENTION_DAYS = 7; // mentions older than this drop off
export const QUIET_ENABLER_DAYS = 5; // "no comment from you in N days"

// ---- who "me" is -----------------------------------------------------------

// { name, id, source: 'token' | 'picked' } for this instance, or null.
export function loadMe(instance) {
  try {
    const all = JSON.parse(localStorage.getItem(ME_KEY) || '{}');
    const me = all[instance];
    return me && typeof me.name === 'string' && me.name ? me : null;
  } catch {
    return null;
  }
}

export function saveMe(instance, me) {
  try {
    const all = JSON.parse(localStorage.getItem(ME_KEY) || '{}');
    if (me) all[instance] = me;
    else delete all[instance];
    localStorage.setItem(ME_KEY, JSON.stringify(all));
  } catch {
    // storage full or blocked: "me" lasts for this page only
  }
}

// Tooltips for "Needs you" rows about my own pull requests, by verdict id.
const PR_HINT = {
  conflicts: 'Your pull request has merge conflicts. Update the branch from its target and resolve them so it can complete.',
  failing: 'A build or check on your pull request failed. Open the run, fix the cause and push again.',
  changes: 'A reviewer asked for changes on your pull request. Address the comments, push, and ask them to look again.',
};

const same = (a, b) => Boolean(a) && Boolean(b) && a.toLowerCase() === b.toLowerCase();

// A comment mentions me: Azure DevOps marks mentions with
// data-vss-mention="version:2.0,<user id>" and shows "@Name".
export function mentions(html, me) {
  if (!html || !me) return false;
  if (me.id && new RegExp(`data-vss-mention="[^"]*${me.id.replace(/[^\w-]/g, '')}`, 'i').test(html)) return true;
  // The whole name: "@Ann Lee" must not match "@Ann Leeson".
  const name = me.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`@${name}(?![\\p{L}\\p{N}])`, 'iu').test(htmlToText(html));
}

// ---- what the tab shows ----------------------------------------------------

// Everything the tab and the tab badge need, from data already loaded.
//   items: board items; columnOf(item) -> column; ageOf(item) -> { stale, days }
//   openPreds(item) -> open predecessors; checksOf(pr) -> review checks
//   comments: Map item id -> comment events (my open items)
//   enablers: active enablers (with progress) or null when not loaded yet
export function meData({ me, items, isOpen, columnOf, ageOf, openPreds, checksOf, comments, enablers, lastLook, now = Date.now() }) {
  const mine = items.filter((i) => same(i.assignee, me.name));
  const open = mine.filter(isOpen);
  const need = [];
  const since = lastLook ? new Date(lastLook).getTime() : now - DAY;
  const isNew = (date) => new Date(date).getTime() > since;

  // Pull requests on the board, once each, with the item they belong to.
  const prs = new Map();
  for (const item of items) {
    for (const pr of item.pullRequests || []) {
      if (pr.status !== 'active' || pr.isDraft) continue;
      const key = `${pr.repoId || pr.repo}/${pr.id}`;
      if (!prs.has(key)) prs.set(key, { item, pr });
    }
  }

  // My pull requests in trouble.
  for (const { item, pr: base } of prs.values()) {
    if (!same(base.author, me.name)) continue;
    const checks = checksOf(base);
    const pr = checks?.pr || base;
    const v = verdictOf(pr, checks);
    if (!['conflicts', 'failing', 'changes'].includes(v.id)) continue;
    const failed = (checks?.checks || []).filter((c) => c.state === 'failed' || c.state === 'error').map((c) => c.name);
    need.push({ rank: 0, kind: v.label, tone: 'bad', ref: { pr }, item, text: pr.title, meta: failed.length ? failed.join(', ') : '', hint: PR_HINT[v.id] });
  }

  // Reviews waiting on me: I'm a reviewer and haven't voted.
  const reviews = [];
  for (const { item, pr: base } of prs.values()) {
    const pr = checksOf(base)?.pr || base;
    if (same(pr.author, me.name)) continue;
    const r = (pr.reviewers || []).find((x) => same(x.name, me.name));
    if (!r || r.vote !== 0) continue;
    reviews.push(pr);
    need.push({ rank: r.required ? 1 : 2, kind: 'Review me', tone: 'wait', ref: { pr }, item, text: `${pr.author ? `${pr.author} · ` : ''}${pr.title}`,
      meta: [pr.created ? `opened ${relativeTime(pr.created)}` : '', r.required ? 'required' : ''].filter(Boolean).join(' · '), date: pr.created,
      hint: r.required
        ? 'You are a required reviewer and haven\'t voted yet. Review the pull request and approve, or ask for changes: it can\'t complete without your vote.'
        : 'You are an optional reviewer and haven\'t voted yet. Review the pull request and vote, or let the author know you\'ll pass.' });
  }

  // Comments: mentions of me on my open items and on loaded enablers, and other
  // people's new comments on my open items.
  const enablerList = enablers || [];
  const commented = [
    ...open.map((item) => ({ item, list: comments.get(item.id) || [] })),
    ...enablerList.map((e) => ({ item: e, list: e.comments || [], enabler: true })),
  ];
  const seenComment = new Set();
  for (const { item, list, enabler } of commented) {
    const ref = enabler ? { enabler: item } : { item }; // an enabler opens its comments, not the item drawer
    for (const c of list) {
      if (same(c.author, me.name) || seenComment.has(`${item.id}/${c.key}`)) continue;
      const text = htmlToText(c.html).replace(/\s+/g, ' ').trim();
      const quote = text.length > 140 ? `${text.slice(0, 139)}…` : text;
      if (mentions(c.html, me) && now - new Date(c.date) < MENTION_DAYS * DAY) {
        seenComment.add(`${item.id}/${c.key}`);
        need.push({ rank: 3, kind: 'Mentioned', tone: 'run', ref, item, text: `${c.author.split(' ')[0]}: “${quote}”`, meta: relativeTime(c.date), date: c.date, isNew: isNew(c.date),
          hint: `${c.author} mentioned you in a comment. Read it and reply, or do what they ask.` });
      } else if (same(item.assignee, me.name) && isNew(c.date) && open.includes(item)) {
        seenComment.add(`${item.id}/${c.key}`);
        need.push({ rank: 4, kind: 'New comment', tone: 'run', ref, item, text: `${c.author.split(' ')[0]}: “${quote}”`, meta: relativeTime(c.date), date: c.date, isNew: true,
          hint: `${c.author} commented on your item since your last look. Read it and answer if it needs you.` });
      }
    }
  }

  // Stuck: my cards past their column limit, my enablers past a working week.
  for (const item of open) {
    const age = ageOf(item);
    if (age?.stale) need.push({ rank: 5, kind: 'Stuck', tone: 'wait', ref: { item }, item, text: item.title, meta: `⚠ ${Math.floor(age.days)}d in ${columnOf(item)?.title || item.state}`,
      hint: `Your item has been in ${columnOf(item)?.title || item.state} longer than that column's limit. Move it on, split it, or add a comment saying what holds it up.` });
  }
  const myEnablers = enablerList.filter((e) => same(e.assignee, me.name));
  for (const e of myEnablers) {
    if (e.progress?.stale) need.push({ rank: 5, kind: 'Stuck', tone: 'wait', ref: { enabler: e }, item: e, text: e.title, meta: `⚠ ${Math.floor(e.progress.days)} wd ${e.state}`,
      hint: `Your enabler has been ${e.state} for more than a working week. Finish it, or comment on it with its status so the teams waiting on it know.` });
  }

  // Blocked: my items waiting on an open predecessor, only when I can act on
  // it: the predecessor is mine, or it is stuck (worth chasing). Waiting on
  // someone else's work that moves normally shows as the lock in My work.
  const byId = new Map(items.map((i) => [i.id, i]));
  const enablerById = new Map(enablerList.map((e) => [e.id, e]));
  for (const item of open) {
    const why = [];
    const acts = new Set();
    for (const p of openPreds(item)) {
      const e = enablerById.get(p.id);
      const card = byId.get(p.id);
      const assignee = e?.assignee ?? card?.assignee ?? '';
      if (same(assignee, me.name)) { why.push(`your #${p.id}`); acts.add('own'); continue; }
      const age = e ? e.progress : card ? ageOf(card) : null;
      if (age?.stale) { why.push(`#${p.id} stuck ${Math.floor(age.days)} ${e ? 'wd' : 'd'}${assignee ? ` (${assignee})` : ''}`); acts.add('stuck'); }
    }
    const hint = [
      acts.has('own') ? 'Your item waits on another item of yours: finish that one first.' : '',
      acts.has('stuck') ? 'Your item waits on someone else\'s work that is stuck: ask its owner when it will be done, or raise it.' : '',
    ].filter(Boolean).join(' ');
    if (why.length) need.push({ rank: 6, kind: 'Blocked', tone: 'muted', ref: { item }, item, text: item.title, meta: `waits on ${why.join(', ')}`, hint });
  }

  need.sort((a, b) => a.rank - b.rank || new Date(b.date || 0) - new Date(a.date || 0));

  const myComments = (e) => (e.comments || []).filter((c) => same(c.author, me.name));
  const assigned = myEnablers.map((e) => {
    const last = myComments(e)[0];
    const quietDays = e.comments ? Math.floor((now - new Date(last?.date || e.stateChanged || e.created || now)) / DAY) : null;
    return { e, lastOwn: last?.date || null, quiet: e.comments && quietDays >= QUIET_ENABLER_DAYS ? quietDays : null };
  });
  const reported = enablerList.filter((e) => same(e.createdBy, me.name) && !same(e.assignee, me.name));

  return {
    need,
    open,
    inProgress: open.filter((i) => /progress/i.test(columnOf(i)?.title || i.state)).length,
    reviews,
    assigned,
    reported,
    enablersLoaded: Boolean(enablers),
  };
}

// ---- rendering -------------------------------------------------------------

function refLink(ref) {
  if (ref.pr) return el('a', { href: ref.pr.url, target: '_blank', rel: 'noopener', class: 'me-ref' }, `!${ref.pr.id}`);
  const target = ref.item || ref.enabler;
  return el('a', { href: target.url, class: 'me-ref', 'data-me-open': target.id, 'data-me-kind': ref.enabler ? 'enabler' : 'item' }, `#${target.id}`);
}

function needRow(n) {
  return el('li', { class: 'me-need', title: n.hint || null },
    el('span', { class: `me-kind tone-${n.tone}` }, n.kind),
    el('span', { class: 'me-what' }, refLink(n.ref), ' ', n.ref.pr ? el('span', { class: 'muted' }, `#${n.item.id} `) : null, n.text),
    el('span', { class: 'me-meta' }, n.isNew ? el('span', { class: 'new-dot', role: 'img', 'aria-label': 'New since your last look' }) : null, n.meta || ''));
}

function tile(label, value, tone, title) {
  return el('div', { class: 'tile', title: title || null },
    el('span', { class: 'tile-label' }, label),
    el('span', { class: tone ? `tile-value tone-${tone}` : 'tile-value' }, value));
}

// people: names to pick from; status: { detecting, error, commentsLoading }
export function renderMe(root, { me, source, people, data, columns, cardMarkers, status, onPick, onDetect, canDetect }) {
  const picker = el('select', { 'aria-label': 'Who you are' },
    el('option', { value: '' }, me ? 'Pick someone else…' : 'Pick your name…'),
    people.map((p) => el('option', { value: p, selected: me && same(me.name, p) && source === 'picked' }, p)));
  picker.addEventListener('change', () => { if (picker.value) onPick(picker.value); });
  const detect = canDetect ? el('button', { type: 'button', class: 'link' }, 'Detect from my token') : null;
  detect?.addEventListener('click', onDetect);

  if (!me) {
    root.replaceChildren(el('section', { class: 'me-setup' },
      el('h2', {}, 'Who are you?'),
      el('p', { class: 'hint' }, status.detecting ? 'Asking Azure DevOps who the token belongs to…'
        : 'The Me tab shows what needs you: your pull requests in trouble, reviews waiting on you, mentions, and your stuck or blocked work. Pick your name as it appears in Assigned To. It is kept in this browser only.'),
      status.error ? el('p', { class: 'error' }, status.error) : null,
      el('div', { class: 'me-pick' }, picker, detect)));
    return;
  }

  const { need, open, inProgress, reviews, assigned, reported, enablersLoaded } = data;
  const byColumn = columns.map((c) => ({ c, list: open.filter((i) => c.items.some((x) => x.id === i.id)) })).filter((x) => x.list.length);
  const enablerCount = assigned.length + reported.length;

  root.replaceChildren(
    el('header', { class: 'me-head' },
      el('span', { class: 'avatar me-avatar', 'aria-hidden': 'true' }, initials(me.name)),
      el('div', {},
        el('h2', {}, me.name),
        el('p', { class: 'hint' }, source === 'token' ? 'Detected from your token' : 'Picked by you', ' · kept in this browser only')),
      el('div', { class: 'me-pick' }, picker, source !== 'token' ? detect : null)),
    el('div', { class: 'tiles' },
      tile('Needs you', need.length, need.length ? 'bad' : null),
      tile('My open items', open.length),
      tile('In Progress', inProgress, inProgress > 1 ? 'warn' : null, inProgress > 1 ? 'More than one item in progress at once' : null),
      tile('Reviews waiting on me', reviews.length),
      tile('My enablers', enablersLoaded ? enablerCount : '…', null, 'Assigned to you or reported by you')),

    el('section', { class: 'me-section' },
      el('h3', { class: 'enablers-subhead' }, 'Needs you', el('span', { class: 'count' }, need.length),
        status.commentsLoading ? el('span', { class: 'hint' }, 'reading comments…') : null),
      need.length
        ? el('ul', { class: 'me-needs' }, need.map(needRow))
        : el('p', { class: 'hint' }, 'Nothing needs you right now.')),

    el('section', { class: 'me-section' },
      el('h3', { class: 'enablers-subhead' }, 'My work', el('span', { class: 'count' }, open.length),
        inProgress > 1 ? el('span', { class: 'pill wait' }, `${inProgress} in progress at once`) : null),
      byColumn.length
        ? el('div', { class: 'me-columns' }, byColumn.map(({ c, list }) => el('div', { class: 'me-column', style: `--c:${c.color || '#888'}` },
          el('div', { class: 'me-column-head' }, c.title, ' ', el('span', { class: 'count' }, list.length)),
          list.map((i) => el('a', { href: i.url, class: 'me-card', 'data-me-open': i.id, 'data-me-kind': 'item', title: i.title },
            el('span', { class: 'me-ref' }, `#${i.id}`), ' ', el('span', { class: 'me-card-title' }, i.title), cardMarkers(i))))))
        : el('p', { class: 'hint' }, 'No open items assigned to you on this board.')),

    el('section', { class: 'me-section me-enablers' },
      el('div', {},
        el('h3', { class: 'enablers-subhead' }, 'Enablers assigned to me', el('span', { class: 'count' }, enablersLoaded ? assigned.length : '…')),
        !enablersLoaded ? el('p', { class: 'hint' }, 'Loading enablers…')
          : assigned.length
            ? el('ul', { class: 'closed-list' }, assigned.map(({ e, quiet }) => el('li', {},
              refLink({ enabler: e }),
              el('span', { class: 'closed-title', title: e.title }, e.title.replace(/\s*\[enabler\]\s*/i, ' ').trim()),
              el('span', { class: 'closed-meta' },
                e.progress?.stale ? el('span', { class: 'age stale' }, `⚠ ${Math.floor(e.progress.days)} wd`) : e.state,
                quiet !== null ? el('span', { class: 'tone-wait' }, ` · no comment from you in ${quiet} days`) : null))))
            : el('p', { class: 'hint' }, 'None.')),
      el('div', {},
        el('h3', { class: 'enablers-subhead' }, 'Enablers I reported', el('span', { class: 'count' }, enablersLoaded ? reported.length : '…')),
        !enablersLoaded ? el('p', { class: 'hint' }, 'Loading enablers…')
          : reported.length
            ? el('ul', { class: 'closed-list' }, reported.map((e) => el('li', {},
              refLink({ enabler: e }),
              el('span', { class: 'closed-title', title: e.title }, e.title.replace(/\s*\[enabler\]\s*/i, ' ').trim()),
              el('span', { class: 'closed-meta' },
                `${e.state} · ${e.assignee || 'unassigned'}`,
                e.assigneeComment ? [' ', el('span', { class: 'pill ok commenter' }, '💬 ', e.assignee), ` ${relativeTime(e.assigneeComment.date)}`] : null))))
            : el('p', { class: 'hint' }, 'None.'))),

    el('p', { class: 'hint' }, `Needs you: your pull requests with failing CI, requested changes or conflicts; pull requests on this board waiting for your vote; `
      + `comments that mention you (last ${MENTION_DAYS} days) on your open items and on enablers; others' new comments on your open items since your last look; `
      + 'your stuck items and enablers; your items waiting on a predecessor that is yours or stuck (other waits show as 🔒 in My work).'),
  );
}

// Count for the Me tab badge and the browser tab title.
export const needCount = (data) => (data ? data.need.length : 0);

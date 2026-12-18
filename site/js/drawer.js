// Item detail drawer: facts, description and the item's whole history,
// opened by clicking a card (or an item in the timeline).

import { el, typeBadge, relativeTime, lockIcon } from './dom.js';
import { htmlToText, eventNode } from './timeline.js';
import { formatAge, describeAge } from './aging.js';

const SHOWN_EVENTS = 15;
const fullDate = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function fact(label, ...value) {
  return [el('dt', {}, label), el('dd', {}, ...value)];
}

function textSection(title, html) {
  const text = htmlToText(html || '');
  if (!text) return null;
  return el('section', { class: 'drawer-section' }, el('h3', {}, title), el('div', { class: 'rich-text' }, text));
}

// state: { details?, events?, loading, error, showAll }
const PR_STATUS = { active: 'Active', completed: 'Completed', abandoned: 'Abandoned' };

export function renderDrawer(root, { item, column, age, state, editable, predecessors, pullRequests, onComment, onShowAll }) {
  const d = state.details;
  const events = state.events || [];
  const shown = state.showAll ? events : events.slice(0, SHOWN_EVENTS);

  root.replaceChildren(...[
    el('header', { class: 'drawer-head' },
      el('div', { class: 'drawer-meta' },
        typeBadge(item),
        el('a', { href: item.url, target: '_blank', rel: 'noopener', class: 'card-id' }, `#${item.id}`),
        el('span', { class: 'state' }, item.state)),
      item.parent
        ? el('a', { href: item.parent.url, target: '_blank', rel: 'noopener', class: 'drawer-parent', title: 'Open the parent in Azure DevOps' },
            `${item.parent.type || 'Parent'} #${item.parent.id} · ${item.parent.title}`)
        : null,
      el('h2', { id: 'drawer-title' }, item.title),
      el('div', { class: 'drawer-actions' },
        el('a', { href: item.url, target: '_blank', rel: 'noopener', class: 'button-link' }, 'Open in Azure DevOps ↗'),
        editable ? el('button', { type: 'button', 'data-drawer-action': 'comment' }, 'Add comment…') : null)),
    el('dl', { class: 'facts' },
      fact('Column', column ? el('span', { class: 'col-name', style: `--c:${column.color || '#888'}` }, column.title) : '—',
        age ? el('span', { class: age.stale ? 'age stale' : 'age', title: describeAge(age, column) }, ` ${age.stale ? '⚠ ' : ''}${formatAge(age.days)}`) : null),
      fact('Assigned to', item.assignee || el('span', { class: 'muted' }, 'Unassigned')),
      fact('Priority', item.priority ? `P${item.priority}` : '—'),
      fact('Iteration', item.iteration || '—'),
      fact('Created', fullDate(item.created), d?.createdBy ? ` by ${d.createdBy}` : ''),
      fact('Changed', el('span', { title: fullDate(item.changed) }, relativeTime(item.changed) || '—')),
      predecessors?.length ? fact('Predecessors', el('ul', { class: 'preds' }, predecessors.map((p) =>
        el('li', { class: p.open ? 'open' : null },
          p.open ? lockIcon(11) : null,
          el('a', { href: p.url, target: '_blank', rel: 'noopener' }, `#${p.id}`), ` ${p.title} `,
          el('span', { class: 'state' }, p.state),
          p.via ? el('span', { class: 'via' }, ` enabler of parent #${p.via.id}`) : null)))) : null,
      pullRequests?.length ? fact('Pull requests', el('ul', { class: 'preds' }, pullRequests.map((pr) =>
        el('li', { class: pr.status === 'active' && !pr.isDraft ? 'open' : null },
          el('a', { href: pr.url, target: '_blank', rel: 'noopener' }, `!${pr.id}`), ` ${pr.title} `,
          el('span', { class: 'state' }, pr.isDraft && pr.status === 'active' ? 'Draft' : PR_STATUS[pr.status] || pr.status),
          pr.repo ? el('span', { class: 'via' }, ` ${pr.repo}`) : null)))) : null,
      fact('Tags', item.tags.length ? el('span', { class: 'tags' }, item.tags.map((t) => el('span', { class: 'tag' }, t))) : '—')),
    state.error ? el('p', { class: 'error' }, state.error) : null,
    state.loading && !d ? el('p', { class: 'muted' }, 'Loading details…') : null,
    d ? textSection('Description', d.description) : null,
    d ? textSection('Repro steps', d.reproSteps) : null,
    d ? textSection('Acceptance criteria', d.acceptance) : null,
    d && !htmlToText(d.description) && !htmlToText(d.reproSteps) && !htmlToText(d.acceptance)
      ? el('p', { class: 'muted' }, 'No description.')
      : null,
    el('section', { class: 'drawer-section' },
      el('h3', {}, 'History', events.length ? el('span', { class: 'count' }, events.length) : null),
      state.loading && !state.events ? el('p', { class: 'muted' }, 'Loading history…') : null,
      state.events && !events.length ? el('p', { class: 'muted' }, 'No comments, state or tag changes.') : null,
      events.length ? el('ul', { class: 'events' }, shown.map((ev) => eventNode(ev, item, { withItem: false, withDate: true }))) : null,
      events.length > shown.length
        ? el('button', { type: 'button', class: 'link', 'data-drawer-action': 'all' }, `Show all ${events.length}`)
        : null),
  ].filter(Boolean));

  root.onclick = (e) => {
    const action = e.target.closest('[data-drawer-action]')?.dataset.drawerAction;
    if (action === 'comment') onComment();
    if (action === 'all') onShowAll();
  };
}

// An enabler's comment history, from the Enablers tab: every comment, newest
// first, with the assignee's own marked.
export function renderEnablerComments(root, { enabler: e }) {
  const comments = e.comments || [];
  root.replaceChildren(
    el('header', { class: 'drawer-head' },
      el('div', { class: 'drawer-meta' },
        typeBadge(e),
        el('a', { href: e.url, target: '_blank', rel: 'noopener', class: 'card-id' }, `#${e.id}`),
        el('span', { class: 'state' }, e.state)),
      el('h2', { id: 'drawer-title' }, e.title),
      el('div', { class: 'drawer-actions' },
        el('a', { href: e.url, target: '_blank', rel: 'noopener', class: 'button-link' }, 'Open in Azure DevOps ↗'))),
    el('dl', { class: 'facts' },
      fact('Assigned to', e.assignee || el('span', { class: 'muted' }, 'Unassigned')),
      fact('Iteration', e.iteration || '—'),
      fact('Created', fullDate(e.created))),
    el('section', { class: 'drawer-section' },
      el('h3', {}, 'Comments', el('span', { class: 'count' }, comments.length)),
      comments.length
        ? el('ul', { class: 'events' }, comments.map((ev) => {
          const node = eventNode(ev, e, { withItem: false, withDate: true });
          if (ev.author === e.assignee) node.classList.add('by-assignee');
          return node;
        }))
        : el('p', { class: 'muted' }, 'No comments.'),
      comments.length >= 200 ? el('p', { class: 'muted' }, 'Showing the latest 200; open the item for older ones.') : null));
  root.onclick = null;
}

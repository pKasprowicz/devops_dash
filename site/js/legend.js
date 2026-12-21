// Quick reference for the board's statuses, labels and card markers. The rules
// are written out from DEFAULT_LAYOUT, so they stay in step with the defaults;
// a custom layout in Settings may differ, which the note at the top says.

import { el, lockIcon } from './dom.js';
import { DEFAULT_LAYOUT } from './board.js';

const MEANING = {
  todo: 'Planned. Work hasn\'t started yet.',
  inprogress: 'Someone is working on it.',
  blocked: 'Work can\'t continue until something else is resolved.',
  review: 'A pull request is published and waits for review and merge.',
  done: 'Finished.',
};

const list = (values) => values.map((v, i) => [i ? (i === values.length - 1 ? ' or ' : ', ') : '', el('code', {}, v)]).flat();

function columnRule(column, layout) {
  const final = new Set((layout.finalStates || []).map((s) => s.toLowerCase()));
  const tagColumns = layout.columns.filter((c) => c.tags?.length);
  if (column.tags?.length) {
    return [
      'Has the tag ', ...list(column.tags), ' and the state isn\'t ', ...list(layout.finalStates || []), '.',
      column.state ? [' Moving a card here sets the state to ', el('code', {}, column.state), ' and adds the tag.'] : null,
    ];
  }
  const tags = tagColumns.flatMap((c) => c.tags);
  if (column.pullRequest) {
    return [
      'State is ', ...list(column.states), ', someone is assigned, and a linked pull request is published (not a draft) and not yet completed or abandoned.',
      " Works for tasks and bugs alike. Cards get here only through their pull requests, so this column isn't a drop target.",
      tags.length ? [' A tag ', ...list(tags), ' still wins.'] : null,
    ];
  }
  const isFinal = column.states.some((s) => final.has(s.toLowerCase()));
  const reviews = layout.columns.filter((c) => c.pullRequest && c.states.some((s) => column.states.some((x) => x.toLowerCase() === s.toLowerCase())));
  return [
    'State is ', ...list(column.states), '.',
    isFinal ? ' Tags are ignored here.' : tags.length ? [' A tag ', ...list(tags), ' moves the card to its own column instead.'] : null,
    reviews.length ? [' An open pull request moves an assigned card to ', reviews.map((c) => c.title).join(', '), '.'] : null,
  ];
}

function table(head, rows) {
  return el('table', {},
    el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))),
    el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((c) => el('td', {}, c))))));
}

const swatch = (color) => el('span', { class: 'legend-swatch', style: `--c:${color}` });

export function renderLegend({ customLayout }) {
  const layout = DEFAULT_LAYOUT;
  const warn = layout.columns.filter((c) => c.warnDays);
  return [
    el('p', { class: 'legend-note' },
      el('strong', {}, 'Reference for the default configuration. '),
      'Columns, tags and limits can be changed in Settings → Board layout.',
      customLayout ? el('strong', {}, ' This board uses a custom layout, so it may differ from what is described here.') : null),

    el('h3', {}, 'Columns'),
    table(['Column', 'Meaning', 'A card is here when'], [
      ...layout.columns.map((c) => [[swatch(c.color), c.title], MEANING[c.id] || '', columnRule(c, layout)]),
      [[swatch('#8a8f98'), 'Other'], 'A state the layout doesn\'t know.', 'The state matches no column, for example a custom state. Shown only when such cards exist.'],
      [[swatch('transparent'), el('span', { class: 'muted' }, 'Not shown')], 'Dropped work.', ['State is ', ...list(layout.excludeStates || []), '. These items aren\'t loaded at all.']],
    ]),
    el('p', { class: 'muted' }, 'Only work items with the board\'s tag and of the types in Settings (Task by default) are loaded.'),

    el('h3', {}, 'Labels'),
    table(['Label', 'Shown when'], (layout.badges || []).map((b) => [
      el('span', { class: 'badge', style: `--c:${b.color}` }, b.label || b.tag),
      ['Has the tag ', el('code', {}, b.tag), '. Labels don\'t change the column.'],
    ])),

    el('h3', {}, 'Card markers'),
    table(['Marker', 'Meaning', 'Shown when'], [
      [el('span', { class: 'lock' }, lockIcon(), '2'), 'Waiting on predecessors; the number says how many.',
        ['A ', el('em', {}, 'predecessor'), ' isn\'t ', ...list([...(layout.finalStates || []), ...(layout.excludeStates || [])]),
          ', or the parent PBI has such a predecessor that is a Task with ', el('code', {}, '[Enabler]'), ' in its title. Filter: ', el('code', {}, 'waiting'), '.']],
      [el('span', { class: 'ci-dot ci-passed', style: 'display:inline-block' }), 'CI state of the card\'s pull requests.',
        'In Review cards: green passed, red failing, pulsing blue running, amber build expired, hollow grey no CI checks or unknown. Details on the Reviews tab.'],
      [el('span', { class: 'age stale' }, '⚠ 4d'), 'Stuck: in the column for too long.',
        ['Longer than ', ...warn.map((c, i) => [i ? (i === warn.length - 1 ? ' and ' : ', ') : '', `${c.warnDays} working days in ${c.title}`]).flat(), '. Filter: ', el('code', {}, 'stuck'), '.']],
      [el('span', { class: 'age' }, '2d'), 'Working days in the current column.', 'Weekends don\'t count. Always, except in Done.'],
      [el('span', { class: 'type-bug' }, 'Bug'), 'The item is a bug.', ["The task's parent is a Bug (or the item itself is a Bug). Filter: ", el('code', {}, 'bug'), '.']],
      [el('span', { class: 'change-chip' }, 'Moved from To Do'), 'Changed since you last looked.', ['New, moved, commented on or otherwise updated since your last visit. Filter: ', el('code', {}, 'changed'), '.']],
      [el('span', { class: 'card-parent' }, 'PBI title'), 'The parent backlog item.', 'The task has a parent.'],
      [el('span', { class: 'muted' }, 'Unassigned'), 'Nobody owns it.', ['No one is assigned. Filter: ', el('code', {}, 'unassigned'), '.']],
    ]),

    el('h3', {}, 'Workload markers'),
    table(['Marker', 'Meaning', 'Shown when'], [
      [el('span', { class: 'multitask' }, '2 in progress'), 'Multitasking: the person works on several tasks at once. The row turns amber.',
        'More than one of their tasks is in a plain In Progress column. Blocked and In Review cards don\'t count.'],
    ]),
  ];
}

// Sample data for ?demo — lets you try the board without a token.

const PEOPLE = ['Anna Nowak', 'Ben Carter', 'Chen Li', 'Dana Ruiz', ''];
const TITLES = [
  'Update API client to v7.1',
  'Fix flaky login integration test',
  'Write migration script for settings table',
  'Review security findings in auth module',
  'Add retry policy to blob uploads',
  'Document release checklist',
  'Investigate memory spike in worker',
  'Remove deprecated feature flag',
  'Localize error messages',
  'Upgrade build agents to new image',
  'Add telemetry for export job',
  'Refactor permission checks',
  'Prepare demo environment',
  'Load test search endpoint',
];

export function demoItems() {
  const extra = [[], ['Blocked'], ['In-Review'], ['On-Hold'], ['Urgent'], ['backend'], ['Blocked', 'Urgent'], ['frontend']];
  const states = ['New', 'Approved', 'Committed', 'Committed', 'Done', 'Resolved', 'Done'];
  return TITLES.map((title, i) => {
    const id = 1200 + i * 7;
    const state = states[i % states.length];
    return {
      id,
      rev: 1,
      title,
      state,
      type: i === 6 ? 'Bug' : 'Task',
      assignee: PEOPLE[i % PEOPLE.length],
      tags: ['release-42', ...extra[i % extra.length]],
      changed: new Date(Date.now() - (i * 5 + 1) * 3600_000).toISOString(),
      iteration: 'Demo\\Sprint 12',
      priority: (i % 3) + 1,
      url: '#',
    };
  });
}

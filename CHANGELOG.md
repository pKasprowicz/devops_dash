# Changelog

All notable changes to the dashboard. Versions follow [semantic versioning](https://semver.org): a new minor version adds features, a patch version only fixes them. Saved settings and layouts keep working across minor versions.

## Unreleased

## 3.18.0 - 2026-12-21

- **Card age:** counts working days only, so weekends no longer make cards look older or stuck. This applies to the card label, the stuck marker and `warnDays`, the Stuck tile, the Me tab and exports. The default In Progress limit is now 5 working days (it was 7 calendar days). A layout you saved earlier keeps its own numbers, now read as working days; use **Reset layout to defaults** in Settings to get the new default.

## 3.17.2 - 2026-12-18

- **Me tab:** a mention now has to name you in full: "@Ann Lee" no longer counts as a mention of Ann Leeson.
- **Tests:** automated tests for the *Needs you* rules (`node --test "tests/*.test.js"`, Node.js 22+). The deploy runs them and publishes nothing if one fails.

## 3.17.1 - 2026-12-18

- **Security:** a saved PAT is now only sent to the server it was entered for. Before, a board link with `?url=` pointing to another server sent your saved token there. Such a link now asks you to enter a token for that server instead. An invalid `?url=` is ignored.
- **Me tab:** the badge and the browser tab title count enablers from the first load, not only after opening the Me or Enablers tab, and count stuck tag-column items on every tab. A mention on an enabler opens its comments instead of leaving the dashboard. Opening the dashboard straight at the Me tab detects who you are. "reading comments…" no longer stays on after switching to someone with no open items.
- **Board:** the Markdown export with Mine only and swimlanes lists only your items.
- **Changes:** changing the board in Settings or switching a saved view while the board is loading no longer records the old board as the new board's starting point ("New here" on every card).
- **Timeline:** a refresh during loading no longer shows counts like "8 of 5 items".
- **Deploy:** the site is only published when every module passes a syntax check.

## 3.17.0 - 2026-12-18

- **Me tab:** the browser tab title starts with the *Needs you* count, e.g. "(3) release-42 · Tag Board", so it shows while the dashboard is in a background tab.

## 3.16.0 - 2026-12-18

- **Me tab:** hovering a line in **Needs you** explains what it asks of you: fix the failing build, vote on the review, reply to the mention, move the stuck item on, chase the stuck blocker, and so on.

## 3.15.1 - 2026-12-18

- **Me tab:** **Needs you** lists a blocked item only when you can act on the blocker: it's assigned to you, or it's stuck. Waiting on someone else's enabler or task that moves normally only shows as the 🔒 lock in My work.

## 3.15.0 - 2026-12-18

- **Board:** a **Mine only** switch next to Swimlanes shows only the cards assigned to you (the person set on the Me tab). Counters and the Board export follow it, the filter still applies, and it's remembered in this browser.

## 3.14.0 - 2026-12-18

- **Me tab:** a personal page for "me", detected from your token or picked from the board, and kept in this browser only.
  - **Needs you** lists your pull requests with failing CI, requested changes or conflicts, reviews waiting on your vote, comments that mention you, others' new comments on your items, and your stuck or blocked work, most urgent first.
  - **My work** shows your open items by column. **Enablers assigned to me** and **Enablers I reported** follow.
  - A red badge on the tab counts what needs you. Export works here too.

## 3.13.0 - 2026-12-18

- **Enablers:** the cards are split into two collapsible groups, **Commented by the assignee** and **Not commented by the assignee**. A collapsed group stays collapsed across refreshes, and printing shows both.
- **Enablers:** each title is followed by **reported by** and the name of the person who created the enabler. The report lists it too.

## 3.12.0 - 2026-12-18

- **Enablers:** new default order. Enablers the assignee has commented on come first, by their latest comment, then the rest by their last change, newest first in both. It used to be by number. The report follows the same order.

## 3.11.0 - 2026-12-18

- **Enablers:** an enabler the assignee has commented on shows a green **💬 Name** pill instead of the quoted comment, and a **Comments (N)** button that opens a side panel with its whole comment history. The blue "new since your last look" dot moves into the pill.

## 3.10.0 - 2026-12-18

- **Enablers:** an amber **⚠ N wd** marker flags an enabler that has been In Progress for more than a working week (5 working days, Monday to Friday). A **Stuck > 1 week** tile counts them, and the filter keyword `stuck` shows them.
- **Enablers:** each card quotes the **assignee's latest comment** in one line, with a blue dot when it's new since your last look. The Markdown report includes both.

## 3.9.0 - 2026-12-18

- **Enablers → Closed** now lists only finished enablers that tasks on this board depend on, directly or through their parent PBI or Bug, instead of every closed enabler in the project. Each line shows how many board tasks it relates to (hover for the list), and the report names them. It no longer runs a project-wide query.

## 3.8.0 - 2026-12-18

- **Enablers:** a compact **Closed** list below the active enablers, with one line per finished enabler (number, name, closed date, assignee), newest first. The first 15 are shown, **Show all** reveals the rest, and the Markdown report and printout include it.

## 3.7.0 - 2026-12-18

- **CI dot** on In Review cards: green when CI passed, red when it fails, pulsing blue while it runs, amber when a build expired, hollow grey with no CI checks. Hover it for the checks. The checks are now read after every board load, not only on the Reviews tab.
- **Reviews:** a new **Drafts** section lists draft pull requests linked to any open item on the board, with their state, CI checks and open comments. To find them, the board now reads the pull-request links of all open items, not only the assigned In Progress ones. Export includes the drafts.

## 3.6.0 - 2026-12-18

- New **Reviews** tab: a CI and review dashboard for everything In Review. Each pull request shows its build validation and posted CI statuses, reviewer votes, open comments and merge conflicts, plus a verdict: Merge conflicts, CI failing, Changes requested, CI running, Build expired, Waiting for reviewers, CI unknown or Ready to merge. Tiles count each verdict. The checks refresh every minute while the tab is open, and Export works on the tab. No new PAT scope is needed (Code: Read).

## 3.5.1 - 2026-12-18

- **Enablers → Print / Save as PDF** printed only the first screenful, with a scrollbar. It now runs over as many pages as needed.

## 3.5.0 - 2026-12-18

- **Enablers:** **Print / Save as PDF** prints the tab, or saves it as a PDF, with a title, the summary and every enabler, in light colours.
- **Enablers report:** a new **Dependencies** section draws enablers → what they block → waiting tasks on this board as a Mermaid diagram. It shows as a picture in Azure DevOps wikis, GitHub and most Markdown editors.

## 3.4.0 - 2026-12-18

- New **Enablers** tab. It lists every active `[Enabler]` task in the project with a summary: totals by status, unassigned, how many block this board, and the oldest. Each enabler shows its status, assignee, what it blocks, the tasks on this board that wait on it, and its description. **Download report (.md)** saves it all as a Markdown report with name, ID, link, status and description. The Export menu works on this tab too.

## 3.3.0 - 2026-12-09

- The browser's **Back** and **Forward** buttons now work in the dashboard. They move between tabs, the Workload jump to a person's cards, and opened items, and restore the filter each step had. An open item is part of the address (`#board/1235`, `#timeline/1235`), so a link can point straight at it.

## 3.2.1 - 2026-12-09

- **Workload:** a short bar no longer hides its last segment. For someone with few items compared with the busiest person, the In Progress count after To Do could be cut off. A bar is now always wide enough to show every count.

## 3.2.0 - 2026-12-09

- **Workload** marks a person who has more than one task In Progress at once: the row turns amber and a pill such as "2 in progress" lists the tasks on hover. Blocked and In Review cards don't count.

## 3.1.0 - 2026-12-09

- A **bug** is now a task whose parent is a Bug, not a PBI. Such tasks get the Bug styling and label and count in the Bugs tile, the Workload bug column and the `bug` filter. They also sort into the Bug row of Type swimlanes and copy as `bugfix/<number>_`. Items of type Bug still count as bugs too.

## 3.0.0 - 2026-12-08

- **Breaking:** **In Review** now follows pull requests instead of the `In-Review` tag. A task or bug is In Review when it is In Progress, assigned, and has a linked pull request that is published (not a draft) and not yet completed or abandoned. Its age counts from the oldest such pull request, and the item details list its pull requests. In Review is no longer a drop target. Saved layouts and views with the old tag column are updated once, with a notice. Reading pull requests needs a PAT with the **Code: Read** scope; without it a note explains why In Review is empty.

## 2.5.0 - 2026-12-08

- A **copy** button next to each card's number puts a branch name on the clipboard: `features/<number>_` for tasks, `bugfix/<number>_` for bugs.

## 2.4.1 - 2026-12-07

- The **Help** guide is reordered from general to detailed. It starts with Setup, then a new **Overview**: what gets loaded and a tour of the screen and of a card. Next come **Columns and labels** and a new **Filter** section listing all keywords. Feature details and configuration follow, and maintainer topics (running locally, deploying, releases) come last.

## 2.4.0 - 2026-12-07

- New **Statuses** button next to Help. It opens a quick reference to the columns, what each means and when a card lands there, plus the labels and card markers. It describes the default configuration and says so when your board uses a custom layout.

## 2.3.0 - 2026-12-07

- The padlock also counts **enablers of the parent**. A task waits when its parent PBI has a predecessor that is a Task with `[Enabler]` in its title and isn't Done or Removed. The tooltip, item details and exports mark these as "enabler of parent #id".

## 2.2.0 - 2026-12-07

- Tasks that still wait for a **predecessor** (one that isn't Done or Removed) show an amber padlock with the number of open predecessors. Hover over it to see them. The item details list all predecessors, the filter keyword `waiting` shows only these tasks, and exports get a **Waiting on** column.

## 2.1.0 - 2026-12-07

- Cards show the **parent PBI** title in small muted text above the task title, linked to the PBI. The parent also appears in the item details, the Timeline and exports, the filter searches parent titles and numbers, and **Swimlanes → Parent** groups tasks by PBI.

## 2.0.0 - 2026-12-07

- **Breaking:** the board now follows **Tasks** only, with the states **To Do → In Progress → Done**. Removed tasks are left out, and Blocked and In Review still come from tags. The default work item types are `Task`. Tag columns reopen Done items as In Progress, and In Progress has the 7-day stuck limit.
- Saved settings and views that used the old default board (New, Approved, Committed, Resolved, Done; Tasks and Bugs) are migrated once on the first visit, keeping their badges. Custom layouts with other states are left alone.

## 1.8.0 - 2026-12-04

- **Change highlights**: cards that are new, moved, updated or have new comments since your last look are marked, with a summary bar, **Show only changed** (filter keyword `changed`) and **Mark as seen**. Your own edits are not highlighted.

## 1.7.0 - 2026-12-04

- **Export** in the header: copy the current tab (Board, Timeline, Progress or Workload) as Markdown or as a table for Excel and Sheets, or download it as CSV. The filter and swimlanes are respected.

## 1.6.0 - 2026-12-04

- **Item details**: click a card or a timeline item to open a side panel with its facts, description, repro steps, acceptance criteria and whole history, plus Open in Azure DevOps and Add comment. Ctrl+click the title or click the `#id` to go straight to Azure DevOps.

## 1.5.0 - 2026-12-04

- **Workload** tab: open items per person split by column, with bug and stuck counts. Click a person to filter the board to their items. New filter keyword `unassigned`.

## 1.4.0 - 2026-12-04

- **Swimlanes**: split the board into rows by assignee, priority or work item type, with sticky column headers, collapsible rows and per-row bug and stuck counts.

## 1.3.0 - 2026-12-04

- **Add comment…** in the card menu posts a plain-text comment to the item, e.g. why it is blocked. It needs editing turned on and a Read & Write PAT.

## 1.2.0 - 2026-12-04

- The version is shown in the header. Click it to see this changelog.
- Open pages notice a newer deployed version and offer to reload.
- Each deployment loads fresh scripts, so a reload never mixes old and new files.

## 1.1.0 - 2026-12-04

- Cards show how long they have been in their column. A column's `warnDays` flags cards stuck there, with a **Stuck** tile and a `stuck` filter keyword.
- **Saved views**: named setups of project, tag, work item types, layout and filter, plus a copyable board link (`?q=` prefills the filter).
- **Progress** tab: open, done and scope over 2, 4 or 8 weeks, with throughput and a forecast.

## 1.0.0 - 2026-12-04

- Kanban board of the work items with a given tag, with counts per column and badge.
- Extra statuses from tags: tag columns (Blocked, In Review) and badges (On hold, Urgent).
- PAT sign-in, custom instance URL and API version for Azure DevOps Server.
- Changing status from the board by drag and drop or the card menu.
- Timeline tab with comments, state and tag changes of the last 7 days.
- Bug highlighting, `serve.bat` for local use, and the README as in-app Help.

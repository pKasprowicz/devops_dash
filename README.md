# Tag Board

A Kanban dashboard for the Azure DevOps **Tasks** that carry a given tag, e.g. `release-42`. It runs entirely in your browser and is hosted on GitHub Pages, with no backend. To try it without a token, add `?demo` to the URL.

This guide is also available inside the dashboard: click **Help** or press `?`. It starts with setup and the big picture, then covers each feature in detail. Setting up your own copy and making releases are covered at the end.

## Setup

1. **Create a PAT** in Azure DevOps (User settings → Personal access tokens) with the scopes **Work Items: Read** and **Code: Read**. Code: Read is only used to read pull requests: the ones that put cards in In Review, and their CI checks, reviewers and comments on the Reviews tab. Without it the board works, but In Review and Reviews stay empty.
2. **Open the dashboard** and click **Settings**. Enter the organization, project, tag and the PAT.
   - By default the token is kept in `sessionStorage` and is gone when the tab closes. Tick "Remember token" to keep it in `localStorage` on this device.
   - The token is only ever sent to your Azure DevOps instance (`dev.azure.com` by default). Never commit a token to this repository.
   - For Azure DevOps Server or a `visualstudio.com` URL, see Custom instance URL.
3. **Share a board** with `?org=contoso&project=MyProject&tag=release-42`, or `?url=https://devops.example.com/tfs/DefaultCollection&project=…&tag=…` for a custom instance. Add `&q=stuck` to prefill the filter. **Views → Copy link to this board** builds this link for you. Each viewer still uses their own PAT. A saved PAT is only sent to the server it was entered for: a link that points to another server (another `url`, or another organization's host) doesn't send it, and asks you to enter a token for that server in Settings.

The board is read-only by default. To move cards and post comments from the board, see Changing status from the board.

## Overview

**What gets loaded:** every **Task** in the project that has your tag, except **Removed** ones. **Bugs are tasks too:** a task whose parent is a **Bug** (not a PBI) counts as a bug. It gets a red card edge and a **Bug** label, is counted in the **Bugs** tile and the Workload bug count, and the filter keyword `bug` shows it. Settings → Auto-refresh reloads the board every few minutes. Nothing is stored on a server: settings, views and the "last look" record stay in this browser, and the token is sent only to Azure DevOps.

**The screen, top to bottom:**

- **Header:**
  - **Views** switches between saved board setups.
  - **Filter** narrows what every tab shows.
  - **Refresh** reloads the board.
  - **Export** copies or downloads the current tab.
  - **Help** opens this guide and the changelog.
  - **Statuses** is a quick reference to columns, labels and card markers.
  - **Settings** holds the connection, layout and options.
  - The version next to the title opens the changelog. A banner offers a reload when a newer version is deployed.
- **Tabs:**
  - **Board** is the Kanban board.
  - **Timeline · last 7 days** shows recent comments, state and tag changes.
  - **Progress** charts open and done items over time.
  - **Workload** shows open items per person.
  - **Reviews** shows the CI checks, reviewers and comments of every pull request in In Review, with a verdict such as *CI failing* or *Ready to merge*.
  - **Enablers** lists every active `[Enabler]` task in the project and downloads them as a Markdown report.
  - **Me** shows what needs you: your pull requests in trouble, reviews waiting on you, mentions, and your stuck or blocked work. A red badge on the tab counts those items.
  - The browser's **Back** and **Forward** buttons move between tabs, the Workload jump to a person's cards, and opened items. Each step remembers its filter. The address shows the tab and the open item, e.g. `…/#board/1235`, so you can bookmark or share it.
- **Counters:** the total, a tile per column and per label, and **Stuck** and **Bugs** tiles. Below them a bar shows the column split and **Swimlanes** can split the board into rows.
- **Changes bar:** appears when cards changed since your last look.

**A card, top to bottom:**

- **Header row:**
  - `#id`, which opens the item in Azure DevOps.
  - A **copy** button that puts a branch name on the clipboard: `bugfix/1234_` for a bug (a task under a Bug), `features/1234_` for any other task. Type the rest of the branch name after the underscore.
  - The type, for anything that isn't a Task.
  - The real state, when a tag put the card in a column such as Blocked.
  - The priority, e.g. `P2`.
  - An amber **padlock** with a count when the task waits for predecessors.
  - On In Review cards, a **CI dot**: green passed, red failing, pulsing blue running, amber build expired, hollow grey no CI checks or unknown. Hover it for the checks.
  - The time in the column, e.g. `3d`. It turns into `⚠ 8d` with an amber outline when the card is stuck.
  - The **⋯** menu, when editing is on.
- **Change chips**, e.g. **Moved from To Do**, when the card changed since your last look.
- **The parent PBI's title** in small grey text, then **the task title**.
- **Labels** such as On hold or Urgent, then any other tags.
- **Footer:** the assignee, and when the item last changed.

Click a card to open its details: the description and the whole history.

## Columns and labels

The board follows the Task states **To Do → In Progress → Done**. A tag adds the **Blocked** column, and pull requests add **In Review**. With the default layout:

| Column | A card is here when |
|---|---|
| To Do | State is To Do, and it has no `Blocked` tag |
| In Progress | State is In Progress, it has no `Blocked` tag, and it isn't In Review |
| Blocked | Has the tag `Blocked` and the state isn't Done. The card also shows its real state, e.g. `To Do` |
| In Review | State is In Progress, someone is assigned, and a linked pull request is published (not a draft) and not yet merged (completed) or abandoned |
| Done | State is Done. Tags are ignored here, so a Done item tagged `Blocked` stays in Done |
| Other | The state matches no column. This column appears only when it has cards |

- **In Review** works the same for tasks and bugs. A card moves there by itself once its pull request is published, and back to In Progress once the pull request is completed or abandoned, or set back to draft. You can't drag a card into In Review, or from In Review back to In Progress. A `Blocked` tag still wins over In Review.
- **Labels** come from the tags `On-Hold` (On hold) and `Urgent`. They never move a card. They add a coloured label and have their own counter.
- **Removed** items are not loaded at all.
- Tag matching ignores case.

How In Review loads: for every open item (not in a final state), the board reads the item's links (`workitemsbatch` with `$expand=Relations`). It then reads each linked pull request (`…/_apis/git/repositories/{repo}/pullrequests/{id}`, up to 6 at once), which needs the **Code: Read** scope. Only assigned In Progress items with a published, active one go to In Review; the rest are read for the drafts list on the Reviews tab. If pull requests can't be read, a note says so, and those cards stay in In Progress.

The **Statuses** button shows this as a quick reference, together with the card markers. Columns, tags, labels and limits can be changed: see Board layout.

## Filter

The filter box in the header applies to every tab, the counters and exports. It matches any of these:

- an item number, with or without `#`;
- part of the title, assignee, state or a tag;
- the work item type, e.g. `task`;
- part of the parent PBI's title, or the parent's number (all its tasks);
- on the Timeline, also comment text and authors.

Keywords show cards with a marker:

| Keyword | Shows |
|---|---|
| `stuck` | cards over their column's time limit (see Card age and stuck cards) |
| `waiting` | cards with a padlock (see Waiting on predecessors) |
| `changed` | cards changed since your last look |
| `unassigned` | cards nobody is assigned to |
| `bug` | bugs: tasks whose parent is a Bug |

Add `&q=…` to a board link to prefill the filter. Saved views remember it.

## Card age and stuck cards

Each open card shows how many **working days** it has been in its current column, e.g. `6d`, or `5h` when it is less than a working day. Saturdays and Sundays don't count, so a card that moved on Friday afternoon is a few hours old on Monday morning, not three days. Public holidays do count. Hover over it to see the date.

- **State columns** count from the last state change (`Microsoft.VSTS.Common.StateChangeDate`).
- **In Review** counts from when the oldest open pull request was created.
- **Tag columns** (Blocked) count from when the tag was last added. That date comes from the item history, so the board loads it after the cards: one `…/workItems/{id}/updates` request per open item in a tag column, cached per item revision.
- Items in a final state (Done) show no age.

A column's `warnDays` in the layout sets when a card counts as **stuck**. A stuck card gets an amber outline and a `⚠ 6d` label, and the **Stuck** tile counts these cards. Type `stuck` in the filter to show only them. `warnDays` is in working days too. The defaults are In Progress 5 (a working week), Blocked 3 and In Review 3. Remove `warnDays` from a column to turn this off for it.

The age counts from the last change into the column. For example, an In Progress item that was Blocked and then unblocked still counts from when it became In Progress. If your process has no `StateChangeDate` field, state columns show no age.

## Parent PBI

Each card shows the title of its parent, usually the PBI, in small muted text above the task title. Hover over it to see the parent's type and number. Click it to open the parent in Azure DevOps.

The parent also appears:

- in the item details panel, above the title;
- in the Timeline, as `PBI title › task title`;
- in exports: a **Parent** column in tables and CSV, and before the task title in Markdown.

The filter also searches parent titles, and a parent's number (e.g. `1103`) shows all its tasks. **Swimlanes → Parent** groups the board by PBI.

How it loads: the tasks are read with their `System.Parent` field. Then one extra batch request (`workitemsbatch`, up to 200 ids each) reads the titles of all parents at once. A read-only PAT is enough, and parents may be in another project. If the parents can't be read, the board still loads, just without parent lines. Azure DevOps Server 2019 and older have no `System.Parent` field, so no parents are shown there.

## Waiting on predecessors

A task with at least one **predecessor** link to an item that isn't Done or Removed gets an amber padlock with a count in the top-right corner of its card. For example, a padlock with `2` means two predecessors are still open. Hover over the padlock to see each one's number, title and state.

- **Enablers of the parent count too.** If the task's parent (usually the PBI) has a predecessor that is a Task with `[Enabler]` in its title (any case), every task under that PBI waits on it as well. The tooltip and the item details mark these as "enabler of parent #id". Predecessors of the parent that are not `[Enabler]` tasks are ignored.
- "Done or Removed" means the layout's `finalStates` plus `excludeStates`. With the defaults, that is Done and Removed.
- A predecessor on the board uses its current column state, so moving it to Done removes the padlock from its successors right away. Other predecessors show their state from the last load.
- The item details panel lists all predecessors, with a padlock next to the open ones.
- Type `waiting` in the filter to show only cards with a padlock.
- Exports get a **Waiting on** column, and Markdown adds `waiting on #id` to each such item.

How it loads: one WIQL link query (`WorkItemLinks`, link type `System.LinkTypes.Dependency-Reverse`) finds the predecessor links of the shown tasks and of their parents. Then one batch request reads the predecessors' titles and states, even from other projects. A read-only PAT is enough. If either request fails, the board still loads, just without padlocks.

## What changed since your last look

When you come back to a board, or refresh it, cards that changed since you last looked are outlined and labelled:

- **New here:** the item joined the board (new, or newly tagged).
- **Moved from In Progress:** it is in another column now.
- **+2 comments:** it has new comments.
- **Updated:** anything else changed, e.g. the title, assignee or priority.

A bar above the counters sums it up, for example "Since Fri 10:42: 2 moved · 1 new · 1 left the board". Hover over the text to see which items left: they were done elsewhere, untagged or removed. **Show only changed** sets the filter to `changed`, which you can also type. **Mark as seen** clears the highlights.

How "last look" works:

- The board remembers each item's revision, column and comment count in this browser when you leave or reload the page, or click **Mark as seen**. Nothing is sent anywhere.
- Each organization, project and tag has its own record. The first visit to a board highlights nothing.
- With auto-refresh on, highlights add up until you mark them as seen, which suits a team screen.
- Changes you make from the board (moves, labels, comments) are not highlighted.
- In `?demo` mode every **Refresh** changes a few items, so you can try it.

New comments are counted with the `System.CommentCount` field. On servers without it, a new comment shows as **Updated**.

## Item details

Click a card, or an item in the Timeline, to open its details in a side panel. Click outside it, press Esc or ✕ to close it. The panel shows:

- **Facts:** column with the card's age, assignee, priority, iteration, created (and by whom), last change, predecessors, pull requests (with their status: Active, Draft, Completed or Abandoned), tags.
- **Description**, plus **Repro steps** for bugs and **Acceptance criteria** when filled in. These are shown as plain text: formatting and images are stripped for safety.
- **History:** every comment, state change and tag change, newest first. The first 15 are shown, then **Show all**.
- **Open in Azure DevOps**, and **Add comment…** when editing is on. A new comment appears in the history right away.

To go straight to Azure DevOps instead, click the `#id` on the card, or Ctrl+click (⌘+click) the title.

The open item is part of the address, e.g. `…/#board/1235` or `…/#timeline/1235`. The browser's **Back** closes the panel and **Forward** opens it again. Opening such an address shows the item once the board loads. If the item isn't on the board, the address falls back to the tab alone.

Opening an item makes three requests: the item with all its fields, `…/updates` and `…/comments`. The result is cached until the item changes, so reopening it is instant. A read-only PAT is enough.

## Mine only

**Mine only**, left of Swimlanes, shows only the cards assigned to you, the person set on the [Me tab](#me-tab). The counters and the progress bar count just those, the filter still applies, and **Export** on the Board exports only your items. Other tabs are not affected. The switch is kept in this browser, not in saved views or board links. Until you've set who you are, clicking it opens the Me tab.

## Swimlanes

Use **Swimlanes** under the counters to split the board into rows:

| Swimlanes | One row per | Order |
|---|---|---|
| None | (one board, the default) | |
| Assignee | person | by name, **Unassigned** last |
| Priority | priority value | Priority 1 first, **No priority** last |
| Parent | parent PBI | by title, **No parent** last |
| Type | work item type; tasks under a Bug count as **Bug** | **Bug** first, then by name |

The column headers stay at the top while you scroll. Each row title shows its item count and how many of its items are bugs or stuck. Click a row title to collapse or expand it, or use **Collapse all** / **Expand all**. Collapsed rows are remembered until the page reloads. The chosen grouping is saved in this browser.

The filter and editing work as usual. Dragging a card into another row's cell only changes its column, not its assignee, priority or type. On phones each row lists its non-empty columns one below the other.

## Saved views

A view is a named board setup: **project, tag, work item types, board layout and filter**. Organization, instance URL and token are shared by all views. Use the **Views** list in the header:

- **Save as new view…** stores the current setup under a name.
- Pick a view to switch to it. The board reloads when the project, tag, types or layout differ.
- When the current setup no longer matches the selected view, it shows **(changed)**. **Save changes to "…"** updates the view. **Rename** and **Delete** manage it.
- **Copy link to this board** copies a link with the project, tag and filter (see Setup). The layout is not in the link.

Views are stored in this browser only, next to the other settings.

## Timeline tab

The **Timeline · last 7 days** tab shows what happened to items that are **not done yet**, i.e. not in one of the layout's `finalStates`. It covers today and the six days before:

- **Comments**, shown as plain text. Formatting and images are stripped for safety.
- **State changes**, e.g. `To Do → In Progress`.
- **Tag changes**, e.g. `+ Blocked`, `− On-Hold`.

Use **Group by Day** for a chronological feed and **Group by Item** for each item's history. The item view also lists open items with **no activity** in the last 7 days. A bar chart shows activity per day. The checkboxes hide event types, and the filter box also searches comment text and authors. The timeline link is `…/#timeline`.

How it loads: the tab only fetches activity for open items changed in the last 7 days. Each such item needs two requests: `…/workItems/{id}/updates` and `…/workItems/{id}/comments`. Comments use the preview API: `7.1-preview.4`, or `preview.3` on older servers. Up to 6 requests run at once. Results are cached per item revision, so **Refresh** only fetches items that changed. A read-only PAT is enough.

## Progress tab

The **Progress** tab charts the last 2, 4 or 8 weeks of the tagged items:

- **Open**: items created by that day and not yet in a final state.
- **Done**: items that had reached a final state by that day.
- **In scope**: open plus done.

The tiles show items done and added in the range, the average done per week, and a **forecast**: when the open items would be done at that pace. The filter applies here too, so a person's name charts only their items.

The chart is rebuilt from each item's creation date and the date it was done. That is `Microsoft.VSTS.Common.ClosedDate`, or the last state change where the process doesn't set it. It needs no extra requests. It is an approximation:

- An item that was done and later reopened counts as open for the whole range.
- An item tagged after it was created counts from its creation date.
- Removed items (`excludeStates`) are not counted.

## Workload tab

The **Workload** tab lists everyone with open items, i.e. items not in a final state, most loaded first and **Unassigned** last. For each person it shows:

- a bar split by board column, e.g. 2 In Progress, 1 Blocked, 1 In Review, with the count in each part;
- the number of open items, bugs and stuck cards.

**Multitasking:** a person with more than one task in the **In Progress** column at the same time gets an amber row and a pill such as **2 in progress**. Hover the pill to see the tasks. Only cards in a plain In Progress column count: Blocked and In Review cards don't, even though their state is In Progress, and Unassigned is never marked. With a custom layout, any column that matches the state `In Progress` and has no `tags` and no `pullRequest` counts.

Above the table are the total open items, the number of people, the average per person and the unassigned count. The filter applies here too, so `stuck` shows who holds the stuck cards.

Click a person to show their items on the board. This puts their name in the filter. **Unassigned** uses the filter keyword `unassigned`, which you can also type yourself.

## Reviews tab

The **Reviews** tab is a CI and review dashboard for the **In Review** column. It has one row per open, published pull request of the items there. An item with two such pull requests gets two rows.

| Column | What it shows |
|---|---|
| Item · pull request | The item (opens Azure DevOps), the pull request link, repository, `source → target` branch, when it was opened and the assignee |
| CI checks | Build validation runs (from branch policies) and statuses that other systems post to the pull request, such as SonarQube or Jenkins. ✓ passed, ✗ failed, ⟳ running or queued, ⏱ the build expired and has to be queued again. Click a build to open its results. Other branch policies that aren't met yet, e.g. *Comment requirements*, are shown in grey. |
| Reviewers | Each reviewer's vote: ✓ approved (or approved with suggestions), … no vote yet, ✗ waiting for the author or rejected. Hover for details and whether the reviewer is required. |
| Comments | Open comment threads (active or pending), not counting system messages |
| Verdict | The first that applies: **Merge conflicts**, **CI failing**, **Changes requested**, **CI running**, **Build expired**, **Waiting for reviewers** (nobody approved yet, a required reviewer hasn't approved, or a branch policy isn't met), **CI unknown**, **Ready to merge**. Optional checks don't make CI fail. |

The rows are sorted by verdict, worst first, then oldest pull request first. Tiles at the top count pull requests per verdict. The filter searches item and pull request titles, numbers, people, repository, branches and the verdict, so `failing` or `ready` work as filters.

**Drafts:** below the table, a **Drafts** section lists the draft pull requests linked to any open item on the board, newest first. Each row shows the item and its state, the draft's link, repository, branches and age, its CI checks and open comments. Drafts never put a card in In Review; they're listed so you can see work that isn't up for review yet, and whether its CI passes.

**CI dot on cards:** the same checks give each In Review card on the board a dot next to its age (see *A card, top to bottom*).

**How it loads:** after every board load, when you open the tab, and every minute while it stays open, the dashboard reads for each pull request, published or draft (up to 6 at once):

- the pull request itself, for reviewers and merge conflicts;
- its policy evaluations (`…/_apis/policy/evaluations`), for build validation and other branch policies;
- its statuses (`…/pullRequests/{id}/statuses`);
- its comment threads.

That's four requests per pull request, all covered by the **Code: Read** scope. Older Azure DevOps Server versions without policy evaluations show only the posted statuses. If neither can be read, the checks show as *Unknown* and the verdict as *CI unknown*. Which pull requests are listed follows the board, so it changes on Refresh or auto-refresh.

## Enablers tab

The **Enablers** tab lists every active enabler in the project: each Task with `[Enabler]` in its title that isn't in a final or excluded state (by default Done and Removed). Unlike the other tabs, it isn't limited to your tag. It loads when you first open the tab and again on each refresh. Besides the enablers themselves, it reads the comments of each assigned enabler (one request each, 6 at a time) to find the assignee's latest one.

At the top are the number of active enablers, one tile per status, the unassigned count, how many enablers block tasks on this board, and how long the oldest one has been open. The enablers come in two groups: **Commented by the assignee**, by their latest comment, then **Not commented by the assignee**, by their last change; newest first in both. Click a group's heading to collapse or expand it. A collapsed group stays collapsed when the tab refreshes, and printing always shows both. The report uses the same order. Each enabler then shows:

- its number (opens Azure DevOps), name, **reported by** the person who created it, and status;
- the assignee, iteration and days since it was created;
- **Blocks:** its successors, usually PBIs;
- **Waiting on this board:** open tasks with your tag that wait on it, directly or through their parent PBI. Such enablers get an amber edge;
- **⚠ 8 wd** in amber next to the status when it has been **In Progress for more than a working week**: over 5 working days (Monday to Friday; public holidays aren't known) since it entered that state. Shorter stretches show as e.g. "2 working days in In Progress" in the grey line. "In Progress" means the states of your layout's In Progress column. If your process has no *State Change Date* field, the marker doesn't appear;
- a green **💬 Name** pill when **the assignee has commented** on it, with how long ago. A **blue dot** in the pill marks a comment that is new since your last look at the board. **Comments (N)** next to it opens a side panel with all its comments (the latest 200), newest first, the assignee's marked with a green edge;
- its description, as plain text.

The filter searches number, name, assignee, status, description and blocked items. The keywords `unassigned`, `waiting` (blocks a task on this board) and `stuck` (In Progress for more than a working week) work here too. A **Stuck > 1 week** tile counts them.

Below the active ones, **Closed** lists the finished enablers (in a final state, by default Done) that tasks on this board depend on: those that are a predecessor of a board task, or of its parent PBI or Bug. Enablers elsewhere in the project are left out. It shows one line each, newest first: number, name (without "[Enabler]"), when it was closed, who had it and how many board tasks it relates to. Hover a name for those tasks. The first 15 are shown, and **Show all** reveals the rest. The filter applies to it too, and a task number finds the enablers it relates to. The list comes from the predecessor links the board already reads; only the closed date and assignee are read in one extra request. Where a process has no *Closed Date* field, the date of the last change is used instead.

**Download report (.md)** saves a Markdown file named like `My_Project-enablers-2026-12-18.md`. It contains:

- a summary (totals by status and assignee, unassigned, blocking this board, oldest) and a table;
- a **Dependencies** diagram: enablers (amber) → what they block (blue) → tasks on this board that wait on them (red). It's written as a Mermaid flowchart, which Azure DevOps wikis, GitHub and most Markdown editors draw as a picture; elsewhere it shows as text. It covers at most the 25 most connected enablers;
- a section per enabler with its name, ID, link, status, who reported it, assignee, iteration, days open, working days In Progress (flagged past a week), what it blocks, which tasks on this board wait on it, the assignee's latest comment and the description.
- **Closed enablers** related to this board: one line each, like on the tab, with the tasks they relate to.

The filter applies to the report. **Export → Copy as Markdown** copies the same report.

**Print / Save as PDF** opens the browser's print dialog for the tab as you see it, filter included. Choose *Save as PDF* as the printer for a PDF. The printout has a title and scope line, the summary tiles and every enabler card, in light colours even in dark mode, without the header and buttons.

## Me tab

The **Me** tab collects what matters to one person, "me", without touching the filter.

**Who "me" is:** on first opening, the tab asks Azure DevOps who your token belongs to (its connection data, which any token can read) and uses that name. **Pick someone else…** chooses a person from the board instead, for example when your display name differs or to see a colleague's view; **Detect from my token** switches back. The choice is kept in this browser only, per Azure DevOps organization or instance. Board links and saved views never carry it. People are matched by display name, as in *Assigned To*.

At the top are tiles for *Needs you*, your open items, how many are in progress (amber when more than one), reviews waiting on you, and your enablers. Then:

- **Needs you**, most urgent first, one line each. Hover a line to see what it asks of you, for example "Review the pull request and approve, or ask for changes":
  - **CI failing**, **Changes requested** or **Merge conflicts** on your own pull requests;
  - **Review me:** active pull requests on this board where you're a reviewer without a vote yet, required ones first;
  - **Mentioned:** comments from the last 7 days that @mention you, on your open items and on enablers;
  - **New comment:** other people's comments on your open items since your last look (a blue dot marks new mentions too);
  - **Stuck:** your cards past their column's limit, and your enablers more than a working week In Progress;
  - **Blocked:** your items waiting on an open predecessor that you can act on: one assigned to you, or one that is stuck (an enabler past a working week, a card past its column's limit). Waiting on someone else's work that moves normally isn't listed; it shows as the 🔒 lock on the item under My work.
- **My work:** your open items as small cards by column, with the usual age, padlock and CI markers.
- **Enablers assigned to me**, flagged when stuck or when you haven't commented in 5 days or more, and **Enablers I reported**, with their status, assignee and the 💬 pill when the assignee has commented.

Clicking an item opens its details; clicking an enabler, or a comment on one, opens its comments. The **Me** tab badge counts *Needs you* and is visible from every tab; once you've set who you are, enablers load with the board so the count includes them. The browser tab title shows the same count in front, e.g. "(3) release-42 · Tag Board", so you see it while the dashboard sits in a background tab.

**What it reads:** almost everything comes from what the board, the Reviews checks and the Enablers tab already load. For mentions and new comments, it reads the comments of your open items (one request each, 6 at a time; only items that changed since are read again). Pull requests count only when they're linked to an item on this board. Enablers load when you open the Me tab.

## Export

**Export** in the header exports what the current tab shows, with the filter applied:

- **Copy as Markdown**, for a stand-up note, an email, a Teams message or a wiki page. Item numbers link to Azure DevOps.
- **Copy as table (Excel, Sheets)** copies tab-separated rows. Pasting them into a spreadsheet fills the cells directly, whatever the list separator of your locale.
- **Download CSV** saves a comma-separated, UTF-8 file named like `release-42-board-2026-12-04.csv`.

| Tab | Markdown | Table and CSV columns |
|---|---|---|
| Board | Items under each column, or under each swimlane and column, with the parent before each title | ID, title, parent, type, state, column, lane (with swimlanes), assignee, priority, tags, days in column, stuck, waiting on, changed, URL |
| Timeline | Events grouped by day; comments shortened to 300 characters | Date, kind, ID, title, author, details |
| Progress | The tile figures and a table per day | Date, open, done, in scope |
| Workload | The per-person table | Person, one column per board column, open, bugs, stuck |
| Reviews | One line per pull request with its verdict, CI checks, reviewers and open comments, then the drafts | Item, title, assigned to, PR, PR title, repository, branches, opened, CI checks, reviewers, open comments, verdict, PR link |
| Enablers | The full report: summary, table, a section per enabler with its description | ID, name, status, assigned to, iteration, days open, blocks, waiting on this board, link, description |
| Me | What needs you, then your open items | Kind, reference, item, what, note |

Cells that start with `=`, `+`, `@` or `-` (followed by text) get a leading `'`, so a spreadsheet doesn't run them as formulas. Exports are built in the browser and nothing is uploaded. The Timeline exports the activity that has loaded so far.

## Changing status from the board

Editing is off by default. To turn it on, tick **Allow changing status from the board** in Settings and use a PAT with **Work Items: Read & Write**. Then you can:

- **Drag a card** to another column, or
- open the card's **⋯ menu** and pick **Move to…**. The menu also works with the keyboard and on touch screens. It has switches for **badges** too (e.g. On hold, Urgent).
- pick **Add comment…** in the same menu to write a comment, e.g. why an item is blocked. See Comments below.

What a move changes in Azure DevOps:

| Target | Change |
|---|---|
| State column (e.g. In Progress) | Sets `System.State` to the column's first state (unless the item already has one of its states) and removes all status tags |
| Tag column (e.g. Blocked) | Removes the other status tags and adds this column's tag. If the item is in a final state (Done), it also sets the column's `state` (`In Progress` by default), reopening the item |
| Badge toggle | Adds or removes that one tag |
| In Review | Not a drop target: cards get there through their pull requests. A card in review can't be moved back to In Progress either, but it can go to To Do, Blocked or Done |
| Other | Not a drop target |

The card moves right away. If Azure DevOps rejects the change, the card goes back and the error is shown. For example, the process may not allow that state transition or may require a field. Each update includes the item revision it was based on. So if someone else changed the item after the board loaded, the update fails with "refresh and try again" instead of overwriting their change. Changes are recorded in the item's history under the PAT owner's name.

In `?demo` mode changes are applied locally only.

### Comments

**Add comment…** opens a box for a plain-text comment. Press **Post comment** or Ctrl+Enter. The comment:

- shows in the item's **Discussion** in Azure DevOps and in the Timeline tab;
- is posted under the PAT owner's name, like status changes;
- keeps line breaks, but HTML and formatting are posted as typed text.

It uses the comments API (`POST …/workItems/{id}/comments`, `7.1-preview.4`, or `preview.3` on older servers) and needs the same Read & Write PAT. A comment creates a new revision, so the board then re-reads that item, and later moves still pass the revision check. If posting fails, the text stays in the box together with the error.

## Board layout

You can edit the layout as JSON under **Settings → Board layout**. Columns and labels describes what the defaults do. This is the default layout:

```json
{
  "excludeStates": ["Removed"],
  "finalStates": ["Done"],
  "columns": [
    { "id": "todo",       "title": "To Do",       "states": ["To Do"],       "color": "#6b7a90" },
    { "id": "inprogress", "title": "In Progress", "states": ["In Progress"], "color": "#2f6fdb", "warnDays": 5 },
    { "id": "blocked",    "title": "Blocked",     "tags": ["Blocked"],   "state": "In Progress", "color": "#d23b3b", "warnDays": 3 },
    { "id": "review",     "title": "In Review",   "states": ["In Progress"], "pullRequest": true, "color": "#c27c0e", "warnDays": 3 },
    { "id": "done",       "title": "Done",        "states": ["Done"],        "color": "#2e9b5f" }
  ],
  "badges": [
    { "tag": "On-Hold", "label": "On hold", "color": "#8a6fd1" },
    { "tag": "Urgent",  "label": "Urgent",  "color": "#d2551e" }
  ]
}
```

What each part does:

- **State columns** (`states`) match the Azure DevOps `System.State`.
- **Tag columns** (`tags`) take priority over state columns. If an item has tags for several tag columns, the first one in the list wins.
- Tag columns are ignored for items in `finalStates`.
- A **pull request column** (`"pullRequest": true` with `states`) holds the assigned items in those states that have a published, unmerged pull request. It takes priority over state columns, but tag columns win over it.
- A tag column's optional `state` is only used when editing. It is the state a Done item gets when moved into that column.
- A column's optional `warnDays` marks cards that stay in it that many working days as stuck (see Card age and stuck cards).
- `finalStates` mark work as finished: no age, not open in Workload, Progress and Timeline, and not blocking successors.
- **Badges** never move a card. They add a label and have their own counter.
- Items whose state matches no column go to an **Other** column, which appears only when it has items.
- Items in `excludeStates` are left out of the query entirely.

Only Tasks are loaded by default. The board can show other types: edit **Work item types**, for example `Task, Bug`, and add the states those types use to a column. Leaving the field empty loads every type. A loaded item of type Bug also counts as a bug, like a task under a Bug.

If your browser already has a saved layout, it keeps using it after an update. Click **Reset layout to defaults** in Settings to get the current defaults, including `warnDays`.

**Upgrading from 2.x:** version 3.0 replaced the `In-Review` tag column with the pull request rule. On the first visit after the update, a saved column whose only tag is `In-Review` becomes a pull request column with the same title, colour and `warnDays`. The same happens in saved views, and a notice confirms the change once. Items that still carry the `In-Review` tag just show it as an ordinary tag.

**Upgrading from 1.x:** version 2.0 replaced the old default board (New, Approved, Committed, Resolved, Done; Tasks and Bugs). On the first visit after the update, a saved layout built on those states is replaced by the new default, keeping its badges. The same happens to saved views, and the old default types become `Task`. Layouts that use other states are left alone. A notice confirms the change once.

## Custom instance URL

The URL defaults to `https://dev.azure.com/{organization}`. To use another instance, open **Settings → Custom instance** and enter its **Instance URL**. When an instance URL is set, the organization field is ignored.

| Instance | Instance URL | API version |
|---|---|---|
| Azure DevOps Services (legacy URL) | `https://contoso.visualstudio.com` | `7.1` |
| Azure DevOps Server 2022 | `https://devops.example.com/tfs/DefaultCollection` | `7.0` |
| Azure DevOps Server 2020 | `https://devops.example.com/tfs/DefaultCollection` | `6.0` |

Requirements for self-hosted servers:

- **HTTPS.** GitHub Pages is served over HTTPS, so browsers block calls to `http://` servers (mixed content).
- **CORS.** The browser calls the server directly, so the server must answer cross-origin requests from your Pages origin (`https://<you>.github.io`). It must allow the `Authorization` and `Content-Type` headers and, for editing, the `PATCH` method. On IIS, add the response headers in the site's configuration or put a reverse proxy in front of it. Without this, the dashboard reports "Could not reach Azure DevOps".
- **PATs enabled.** The server must have PATs enabled, which requires HTTPS.

## Troubleshooting

- **"Azure DevOps rejected the token"**: the PAT is wrong, expired, or lacks Work Items: Read. Check too that it was created for the right organization, or for "All accessible organizations".
- **"Could not reach Azure DevOps"**: usually a typo in the organization name. An org policy that blocks PATs or restricts access by IP or conditional access can also cause it. For a self-hosted server, check HTTPS and CORS (see Custom instance URL).
- **Empty board**: check the tag spelling and the work item types.
- **In Review stays empty**: the PAT needs the **Code: Read** scope, and the item must be In Progress, assigned and linked to a published pull request (Development section of the work item). A note under the header says when pull requests couldn't be read.
- **No parent lines or padlocks**: the extra lookups failed or the server is older than Azure DevOps Server 2020. The rest of the board still works.

## Running locally

ES modules don't load over `file://`, so the site needs a local web server. On Windows, double-click **`serve.bat`** or run it from a terminal:

```bat
serve.bat                    :: http://localhost:8080, opens the browser
serve.bat 8081               :: another port
serve.bat 8080 --no-browser
```

It needs Python 3 (the `py` launcher or `python`) and runs [`tools/serve.py`](tools/serve.py). That script serves `site/` (plus this README and the changelog for the Help dialog) on `127.0.0.1` only, with browser caching turned off, so edits show up on a normal reload. On other systems run `python3 tools/serve.py` directly. Press Ctrl+C to stop. Add `?demo` to the URL to try it without a token.

### Tests

The tests in [`tests/`](tests) need Node.js 22 or newer and nothing else (no install, no build):

```powershell
node --test "tests/*.test.js"
```

They cover the Me tab's *Needs you* rules: which pull requests, reviews, mentions, comments, stuck and blocked items are listed, in what order, and that each line has its tooltip. [`tests/setup.js`](tests/setup.js) stands in for the browser's `DOMParser` and storage.

## Deploying to GitHub Pages

1. Push this repository to GitHub on the `main` branch.
2. Go to **Settings → Pages → Build and deployment** and set the source to **GitHub Actions**.
3. The workflow in `.github/workflows/pages.yml` publishes the `site/` folder on every push to `main`, after checking every module's syntax and running the tests; if either fails, nothing is published. It also copies this README and the changelog into the site for the **Help** dialog and stamps the build (see Versions and releases).

## Versions and releases

The version lives in [`site/js/version.js`](site/js/version.js) and follows [semantic versioning](https://semver.org). Bump the minor version for new features and the patch version for fixes. Every change is listed in [`CHANGELOG.md`](CHANGELOG.md). The dashboard shows the changelog under **Help → What's new**, or when you click the version in the header.

**Making a release:**

1. While working, add a line for each change under `## Unreleased` in `CHANGELOG.md`.
2. Run `python tools/release.py minor` (or `patch`, `major`, or an exact `1.4.0`). It needs a clean working tree and a non-empty Unreleased section. It then:
   - sets `VERSION` in `version.js`;
   - turns `## Unreleased` into `## 1.4.0 - <date>` and opens a new empty Unreleased section;
   - commits as `chore: release v1.4.0` and creates the annotated tag `v1.4.0`.
3. Push with `git push --follow-tags`. Nothing is pushed by the script.

**What a deployment adds:** the Pages workflow runs [`tools/stamp_build.py`](tools/stamp_build.py) on its copy of the site. It:

- writes the commit and build time into `version.js`, shown in the version's tooltip;
- writes `version.json` with the version, commit and build time;
- adds `?v=<commit>` to every script and the stylesheet. GitHub Pages caches files for 10 minutes, so without this a reload just after a deployment could mix old and new files.

**Update notice:** an open dashboard checks `version.json` after each load or refresh, when the tab becomes visible again, and every 15 minutes. If a newer deployment is live, a banner offers **Reload** and **What's new**. **Later** hides it until the next deployment. Local copies have no build info and skip the check.

Every push to `main` deploys, released or not. The version only changes when you run the release script, so a newer build of the same version shows as "a newer build of version 1.2.0".

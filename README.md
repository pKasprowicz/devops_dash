# Tag Board

A static Kanban dashboard for Azure DevOps work items that carry a given tag. It runs entirely in the browser and is hosted on GitHub Pages, with no backend.

- Loads every work item in a project tagged with your tag (Tasks by default).
- Shows a Kanban board plus counts per column and per badge.
- Extra statuses come from tags: a tag can move a card into its own column (`Blocked`, `In-Review`) or just add a badge (`On-Hold`, `Urgent`).

Try it without a token by adding `?demo` to the URL.

## Setup

1. **Create a PAT** in Azure DevOps (User settings → Personal access tokens) with only the **Work Items: Read** scope.
2. **Open the dashboard** and click **Settings**. Enter the organization, project, tag and the PAT.
   - By default the token is kept in `sessionStorage` and is gone when the tab closes. Tick "Remember token" to keep it in `localStorage` on this device.
   - The token is only ever sent to your Azure DevOps instance (`dev.azure.com` by default). Never commit a token to this repository.
3. **Share a board** with `?org=contoso&project=MyProject&tag=release-42`, or `?url=https://devops.example.com/tfs/DefaultCollection&project=…&tag=…` for a custom instance. Each viewer still uses their own PAT.

## Custom instance URL

The URL defaults to `https://dev.azure.com/{organization}`. To use another instance, open **Settings → Custom instance** and enter its **Instance URL**. When an instance URL is set, the organization field is ignored.

| Instance | Instance URL | API version |
|---|---|---|
| Azure DevOps Services (legacy URL) | `https://contoso.visualstudio.com` | `7.1` |
| Azure DevOps Server 2022 | `https://devops.example.com/tfs/DefaultCollection` | `7.0` |
| Azure DevOps Server 2020 | `https://devops.example.com/tfs/DefaultCollection` | `6.0` |

Requirements for self-hosted servers:

- **HTTPS.** GitHub Pages is served over HTTPS, so browsers block calls to `http://` servers (mixed content).
- **CORS.** The browser calls the server directly, so the server must answer cross-origin requests from your Pages origin (`https://<you>.github.io`) and allow the `Authorization` header. On IIS, add the response headers in the site's configuration or put a reverse proxy in front of it. Without this, the dashboard reports "Could not reach Azure DevOps".
- **PATs enabled.** The server must have PATs enabled, which requires HTTPS.

## Board layout

You can edit the layout as JSON under **Settings → Board layout**. These are the defaults for the Agile process:

```json
{
  "excludeStates": ["Removed"],
  "finalStates": ["Closed"],
  "columns": [
    { "id": "new",     "title": "New",       "states": ["New"],    "color": "#6b7a90" },
    { "id": "active",  "title": "Active",    "states": ["Active"], "color": "#2f6fdb" },
    { "id": "blocked", "title": "Blocked",   "tags": ["Blocked"],  "color": "#d23b3b" },
    { "id": "review",  "title": "In Review", "tags": ["In-Review"],"color": "#c27c0e" },
    { "id": "closed",  "title": "Closed",    "states": ["Closed"], "color": "#2e9b5f" }
  ],
  "badges": [
    { "tag": "On-Hold", "label": "On hold", "color": "#8a6fd1" },
    { "tag": "Urgent",  "label": "Urgent",  "color": "#d2551e" }
  ]
}
```

Placement rules:

- **State columns** (`states`) match the Azure DevOps `System.State`.
- **Tag columns** (`tags`) take priority over state columns. If an item has tags for several tag columns, the first one in the list wins.
- Tag columns are ignored for items in `finalStates`, so a closed task tagged `Blocked` still shows as Closed.
- **Badges** never move a card. They add a label and have their own counter.
- Items whose state matches no column go to an **Other** column, which appears only when it has items (for example `Resolved` on Bugs).
- Items in `excludeStates` are left out of the query entirely.
- Tag matching ignores case.

To include Bugs or User Stories, list them under **Work item types**, for example `Task, Bug`. Then add any extra states such as `Resolved` to a column.

## Deploying to GitHub Pages

1. Push this repository to GitHub on the `main` branch.
2. Go to **Settings → Pages → Build and deployment** and set the source to **GitHub Actions**.
3. The workflow in `.github/workflows/pages.yml` publishes the `site/` folder on every push to `main`.

## Running locally

ES modules don't load over `file://`, so serve the folder:

```bash
python -m http.server 8080 --directory site
```

Then open <http://localhost:8080/?demo>.

## Troubleshooting

- **"Azure DevOps rejected the token"**: the PAT is wrong, expired, or lacks Work Items: Read. Check too that it was created for the right organization, or for "All accessible organizations".
- **"Could not reach Azure DevOps"**: usually a typo in the organization name. An org policy that blocks PATs or restricts access by IP or conditional access can also cause it.
- **Empty board**: check the tag spelling and the work item types.

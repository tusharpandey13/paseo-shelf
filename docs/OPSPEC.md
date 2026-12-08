# Shelf opspec

Shelf is a Paseo plugin that replaces the default sidebar list with Paseo's own list plus a few additions: a host badge on project rows, user-defined colored groups, multi-select, and an Archived section that holds every archived project, workspace and agent with a restore action.

This document covers the system analysis, user and agent journeys, design, implementation plan, tests (unit, end-to-end, chaos, journeys) and release side effects.

Source references point at Paseo `main` at commit [`3bc7175`](https://github.com/getpaseo/paseo/tree/3bc71755594cf56b197c13d533934432cbb9f2f9) (version 0.19.1). `P/` below stands for `https://github.com/getpaseo/paseo/blob/3bc71755594cf56b197c13d533934432cbb9f2f9/packages/`.

## 1. Goals and non-goals

Goals:

- G1 Machine view: a project row shows which host it lives on, and the list can be split into one section per host, with live connection state.
- G2 Groups: the user creates named, colored, ordered groups and files projects into them; a project belongs to at most one group per scope; ungrouped projects fall into "Other".
- G3 Archive: the last section of the list opens one list of archived projects, workspaces and agents across all connected hosts, searchable, with restore where Paseo supports it.
- G4 Works on desktop, web and mobile (compact layout), in light and dark themes.
- G5 Never loses user data: Shelf only hides, groups and calls Paseo's own archive and restore operations. It never deletes a project, workspace or agent.

Non-goals:

- Changing the daemon's data model or the built-in sidebar.
- Syncing state through third-party services.
- Deleting or purging archived items.

## 2. System analysis

### 2.1 What Paseo offers a plugin

| Capability | Fact | Evidence |
| --- | --- | --- |
| Replace the sidebar | `client.addSidebarView` registers a view selectable under Settings > Sidebar > Sidebar view. Header, plugin header items, callout and footer stay. A throwing view shows a placeholder with "Use default view". Available since Paseo 0.16.0. | [sidebar-views.md](https://github.com/getpaseo/paseo/blob/3bc71755594cf56b197c13d533934432cbb9f2f9/public-docs/plugins/sidebar-views.md), `plugin-examples/sidebar-views` |
| Entity queries | `useProjects`, `useWorkspaces`, `useAgents`, `useTerminals` return refs (`kind`, `hostId`, `id`, cross-host `key`) with `hosts`, `where`, `orderBy`, `groupBy`. | sidebar-views.md |
| Hosts | `useHosts()` returns `{ serverId, label, status }` for every configured host, online or not. | sidebar-views.md |
| Workspace actions | Workspace handle: `setTitle`, `setMetadata`, `setPinned`, `setLabel`, `archive`. No restore. | `P/client/src/index.ts` (PaseoWorkspaceHandle) |
| Agent actions | Agent handle `reload()` calls `refreshAgent`, which unarchives an archived agent on the daemon. | `P/client/src/index.ts#L1287`, `P/app/src/hooks/use-unarchive-agent.ts#L36` |
| Project actions | Project API has `list` and `subscribe`; handle has `open` and `createWorkspace`. No rename, archive or remove. | `P/client/src/index.ts#L255` |
| Navigation | `navigation.openWorkspace`, `openAgent`, `openTerminal`, `openProject`; closes the compact sidebar. | sidebar-views.md |
| Settings documents | `scope: "device"`: stored in the app's AsyncStorage per installation, revision-checked, not synced between devices. `scope: "host"`: JSON file on the daemon, atomic writes, needs `daemon.manage`. No size limit found. | `P/app/src/plugins/settings/device.ts` |
| UI kit | React Native primitives only; no menu, drag or gesture-handler module. | sidebar-views.md "Match the app's density" |

### 2.2 Gaps that shape the design

1. No project archive exists in Paseo. The only project operation is removal, which archives the project's active workspaces and then deletes the project record (`P/server/src/server/session.ts#L4496`). After removal, workspace recovery for that project returns `project_not_found`. Shelf therefore implements "archive project" as its own state (hide the project, optionally archive its workspaces through Paseo) and never calls project removal.
2. Plugin queries skip archived entities. `useAgents` filters out agents with `archivedAt` (`P/app/src/plugins/client-state/source.ts#L105`); workspace snapshots carry no archived state.
3. Archived agents are listable through the SDK: `paseo.agents.list({ filter: { includeArchived: true } })` returns entries with `archivedAt` and workspace placement.
4. Archived workspaces have no list API. The app derives them from archived-agent history minus active workspace ids (`P/app/src/archived-workspaces/internal/group.ts#L44`). Shelf uses the same derivation. A workspace archived with no agents is invisible to both.
5. Workspace restore exists on the daemon (`workspace.recovery.inspect`, `workspace.recovery.restore`, `workspace.archive.undo`) but only on the internal `DaemonClient` (`P/client/src/daemon-client-core.ts#L4260`), not on the plugin SDK. Shelf restores workspaces by navigating to the workspace route, which shows Paseo's own Restore or Unarchive screen.
6. Disconnected hosts drop out of plugin queries (`P/app/src/plugins/client-state/connected-hosts.ts#L24`). Shelf keeps a device-side snapshot of each host's projects so a machine section stays visible, greyed, while its host is disconnected.
7. Plugin snapshots omit the `projectKey` the default sidebar uses to merge one repository across hosts (`P/app/src/projects/workspace-structure.ts`). Shelf derives its own project identity (section 4.2).
8. The default sidebar already has host, project and label filters, pinning, manual project order and group-by-status. Shelf keeps parity with those it replaces (section 3.3) so switching views loses nothing.
9. On mobile the plugin slot receives no parent gesture ref (`P/app/src/components/left-sidebar.tsx#L652`). Shelf avoids horizontal pan gestures; it uses tap and long-press only.

### 2.3 Upstream changes that would remove workarounds

Each is small, optional for Shelf v1, and independently useful to other plugins. Shelf feature-detects each one and falls back to the v1 path.

- U1 `PaseoWorkspaceHandle.restore()` and `undoArchive()` wrapping the existing daemon messages.
- U2 `includeArchived` option on `useWorkspaces` and `useAgents`, with `archivedAt` in snapshots.
- U3 `projectKey` on plugin project snapshots.

## 3. Product design

Wireframes for each screen live in `design/shelf-v3/`, with measurements from Paseo's source in `SOURCE-SPEC.md`. Shelf draws Paseo's own sidebar list, with the same sizes, colors, fonts, icons and wording, and adds only what the list below names. A plugin sidebar view replaces the part under Paseo's "New workspace" and "Search" rows and above its footer, so those rows and the footer stay Paseo's.

### 3.1 Layout

```
Pinned                           (collapsible; pinned workspaces, led by their project tile)
Workspaces                  [⚙]  (Display preferences button)
  [W] work              ▭  (project row: tile, name, host icon, + and ⋮ on hover)
  [H] owner/repo        Server
Work                             (group row: colored folder on a faint wash of the color)
  [W] work
Personal
Other
Archived                      18 (last section; opens the archive list)
```

In the Host grouping the "Workspaces" header gives way to one section header per host (icon, name, chevron), and the first one carries the Display button.

### 3.2 Features

| Id | Feature | Behavior |
| --- | --- | --- |
| F1 | Host sections | The Grouping option "Host" (rows carry no host badge there) splits the list into one section per host, ordered by the user. Headers show an icon (Server, or Laptop when the name suggests one), the name and a chevron that shows on hover, or always by touch. A disconnected host's section stays, dimmed, with cached project rows. Long-press or right-click a header for Rename, Icon, Move up and Move down. |
| F2 | Host badge | Project rows show only the host's icon (Server or Laptop 12, muted) at the far right, just before the actions; the host name is its accessible label. Workspace rows keep Paseo's badge, icon and name under the title, except inside an expanded project, whose row already names the host. It is hidden when there is one host, and for the host this device runs on, which the user names under Display, Shelf, "This device's host". Paseo's plugin API does not say which host is local. Show, Host turns the badge off. |
| F3 | Groups | Grouping option "Groups". A group is a row drawn like Paseo's status-group row: a folder icon in the group's color on a faint wash of that color, no indent and no rail under it, and 16px of space above each group that follows another row. Colors come from Paseo's project-tile palette, and a new group takes the next unused one. Ungrouped projects go under "Other". Chevron and ⋮ show on hover (Rename, Color, Auto-filing rules, Move up, Move down, Delete group). Delete asks first and returns the projects to Other. Order changes through Move up and Move down, because a plugin has no drag support. |
| F4 | Project rows | Paseo's row: tile with a status badge, name, trailing + (new workspace through `navigation.openProject`) and ⋮ on hover or always by touch. Expanding shows workspace rows (status, title, last activity, host and branch), nested under their parent workspace when the host reports one. Long `owner/repo` names cut the owner first, so the repo stays visible. |
| F5 | Project menu | The ⋮ and right-click menu (a right-click opens it at the pointer; the row keeps its hover wash while it is open): New workspace, Rename (a display name Shelf keeps, with "Reset name to …" to go back; Paseo's own project name is unchanged), Copy path, the groups listed inline under "Move to group" (each group, Other, "New group…"), and "Archive project". Paseo's own items that need app internals (project settings, open in new window, remove) are not available to a plugin, so they are absent. |
| F5b | Workspace menu | Paseo's workspace menu, from ⋮ (it takes the time's place while a pointer hovers the row), right-click, or long press by touch: Copy path, Copy branch name (when there is one), Rename (Paseo's inline field), Pin or Unpin, Archive. Mark as read, labels, open folder and select need app internals, so they are absent. |
| F6 | Archive project | A dialog with one option, "Also archive its N active workspaces" (default off), says that worktree checkouts Paseo created for them are removed, as with Paseo's own archive. The project is hidden in Shelf and listed under Archived. Restoring unhides it in its group. |
| F7 | Multi-select | ⌘-click (Ctrl-click off a Mac) or ⇧-click on a project row, or a long press by touch, starts Paseo's selection mode: a checkbox in the leading slot, ⇧-click for a range from the anchor, a plain click to toggle, Escape or × to leave. The sidebar toast shows "{n} selected", a Group button and an icon-only Archive button. Archive here hides the projects in Shelf and never touches workspaces. |
| F7b | Text size | Display, Shelf, Text size: 12 to 18 px, default 15. Paseo does not pass its Interface size to plugins, so the user sets it to match. Sizes scale as in Paseo: base equals the setting, small text is 12 × size / 14, rounded; line heights stay fixed. Status colours and the running ring copy Paseo's values for the same reason. |
| F8 | New group | "New group…" (project menu, selection toast or Display, Shelf) adds a row with Paseo's inline rename field, named in place. Enter or leaving the field creates the group and files the chosen projects into it. An empty name or Escape cancels. The first group switches Grouping to Groups. |
| F9 | Archived section | The last row of the list, with the total count. It opens the archive list in the same panel: a back row, a search field, then Projects, Workspaces and Agents sections. Each row ends with a text button: Restore (projects, workspaces) or Unarchive (agents). |
| F10 | Auto-filing rules | Optional rules per group (path prefix, glob or name). New projects matching a rule land in that group. Rules never move a project the user filed by hand. |
| F11 | Export and import | Display, Shelf, Export layout and Import layout copy the layout as JSON, so a layout moves between devices when device storage is used. |

### 3.3 Display menu

Paseo's Display menu, with the same surface, rows and checks. Grouping gains Groups and Host next to Project and Status. Project stays the default, so the list looks like Paseo's own until the user opts in. Sort (Manual, Created, Last prompt) shows under Project grouping. Title, Show (Branch, Host, Last activity) and Host (a filter, with more than one host) follow Paseo's rows. One row is Shelf's: "Shelf ›" holds New group, This device's host, the storage choice and Export and Import. Sub-pages replace the menu's content in place instead of opening a flyout. By touch the same pages open in a sheet. Paseo's Project filter, Labels and "Show background" are not built. Manual sort is name order, because the list has no drag handle.

### 3.4 Parity with the default sidebar

Shelf keeps: pinned workspaces, status marks (idle dot, unread dot, running ring, needs-input alert), the new-workspace button, nesting by parent workspace, Status grouping, a host filter, and the open-project flow. There is no search field and there are no mode buttons. The user returns to Paseo's own list by choosing Default view in Settings, Sidebar.

## 4. Architecture

### 4.1 Components

Client-only plugin. No server entry in v1: every daemon operation goes through `usePaseo()` and ref handles, so Shelf runs no code on any daemon.

```
index.client.tsx        registers view, archive screen, command center items
client/view.tsx         the sidebar view: list assembly, selection, naming a group
client/rows.tsx         project, workspace and group rows
client/menus.tsx        Display, project, group and host menus (client/menu.tsx holds the popover and sheet)
client/archive-view.tsx the archive list, in the sidebar and as a full screen
client/store.tsx        layout store over settings documents, device edits kept across a host outage
shared/schema.ts        zod schema of the layout document, migrations
shared/identity.ts      project identity and auto-filing rule matching (pure)
shared/archive.ts       archived-workspace derivation (pure)
```

### 4.2 Project identity

A project is identified by `hostId + rootPath` (stable across restarts). When U3 exists, `projectKey` is used to merge one repository across hosts in By group mode; without it, Shelf merges by repository folder name only when the user opts in per project ("Same project as...").

### 4.3 State

One layout document, schema-versioned:

```ts
{
  version: 1,
  mode: "project" | "status" | "groups" | "host",
  hosts: { [hostId]: { order: number, icon: HostIcon, alias?: string } },
  groups: [{ id, name, color, order, collapsed, rules?: Rule[] }],
  placement: { [projectId]: groupId },          // projectId = hostId + ":" + rootPath
  archivedProjects: { [projectId]: { at: string, displayName: string } }
}
```

Storage choice (setting, default **home host**):

- Home host: the layout lives in a `scope: "host"` settings document on one chosen host, so every device connected to that host sees the same groups and archive. Requires the plugin on that host and `daemon.manage`. Display choices, collapse state and the host project snapshots stay in a `scope: "device"` document, and the archive cache has a device document of its own.
- Device only: everything in `scope: "device"`. Nothing leaves the device.

Writes use the revision API. On a conflict Shelf re-reads, reapplies the user's single operation (operations are small and commutative: move, rename, archive) and retries up to 3 times, then shows a non-blocking error.

### 4.4 Archive derivation

1. For each online host, `paseo.agents.list({ filter: { includeArchived: true } })` (paged), keep entries with `archivedAt`.
2. Archived workspaces = workspace ids from step 1 that are not active on that host, grouped with their agents (same rule as the app).
3. Archived projects = `archivedProjects` from the layout document.
4. Results are cached per host in the device document with a timestamp, shown immediately on open and refreshed in the background. A disconnected host's entries show "as of <time>" and restore is disabled.

### 4.5 Compatibility

`requirements.paseo` is `>=0.16.0` (sidebar views, refs, device settings). Features that need newer hosts (nested workspaces, entity metadata) are detected from snapshots and hidden when absent.

## 5. Journeys

### 5.1 User journeys

| Id | Journey | Expected result |
| --- | --- | --- |
| J1 | Install Shelf, open Settings > Sidebar, choose Shelf. | The list looks like Paseo's own: projects under a Workspaces header, an Archived section last. No layout change to other clients until the user acts. |
| J2 | Open a project's ⋮ menu, Move to group > New group…, type "Work". | The group row appears in place, the project moves into it, and the state survives an app restart. |
| J3 | Display > Grouping > Host. | One section per host replaces the Workspaces header; the first carries the Display button. |
| J4 | Set machine icon "server" for a host and rename its alias. | Section header updates on every device sharing the home host. |
| J5 | Host disconnects (sleep or network loss). | Section stays, dimmed, rows from cache with "disconnected" label; tapping a row explains the host is disconnected. Reconnect restores live rows without a reload. |
| J6 | Archive a project without archiving workspaces. | Project disappears from the list and appears under Archived; its workspaces stay active on the daemon. |
| J7 | Archive a project with "also archive workspaces". | Each active workspace is archived through Paseo; failures are listed and the project is still hidden. |
| J8 | Open Archived, search for last month's archived agent, Unarchive. | Agent is unarchived and opens; it leaves the archive list. |
| J9 | Restore an archived workspace. | Paseo's restore screen opens for that workspace; after restore it shows under its project. |
| J10 | Restore an archived project. | Project returns to its previous group. |
| J11 | Phone: open sidebar, tap a project's ⋮, Move to group. Long-press a project to select several. | Sheets work by touch; sidebar does not close mid-gesture. |
| J12 | Uninstall Shelf or select Default view. | Default sidebar returns; Paseo data unchanged; re-selecting Shelf restores the layout. |
| J13 | Export layout on one device, import on another. | Same groups and placements; unknown hosts are kept and shown when they connect. |

### 5.2 Agent journeys

Agents create and archive workspaces through MCP, the CLI and the SDK. Shelf must reflect those changes without user action.

| Id | Journey | Expected result |
| --- | --- | --- |
| A1 | A running agent creates a workspace in a grouped project. | Workspace row appears under the project in its group within one update. |
| A2 | A running agent creates a new project (opens a new folder). | Project appears in Other, or in the group whose rule matches its path. |
| A3 | A running agent archives its own workspace or a child agent. | Item leaves the live list and appears under Archived on the next refresh. |
| A4 | A parent agent dispatches child workspaces. | Children nest under the parent workspace when the host supports `parentWorkspace`; otherwise list flat. |
| A5 | An orchestrator archives 200 agents in one minute. | Sidebar stays responsive; archive counts converge; no per-item re-render storm. |
| A6 | A user removes a project with Paseo's built-in Remove. | Shelf drops placement for that project id on the next sync and keeps group definitions. |

## 6. Implementation plan

| Step | Content | Exit check |
| --- | --- | --- |
| S0 | Spike on a test daemon: confirm `openWorkspace` on an archived workspace id opens the restore screen; confirm `agent.reload()` unarchives; measure `agents.list` with archived on 1,000 agents. | Findings recorded in this file; design adjusted. |
| S1 | Scaffold (`paseo plugin init`), schema, store, migrations, pure modules with unit tests. | `npm run typecheck`, unit tests green. |
| S2 | Sidebar view: Paseo's list, host badge, host sections, parity features. | Journeys J1, J3, J5 pass on web. |
| S3 | Groups, Display and project menus, multi-select, auto-filing rules, export and import. | J2, J4, J11, J13. |
| S4 | Archived section and list, archive project, restore paths. | J6 to J10, A3. |
| S5 | Hardening: chaos suite, performance, compact layout, both themes. | Section 7 green. |
| S6 | README screenshots from a seeded demo daemon, OVERVIEW.md, release. | Section 8 checklist. |
| S7 (optional) | Upstream U1 to U3 as separate Paseo pull requests; Shelf adopts each behind feature detection. | Merged upstream or dropped. |

### Spike results (S0, 05-Dec-2026)

Run against an isolated throwaway daemon (own home directory, plugins off, daemon 0.16.2) with one local workspace and 1,000 archived agent records written into its agent store. The throwaway workspace was archived; nothing on the real daemon was touched.

| Check | Result | Design effect |
| --- | --- | --- |
| `agents.list({ filter: { includeArchived: true } })` page size | 200 entries per call with `pageInfo { hasMore, nextCursor }`; paging with `page: { limit, cursor }` works. | Shelf must page; one call is not the full list. |
| Cost at 1,000 archived agents | One page about 65 ms; all 5 pages 445 ms and 1.8 MB. | Full refresh is cheap enough on open; it runs in the background and the cache shows first. At 5,000 agents expect about 2.2 s and 9 MB, so refresh only the first pages when the cache is fresh. |
| Entry shape | `{ agent, project }`. `agent` carries `archivedAt`, `workspaceId`, `title`, `provider`. `project` carries `projectKey` (`prj_...`), `projectName`, `workspaceName` and `checkout` (`cwd`, `mainRepoRoot`, `currentBranch`). | Archived workspace rows get their project and branch from the entry. The daemon's `projectKey` is available on archived entries, but not on live plugin snapshots (U3 stays relevant). |
| `agent.reload()` on an archived agent | Clears `archivedAt` (it appears in the default list afterwards) even when the provider session fails to start and `reload()` rejects (here: the stored session path did not exist). | Restore calls `reload()`, then re-lists to decide success, and treats a rejection with `archivedAt` cleared as "restored, session not started". |
| Workspace archive cascade | Archiving the workspace set `archivedAt` on all its agents to the workspace archive time and removed it from `workspaces.ls`. | Derivation from archived agents minus active workspace ids holds. A workspace with no agents stays invisible, as documented. |
| `navigation.openWorkspace(ref)` | App source reads only `ref.hostId` and `ref.id` (`sidebar-view/index.tsx`), so a ref built by Shelf for an archived workspace id opens the route that renders Paseo's Restore screen (`workspace-route-state-views.tsx`, `ArchivedWorkspaceRecovery`). Not exercised in a running app during the spike. | Shelf builds the ref itself; E4 verifies it in the browser harness. |
| `PluginSidebarViewProps` and `usePaseo()` | `usePaseo()` returns the selected host's API. Ref-based calls route to the ref's host, but `agents.list` does not. `getPaseoClient(hostId)` exists in the runtime and is exported from `@getpaseo/plugin/client` in the app, but not in the 0.16.2 typings. | Shelf calls it when present (feature detection) and otherwise lists only the selected host. |
| Host-scope settings | A host document needs `server.registerSettings` in an `index.server.ts`, lives on the installation's host (not user-chosen), and needs `daemon.manage`. | Shelf ships a small server entry that only registers the document. "Home host" is the host where the view is installed. If the host read fails, Shelf falls back to device storage and says so. |

### Build notes (v1)

Where the first build differs from the sections above.

- The plugin has a small server entry. A host-scope settings document must be registered on the daemon (`server.registerSettings`), so Shelf ships `index.server.ts` with that one call and no handlers. Section 4.1's "no server entry" no longer holds.
- A sidebar view receives no `openScreen`. The archive list therefore replaces the list inside the view. The same list is also registered as a screen, reachable from the Command Center ("Open Shelf archive").
- The project row's "+" uses `navigation.openProject`, which starts Paseo's new-workspace flow, for parity with the default sidebar. It does not call `createWorkspace` directly.
- Auto-filing is resolved when rows are drawn. A rule match is not written into the layout. Only hand placements are stored, and a hand placement into Other is stored as an empty group id so that rules cannot take it back.
- The opt-in "Same project as..." merge (section 4.2) is not built. The same repository on two hosts shows as two rows.
- A disconnected host's cached section shows project rows, not workspace rows.
- The archive list reads at most 40 pages of 200 agents per host.
- The three documents are `layout` (host scope), `layout-device` and `local` (device scope). The storage choice lives in `local`, and `layout-device` is also the fallback when the host document cannot be read.
- Types come from `@getpaseo/plugin` 0.16.2. `parentWorkspace` is read through a feature check because those typings lack it.
- C2 holds as follows: with two clients on disjoint groups and projects, the final document equals both serial orders of the two logs. With overlapping entities the final document equals the serial application of the commit order, so no update is lost.

### Build notes (v2, design shelf-v3)

The v2 view replaces the v1 view. Where it differs from v1 and from the design:

- There is no search field, no mode buttons and no modal archive. The Archived section is the last row of the list and opens the archive list in the same panel.
- Grouping is stored in the layout as `mode`: `project` (default), `status`, `groups` or `host`. Layouts from v1 are read with `machine` as `host`, `group` as `groups` and `flat` as `project`. Group colors from v1 map onto Paseo's tile palette (`slate` to `blue`, `green` to `emerald`, `purple` to `violet`).
- A plugin cannot tell which host it runs on, so the host badge is hidden when there is one host and for the host the user names under Display, Shelf, "This device's host". The choice is stored on the device.
- Display choices (sort, title, Show toggles, host filter) and collapse state are stored in the device document `local`. The archive cache has its own device document, `archive-cache`, so the larger document is not rewritten when a row collapses. Its timestamp is separate from the project snapshot's. Only the Archived page and a render-free sync component read it; the list reads the two counts from `local`. A cache read within ten minutes is topped up from the newest two pages and merged, a write is skipped when nothing changed, and a host with no active workspace refreshes after a short grace period.
- Menus are plugin-owned. With a pointer they are popovers placed under their button, or above it when the button is in the lower half. By touch they are sheets. Sub-pages replace the content in place, because a plugin cannot draw a flyout beside the sidebar.
- Escape ends a selection only while keyboard focus is inside the sidebar, because a plugin has no global key handler.
- A group's order changes through Move up and Move down. Manual project order is name order. Both need drag support the plugin API does not give.
- Not built from Paseo's Display menu: the Project filter, Labels and "Show background". Not built from the project menu: project settings, open in a new window, open in the file manager and remove, which need app internals.
- Creating a group switches Grouping to Groups. Nothing is written until the user acts.
- Storage: switching between home host and device takes the layout along when the destination is empty. The device copy mirrors the shared layout on each successful host read, so an outage shows the last shared layout. Edits made on the device copy while the home host could not store the layout are recorded as operations and offered back when it recovers: "Use this device's edits" replays them onto the shared layout, and "Keep the shared layout" forgets them. The write target is chosen when the queued write runs, not when it was queued.

## 7. Tests

### 7.1 Unit (vitest, pure modules)

- Schema: parse, defaults, migration from every past version, rejection of unknown fields without data loss.
- Identity: project id stability, rule matching (prefix, glob, case), hand-filed projects win over rules.
- Store operations: move, rename, reorder, delete group (projects to Other), archive and unarchive project; each is idempotent and commutative with the others under conflict replay.
- Archive derivation: agents with and without workspaces, active vs archived workspace ids, multiple hosts, duplicate ids across hosts.
- Cache: stale timestamps, host removed from config, size cap (oldest host evicted beyond 2 MB).

### 7.2 End-to-end (Playwright, Paseo's browser harness)

Run against Paseo's own e2e harness at a pinned Paseo tag (`packages/app/e2e`, same pattern as `e2e/support/helpers/sidebar-views.ts`): a disposable daemon home, seeded projects, the plugin installed from its directory, client plugin approval in the UI.

- E1 Select view, see seeded projects under machine section.
- E2 Create group, move project, reload page, placement persists.
- E3 Archive agent through SDK in the test, the Archived count increments, restore from the archive screen, agent active again.
- E4 Archive workspace, open from Archived, Paseo restore screen shown, restore, row back.
- E5 Archive project with workspaces, verify daemon has those workspaces archived and the project record still exists.
- E6 Two daemons: second disconnects, section dims with cached rows, comes back live.
- E7 Compact viewport (390x844): long-press menu, move to group, navigation closes the sidebar.
- E8 Dark theme screenshot diff of the view against a baseline.

### 7.3 Chaos

- C1 Kill the home host during a layout write: no partial document; retry after reconnect succeeds.
- C2 Two clients edit the layout at once (100 random operations each): final document equals the serial application of both operation logs.
- C3 Corrupt layout document (invalid JSON, unknown version): Shelf shows a recovery banner, keeps a backup copy, starts from defaults; never throws into the placeholder.
- C4 Host flaps connected and disconnected every 2 seconds for a minute: no crash, no duplicate sections, memory steady.
- C5 5,000 archived agents and 300 projects: archive screen opens under 1 second from cache, list virtualized, sidebar render under 16 ms per update.
- C6 Project removed on the daemon while filed in a group: placement pruned, no ghost row.
- C7 Plugin reload and disable during an open archive screen: screen closes cleanly, no error toast loop.

### 7.4 Journey execution

Every journey in section 5 maps to an automated test (E-series or a scripted SDK check for agent journeys) or a recorded manual check on a phone build. The release gate is all journeys passing on web and on one compact client.

## 8. Side effects and publishing

| Effect | Detail |
| --- | --- |
| Daemon writes | Only through Paseo's own operations: workspace archive, agent reload, workspace create, settings documents. No direct file access. |
| Data leaving the device | Device scope: none. Home host scope: the layout document on that host. Shelf contacts no other service. |
| Repository | Public GitHub repository `paseo-shelf` with README, hero image, screenshots from a seeded demo daemon (no real project names), MIT license. |
| Text gate | README, OVERVIEW.md, release notes and commit messages pass a public-mode prose and leak linter before each push. |
| Registry | `paseo-plugin.json` with `name`, `description`, `icon`, `media`, `requirements`; `OVERVIEW.md` per the registry content rules (no install commands, no marketing). Submission through the getpaseo/plugins submission form with a tagged commit. |
| npm | Not required; Git source with no runtime dependencies needs no build step. |
| Upstream | U1 to U3 as separate pull requests to getpaseo/paseo, each with tests. |

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| Archived workspaces without agents are invisible. | Same limit as Paseo's own UI; documented in OVERVIEW.md; U2 removes it. |
| Sidebar view API changes between Paseo releases. | Pin `requirements.paseo` upper bound after each tested release; E-suite runs against the latest Paseo tag weekly. |
| Large archives slow the view. | Counts come from cache; the archive list is virtualized and reads from its own cache document. |
| Users expect "archive project" to remove it from the daemon. | Sheet text states the project stays on the machine and can be restored. |

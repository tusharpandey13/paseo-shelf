# Shelf opspec

Shelf is a Paseo plugin that replaces the default sidebar with an organized one: projects sorted under the machine they run on, user-defined groups, and one archive box that holds every archived project, workspace and agent with a restore action.

This document covers the system analysis, user and agent journeys, design, implementation plan, tests (unit, end-to-end, chaos, journeys) and release side effects.

Source references point at Paseo `main` at commit [`3bc7175`](https://github.com/getpaseo/paseo/tree/3bc71755594cf56b197c13d533934432cbb9f2f9) (version 0.19.1). `P/` below stands for `https://github.com/getpaseo/paseo/blob/3bc71755594cf56b197c13d533934432cbb9f2f9/packages/`.

## 1. Goals and non-goals

Goals:

- G1 Machine view: every project row shows which host it lives on; the list can be split into one section per host, with live connection state.
- G2 Groups: the user creates named, colored, ordered groups and files projects into them; a project belongs to at most one group per scope; ungrouped projects fall into "Other".
- G3 Archive box: one persistent section lists archived projects, workspaces and agents across all connected hosts, searchable, with restore where Paseo supports it.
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

### 3.1 Layout

```
[ Paseo header, plugin header items ]
  Search / filter field
  MACBOOK ●                      (machine section, host icon, connection dot)
    ▾ Work                       (group, color chip, count when collapsed)
        work            ●        (project row: icon, name, status dot)
          ├ feature-x            (workspace rows when expanded)
        finances
    ▾ Other
        resumes
  HOMESERVER ●
    ▾ Infra
        homelab
  ─────────
  Archive  4 · 31 · 112          (projects · workspaces · agents)
[ Paseo footer ]
```

Display modes, switched from a header control:

- By machine (default): machine sections, groups inside.
- By group: groups at the top level; each project row shows a host badge. Projects that exist on several hosts show one badge per host.
- Flat: the default sidebar's order with host badges (parity mode).

### 3.2 Features

| Id | Feature | Behavior |
| --- | --- | --- |
| F1 | Machine sections | One section per host from `useHosts()`, ordered by user drag-free reorder (move up or down). Header shows a machine icon chosen by the user (laptop, desktop, server, cloud, phone, generic) and the connection state. Disconnected sections render cached rows, dimmed and read-only. |
| F2 | Host badge | Small icon plus short host label on rows in By group and Flat modes. |
| F3 | Groups | Create, rename, recolor (10 tokens), reorder, collapse, delete (projects return to Other). Assign a project by long-press menu or the row's ⋮ menu: "Move to group". |
| F4 | Project rows | Expand to show workspaces (pinned first, then recent activity), status dot from `indicator`, + (new workspace via `createWorkspace`), ⋮ menu: Move to group, Archive project, Open. |
| F5 | Archive project | Confirmation sheet with one option, "Also archive its N active workspaces" (default off). Hides the project from every section and adds it to the archive box. Restoring unhides it. |
| F6 | Archive box | Collapsible bottom section, counts per kind. Opens a full plugin screen with tabs Projects, Workspaces, Agents; search; host filter; sort by archived date. Restore actions: project (unhide), agent (`reload()`), workspace (navigate to Paseo's restore route, or U1 when available). |
| F7 | Auto-filing rules | Optional rules per group: path prefix or name pattern. New projects matching a rule land in that group. Rules never move a project the user filed by hand. |
| F8 | Export and import | Copy layout as JSON; paste to import. Lets a user move a layout between devices when device scope is used. |

### 3.3 Parity with the default sidebar

Shelf keeps: status dots, pinned workspaces first, new workspace (+), search by name, host filter, open project flow. It links to the default view from its header menu.

## 4. Architecture

### 4.1 Components

Client-only plugin. No server entry in v1: every daemon operation goes through `usePaseo()` and ref handles, so Shelf runs no code on any daemon.

```
index.client.tsx        registers view, archive screen, command center items
client/view/            Shelf sidebar view (sections, groups, rows)
client/archive/         archive screen and archive-box summary row
client/menus/           long-press and ⋮ action sheets (plugin-owned)
client/store/           layout store over settings documents, host cache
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
  mode: "machine" | "group" | "flat",
  hosts: { [hostId]: { order: number, icon: HostIcon, alias?: string } },
  groups: [{ id, name, color, order, collapsed, rules?: Rule[] }],
  placement: { [projectId]: groupId },          // projectId = hostId + ":" + rootPath
  archivedProjects: { [projectId]: { at: string, displayName: string } },
  cache: { [hostId]: { at: string, projects: CachedProject[] } }
}
```

Storage choice (setting, default **home host**):

- Home host: the layout lives in a `scope: "host"` settings document on one chosen host, so every device connected to that host sees the same groups and archive. Requires the plugin on that host and `daemon.manage`. The host cache and collapse state stay in a `scope: "device"` document.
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
| J1 | Install Shelf, open Settings > Sidebar, choose Shelf. | Sidebar shows machine sections with all projects under Other. No layout change to other clients until the user acts. |
| J2 | Create group "Work", long-press project, Move to group > Work. | Project moves; group shows count; state survives app restart. |
| J3 | Switch to By group mode. | Same groups at top level, host badges on rows. |
| J4 | Set machine icon "server" for a host and rename its alias. | Section header updates on every device sharing the home host. |
| J5 | Host disconnects (sleep or network loss). | Section stays, dimmed, rows from cache with "disconnected" label; tapping a row explains the host is disconnected. Reconnect restores live rows without a reload. |
| J6 | Archive a project without archiving workspaces. | Project disappears from sections, appears in archive box; its workspaces stay active on the daemon. |
| J7 | Archive a project with "also archive workspaces". | Each active workspace is archived through Paseo; failures are listed and the project is still hidden. |
| J8 | Open archive box, search for last month's archived agent, Restore. | Agent is unarchived and opens; it leaves the archive list. |
| J9 | Restore an archived workspace. | Paseo's restore screen opens for that workspace; after restore it shows under its project. |
| J10 | Restore an archived project. | Project returns to its previous group. |
| J11 | Phone: open sidebar, long-press a project, move it. | Action sheet works by touch; sidebar does not close mid-gesture. |
| J12 | Uninstall Shelf or select Default view. | Default sidebar returns; Paseo data unchanged; re-selecting Shelf restores the layout. |
| J13 | Export layout on one device, import on another. | Same groups and placements; unknown hosts are kept and shown when they connect. |

### 5.2 Agent journeys

Agents create and archive workspaces through MCP, the CLI and the SDK. Shelf must reflect those changes without user action.

| Id | Journey | Expected result |
| --- | --- | --- |
| A1 | A running agent creates a workspace in a grouped project. | Workspace row appears under the project in its group within one update. |
| A2 | A running agent creates a new project (opens a new folder). | Project appears in Other, or in the group whose rule matches its path. |
| A3 | A running agent archives its own workspace or a child agent. | Item leaves the live list and appears in the archive box on the next refresh. |
| A4 | A parent agent dispatches child workspaces. | Children nest under the parent workspace when the host supports `parentWorkspace`; otherwise list flat. |
| A5 | An orchestrator archives 200 agents in one minute. | Sidebar stays responsive; archive counts converge; no per-item re-render storm. |
| A6 | A user removes a project with Paseo's built-in Remove. | Shelf drops placement for that project id on the next sync and keeps group definitions. |

## 6. Implementation plan

| Step | Content | Exit check |
| --- | --- | --- |
| S0 | Spike on a test daemon: confirm `openWorkspace` on an archived workspace id opens the restore screen; confirm `agent.reload()` unarchives; measure `agents.list` with archived on 1,000 agents. | Findings recorded in this file; design adjusted. |
| S1 | Scaffold (`paseo plugin init`), schema, store, migrations, pure modules with unit tests. | `npm run typecheck`, unit tests green. |
| S2 | Sidebar view: machine sections, project and workspace rows, parity features, three modes. | Journeys J1, J3, J5 pass on web. |
| S3 | Groups and menus, auto-filing rules, export and import. | J2, J4, J11, J13. |
| S4 | Archive box and screen, archive project, restore paths. | J6 to J10, A3. |
| S5 | Hardening: chaos suite, performance, compact layout, both themes. | Section 7 green. |
| S6 | README screenshots from a seeded demo daemon, OVERVIEW.md, release. | Section 8 checklist. |
| S7 (optional) | Upstream U1 to U3 as separate Paseo pull requests; Shelf adopts each behind feature detection. | Merged upstream or dropped. |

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
- E3 Archive agent through SDK in the test, archive box count increments, restore from the archive screen, agent active again.
- E4 Archive workspace, open from archive box, Paseo restore screen shown, restore, row back.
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
| Large archives slow the view. | Counts come from cache; the archive list lives in its own screen, paged. |
| Users expect "archive project" to remove it from the daemon. | Sheet text states the project stays on the machine and can be restored. |

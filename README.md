<h1 align="center">Shelf</h1>

<p align="center"><b>Paseo's sidebar, with host badges, colored groups, multi-select and an Archived section.</b></p>

<p align="center">
  <img src="assets/screenshot-groups.png" alt="Shelf in Paseo's sidebar: projects filed into colored groups" width="360">
</p>

Shelf is a sidebar view plugin for [Paseo](https://paseo.sh).
It keeps Paseo's own list, menus, sizes and wording, and adds a way to sort projects by machine or by your own groups, and one place to find everything you archived.

## What you get

| Feature | What it does |
| --- | --- |
| Host badge | Project rows end with their machine's icon when you use more than one host. Workspace rows name the host under the title, as Paseo does. The badge is hidden for the host your device runs on. |
| Host sections | Display, Grouping, Host shows one section per machine. A disconnected machine stays on screen, dimmed, with the projects it had last time. |
| Colored groups | Named groups in colors from Paseo's project-tile palette. Ungrouped projects go under Other. Optional rules (path prefix, glob or name) file new projects for you. |
| Project menu | New workspace, Rename, Copy path, your groups listed inline, and Archive project. |
| Workspace menu | Paseo's workspace actions: Copy path, Copy branch name, Rename, Pin or Unpin, Archive. |
| Multi-select | Command-click (Ctrl-click off a Mac), Shift-click or a long press selects projects. The toast offers Group and Archive. |
| Archived | One searchable list of archived projects, workspaces and agents across your hosts, each with Restore or Unarchive. |

<p align="center">
  <img src="assets/screenshot-hosts.png" alt="Host grouping: one section per machine" width="270">
  <img src="assets/screenshot-select.png" alt="Several projects selected, with Group and Archive in the toast" width="270">
  <img src="assets/screenshot-archive.png" alt="The Archived list with projects, workspaces and agents" width="270">
</p>

## Install

Shelf needs Paseo 0.16.0 or newer on the daemon and in the app.

```sh
paseo plugin add git:tusharpandey13/paseo-shelf
```

Then open Settings, Sidebar, Sidebar view and choose Shelf.
Installing alone changes nothing.
Choose Default view to go back to Paseo's list; your layout stays saved.

## Use

### Display menu

The Display menu is Paseo's, with a few additions.

- **Grouping**: Project (the default) and Status work as in Paseo. Groups shows your own groups. Host shows one section per machine; right-click or long-press a host header to rename it, change its icon or move it up or down.
- **Show**: Branch, Host and Last activity on workspace rows. Branch is off by default.
- **Host**: a filter, shown when you have more than one host.
- **Shelf**: New group, This device's host, Text size, where the layout is kept, and Export layout and Import layout (JSON).
- **Shelf, Text size**: 12 to 18 px, default 15. Set it to match Paseo's Settings, Appearance, Interface size. Plugins cannot read that setting, so Shelf keeps its own copy and scales its text the way Paseo does.
- **Shelf, This device's host**: name the host your device runs on, so its badge is hidden. The plugin API does not say which host is local.

### Project menu

Open it from ⋮ on hover, a right-click (it opens at the pointer), or a long press on a touch screen.

- **New workspace** opens Paseo's new-workspace flow for the project.
- **Rename** gives the project a display name in Shelf, edited in place. Paseo's own project name is unchanged, and **Reset name** goes back to it.
- **Copy path** copies the project's folder path.
- **Move to group** lists your groups, Other, and New group… right in the menu; New group… adds a group row you name in place.
- **Archive project** hides the project in Shelf and lists it under Archived. The dialog can also archive the project's active workspaces through Paseo's own archive; Paseo then removes the worktree checkouts it created for them, as it does for any archived workspace.

Group rows have their own menu: Rename, Color, Auto-filing rules, Move up, Move down and Delete group. Deleting a group returns its projects to Other.

### Workspace menu

Open it from ⋮ (it replaces the time while the pointer is over the row), a right-click, or a long press.
It offers Copy path, Copy branch name (when there is a branch), Rename, Pin or Unpin, and Archive.

### Multi-select

Command-click (Ctrl-click off a Mac) or Shift-click a project row, or long-press it on a touch screen.
Shift-click selects a range, a plain click toggles a row, and Escape or × leaves selection mode.
The toast shows the count, a Group button and an Archive button.
Archive here hides the selected projects in Shelf and does not touch their workspaces.

### Archived

The last row of the list shows the archived total.
It opens a searchable list with Projects, Workspaces and Agents sections, also available from the command center as "Open Shelf archive".

- Projects: Restore puts the project back in its group.
- Workspaces: Restore opens Paseo's restore screen for that workspace.
- Agents: Unarchive makes an archived agent active again.

A disconnected host shows its archive as of the last time it was read, with restore turned off.
Shelf never deletes a project, workspace or agent.

## Where your data lives

Groups, placements, host names and icons, and archived projects form one layout.

- **Home host** (default): the layout is a settings document on the Paseo host where you installed Shelf, so every device connected to that host sees the same layout. If that host cannot store it, Shelf keeps the layout on the device, says so, and offers the device's edits back when the host returns.
- **This device only**: everything stays on the device. Export layout and Import layout move a layout between devices.

Display choices, collapse state, the cached project lists and the cached archive always stay on the device.
Shelf contacts no service outside Paseo.

## Requirements and limits

- Paseo 0.16.0 or newer. Nesting workspaces under their parent needs a host that reports parent workspaces.
- The plugin API does not expose renaming a project in Paseo itself (Shelf's Rename is a display name only), project settings, open in file manager or project removal. Switch to the default view for those.
- The workspace menu has no Mark as read, labels, open folder or select, for the same reason.
- Text size does not follow Paseo's Interface size on its own; set Display, Shelf, Text size to match.
- Groups and hosts reorder with Move up and Move down, not by dragging.
- A disconnected host shows project rows only, not its workspaces.
- The archive list reads up to 8,000 archived agents per host.
- The same repository on two hosts appears as two projects.

## Development

```sh
npm install
npx tsc --noEmit -p .   # typecheck
npx vitest run          # tests
```

The tests run without Paseo: [vitest.config.ts](vitest.config.ts) maps `react-native` and the Paseo plugin client to stubs in [tests/harness/](tests/harness/client.tsx).
The Playwright specs in [tests/e2e/](tests/e2e/README.txt) need Paseo's browser harness; that README explains how to run them.

To try a clone of this repository, install it from its directory, then reload it after each change:

```sh
paseo plugin add ./paseo-shelf
paseo plugin reload shelf
```

[AGENTS.md](AGENTS.md) covers the repository layout and the rules the tests enforce.
[docs/OPSPEC.md](docs/OPSPEC.md) describes each feature and its tests.

## License

[MIT](LICENSE)

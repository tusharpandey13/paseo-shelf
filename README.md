<p align="center">
  <img src="assets/hero.svg" alt="Paseo's sidebar before and after Shelf: host badges, colored groups and an Archived section" width="860">
</p>

<h1 align="center">Shelf</h1>

<p align="center"><b>An organized sidebar for <a href="https://paseo.sh">Paseo</a>.</b><br>
Badge projects with their machine, file them into colored groups, and find every archived project, workspace and agent in one place.</p>

<p align="center">
  <img alt="Paseo 0.16+" src="https://img.shields.io/badge/paseo-0.16%2B-0ea5e9">
  <img alt="Desktop, web and mobile" src="https://img.shields.io/badge/runs%20on-desktop%20%C2%B7%20web%20%C2%B7%20mobile-64748b">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-22c55e">
</p>

> **Status:** in development. The [opspec](docs/OPSPEC.md) describes the plugin, its journeys and its test plan. There is no release yet.

## Why

Paseo's default sidebar is one flat list of projects. With a few machines and a few dozen projects it gets hard to scan, and once you archive a workspace or a Paseo agent it leaves the sidebar.

Shelf builds on Paseo's sidebar. It keeps Paseo's list, menus and wording, and adds four things:

| | |
| --- | --- |
| **Host badge** | Each project row shows its machine's icon at the end of the row, and workspace rows name the machine under the title, as Paseo does. The badge is hidden for the machine your device runs on. Display, Grouping, Host splits the list into one section per machine, and a disconnected machine stays visible, dimmed. |
| **Colored groups** | Create named groups such as Work, Infra or Writing, each with a soft color from Paseo's tile palette. File a project from its menu under "Move to group", or select several with a Command-click and press Group. Ungrouped projects go under "Other". |
| **Multi-select** | Command-click, Shift-click or a long press selects projects. The toast offers Group and an Archive button. |
| **Archived** | The last section of the list opens one searchable list of archived projects, workspaces and agents across every machine, with a restore button for each. |

The Display menu is Paseo's own, with Groups and Host added to Grouping. Set Display, Shelf, Text size to match Paseo's Interface size (Settings, Appearance), since plugins cannot read it.

## How it works

Shelf is a client-only Paseo [sidebar view](https://paseo.sh/docs/plugins/sidebar-views). It reads projects, workspaces and agents through the plugin SDK and acts only through Paseo's own operations: archive a workspace, unarchive a Paseo agent, open Paseo's restore screen. It never deletes anything. Paseo's project rows for settings, the file manager and removal need app internals, so switch to the default view to use them.

- **Archiving a project** hides it in Shelf and can archive its active workspaces too. The project stays on its machine, and Restore brings it back to its group.
- **Layout storage** is your choice. *Home host* keeps groups in a settings document on one Paseo host, so every device connected to that host shows the same layout. *Device only* keeps everything on the device you are using.
- **Disconnected machines** show their last known projects from a cache stored on your device.

## Install

After the first release:

```sh
paseo plugin add git:tusharpandey13/paseo-shelf
```

Then open **Settings > Sidebar > Sidebar view** and choose **Shelf**. Choose **Default view** at any time to switch back; your layout is kept.

## Roadmap

- [x] System analysis and opspec
- [x] Paseo's list with host badges, host sections and Status grouping
- [x] Colored groups, Display and project menus, multi-select, auto-filing rules, layout export and import
- [x] Archived section and restore
- [x] Component, chaos and performance tests, compact layout
- [ ] Browser tests on a Paseo build, registry listing

## Contributing

Issues and pull requests are welcome. Read the [opspec](docs/OPSPEC.md) first; each feature maps to journeys and tests there.

## License

[MIT](LICENSE)

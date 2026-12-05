<p align="center">
  <img src="assets/hero.svg" alt="Shelf turns Paseo's flat project list into machine sections, named groups and one archive box" width="860">
</p>

<h1 align="center">Shelf</h1>

<p align="center"><b>An organized sidebar for <a href="https://paseo.sh">Paseo</a>.</b><br>
Sort projects by machine, file them into groups, and find every archived project, workspace and agent in one place.</p>

<p align="center">
  <img alt="Paseo 0.16+" src="https://img.shields.io/badge/paseo-0.16%2B-0ea5e9">
  <img alt="Desktop, web and mobile" src="https://img.shields.io/badge/runs%20on-desktop%20%C2%B7%20web%20%C2%B7%20mobile-64748b">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-22c55e">
</p>

> **Status:** design stage. The [opspec](docs/OPSPEC.md) describes the plugin, its journeys and its test plan. There is no release yet.

## Why

Paseo's default sidebar is one flat list of projects. With a few machines and a few dozen projects it gets hard to scan, and once you archive a workspace or a Paseo agent it leaves the sidebar.

Shelf replaces that list with three things:

| | |
| --- | --- |
| **Machines** | Each host gets its own section with an icon (laptop, desktop, server, cloud, phone) and a live connection dot. When a host disconnects, its section stays visible, dimmed, so you still see what lives there. |
| **Groups** | Create named, colored groups such as Work, Infra or Writing, and file projects into them with a long-press. Rules can file new projects by path automatically. Switch between *by machine*, *by group* and *flat* views. |
| **Archive box** | One section at the bottom counts everything archived on every machine. Open it to search archived projects, workspaces and agents, and restore any of them. |

## How it works

Shelf is a client-only Paseo [sidebar view](https://paseo.sh/docs/plugins/sidebar-views). It reads projects, workspaces and agents through the plugin SDK and acts only through Paseo's own operations: archive a workspace, unarchive a Paseo agent, open Paseo's restore screen. It never deletes anything.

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
- [ ] Machine sections, project and workspace rows, three view modes
- [ ] Groups, long-press menus, auto-filing rules, layout export and import
- [ ] Archive box and restore
- [ ] Chaos and performance suite, compact layout, registry listing

## Contributing

Issues and pull requests are welcome. Read the [opspec](docs/OPSPEC.md) first; each feature maps to journeys and tests there.

## License

[MIT](LICENSE)

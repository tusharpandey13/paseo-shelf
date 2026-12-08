Shelf replaces the content of Paseo's sidebar with Paseo's own list plus a few additions: a host badge on project rows, colored groups, multi-select and an Archived section. It builds on Paseo's sidebar, so sizes, colors, menus and wording stay Paseo's.

Choose it under Settings, Sidebar, Sidebar view. Installing alone changes nothing. Choosing the default view again brings Paseo's own list back, and your layout stays saved.

## What you see

- The list looks like Paseo's: Pinned, Workspaces, project rows with a tile and status badge, workspace rows with status, title and last activity (the branch is an opt-in under Display, Show). A workspace created by another workspace nests under it on hosts that report the parent.
- A host icon (server or laptop) at the end of each project row when you use more than one host; workspace rows show the host name under the title, as Paseo does. It is hidden for the host your device runs on. Name that host under Display, Shelf, "This device's host".
- The Display menu is Paseo's, with two more Grouping choices. Groups shows your own groups. Host shows one section per machine, with an icon, and keeps a disconnected machine on screen, dimmed, with the projects it had last time.
- Text size, under Display, Shelf, should match Paseo's Settings, Appearance, Interface size (15 px unless you change it). Plugins cannot read that setting, so Shelf keeps its own copy and scales its text the way Paseo does.
- Groups are rows in a color from Paseo's tile palette: a folder icon and a faint wash of the color. File a project from its menu under "Move to group", or name a new group in place. Optional rules per group (path prefix, glob or name) file new projects for you, and never move one you filed by hand.
- Project rows have a menu from ⋮, a right-click (at the pointer) or a long press: New workspace, Rename (a display name kept in Shelf), Copy path, your groups listed inline, and Archive project.
- Workspace rows have Paseo's workspace menu, from ⋮ on hover, a right-click or a long press: Copy path, Copy branch name, Rename, Pin or Unpin, and Archive.
- Select several projects with a Command-click or Shift-click, or a long press on a phone. The toast offers Group and an Archive button.
- Long `owner/repo` names cut the owner first, so the repo name stays readable.
- An Archived section at the end of the list. It opens a searchable list of archived projects, workspaces and agents, each with a restore button.

## Archive and restore

Paseo has no project archive, so Shelf's "Archive project" hides the project in Shelf and nothing else. You can also archive its active workspaces through Paseo's own archive. Paseo then removes the worktree checkouts it created for them, as it does for any archived workspace. Shelf never deletes a project, workspace or agent.

- Archived agents come from each connected host's archived-agent list. Unarchive restores one.
- Archived workspaces are the workspaces those agents belonged to that the host no longer lists as active, the way Paseo's own screens find them. A workspace archived with no agents cannot be seen. Restoring opens Paseo's restore screen for that workspace.
- A host that is disconnected shows its archive as of the last time it was read, and restore is off for it.

## Where your layout is stored

Groups, placements, machine names and archived projects form one layout. By default it is saved on the host Shelf is installed on, so every device connected to that host sees the same layout. This needs a daemon where plugin settings can be written. If that host cannot store it, Shelf uses this device only and says so, and offers the device's edits back when the host returns. You can also choose device-only storage under Display, Shelf, and copy or paste the layout as JSON to move it between devices.

Display choices, collapse state, cached project lists and the cached archive always stay on the device. Shelf contacts no service outside Paseo.

## Requirements and limits

- Paseo 0.16.0 or newer on the daemon and in the app. Nesting by parent workspace needs a host that reports parent workspaces.
- Paseo's own project actions for settings, the file manager and removal are not reachable from a plugin, and Shelf's Rename changes only the name Shelf shows. Switch to the default view for the rest.
- The workspace menu has no Mark as read, labels, open folder or select, for the same reason.
- Reordering uses Move up and Move down, not drag.
- A disconnected host shows project rows only, not its workspaces.
- The archive list reads up to 8,000 archived agents per host.
- The same repository on two hosts appears as two projects.

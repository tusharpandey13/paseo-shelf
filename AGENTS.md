# AGENTS.md

Guide for coding agents and contributors working on Shelf.

## What this is

Shelf is a [Paseo](https://paseo.sh) plugin that contributes a sidebar view: Paseo's own project list plus host badges and sections, colored groups, multi-select and an Archived section.
It acts only through the plugin SDK and Paseo's own operations, and it never deletes a project, workspace or agent.
[README.md](README.md) describes the features; [docs/OPSPEC.md](docs/OPSPEC.md) has the feature table (F1 to F11), the architecture and the test plan.

## Layout

| Path | Contents |
| --- | --- |
| `index.client.tsx` | Registers the sidebar view, the archive screen and the "Open Shelf archive" command center item. |
| `index.server.ts` | Registers the host-scope settings document that holds the shared layout. No other daemon code. |
| `client/view.tsx` | The sidebar view: list assembly, selection, naming a group. |
| `client/rows.tsx` | Project, workspace, group and host rows. |
| `client/menus.tsx`, `client/menu.tsx` | Display, project, workspace, group and host menus; the popover and sheet they render in. |
| `client/archive*.ts(x)` | The Archived list, in the sidebar and as a full screen. |
| `client/store.tsx` | Layout store over settings documents; keeps device edits across a host outage. |
| `client/kit.tsx`, `client/status.tsx` | Shared styles, the type ramp, Paseo's tile palette and status-mark colors. |
| `shared/` | Pure modules: layout schema and migrations, project identity and auto-filing rules, archive derivation, operations and conflict replay, cache. |
| `tests/` | Vitest suites. |
| `tests/harness/` | Stubs for `react-native` (`rn.tsx`), the Paseo plugin client (`client.tsx`, an in-memory world of hosts, projects, workspaces and settings) and its UI kit (`ui.tsx`). [vitest.config.ts](vitest.config.ts) aliases the real modules to them. |
| `tests/e2e/` | Playwright specs that run inside Paseo's browser harness, not from this repo. See [tests/e2e/README.txt](tests/e2e/README.txt). |

## Commands

```sh
npm install
npx tsc --noEmit -p .   # typecheck
npx vitest run          # all unit, view, audit and chaos tests
paseo plugin reload shelf   # pick up source changes in an installed checkout
```

Run both checks before every commit.

## Rules the code and tests enforce

- **No DOM.** Client code uses React Native primitives and the plugin UI kit only: no `document`, `window`, `localStorage`, HTML elements, `className` or `onClick`. Checked by [tests/audit.test.ts](tests/audit.test.ts).
- **Colors come from the theme.** The only hex values allowed in `client/` are Paseo's project-tile palette (`IDENTITY` in `client/kit.tsx`) and the status-mark colors (`LIGHT` and `DARK` in `client/status.tsx`). Checked by `tests/audit.test.ts`.
- **Copy Paseo's exact values.** The plugin theme exposes 11 colors and no font sizes, so Shelf copies sizes, spacing, status colors and the type ramp from Paseo's app source ([getpaseo/paseo](https://github.com/getpaseo/paseo), `packages/app/src/components/sidebar/` and `packages/app/src/styles/`). Do not invent a value; find Paseo's and cite it in a comment.
- **Match Paseo's own sidebar.** Rows, menus, wording and states follow the default sidebar. A Shelf addition reads as part of Paseo, not as a separate design.
- **SDK version.** Code against the `@getpaseo/plugin` version pinned in [package.json](package.json), and keep `requirements.paseo` in [paseo-plugin.json](paseo-plugin.json) in step with the features used.
- **Layout schema changes need a migration** in `shared/schema.ts` and a test in `tests/schema.test.ts`.
- **Lists size to their content**, with no fixed minimum height (`tests/audit.test.ts`).

## Verify a UI change

1. Run the typecheck and `npx vitest run`.
2. Reload the plugin and take a screenshot of Shelf next to Paseo's default sidebar, at the same width, theme and Interface size, with the same projects. Compare row heights, spacing, colors and text sizes.
3. Check a compact (phone) width too: long press opens menus and the selection toast.

## Safety

- Tests and manual checks never archive, delete or restore real projects, workspaces or agents. Archiving a workspace removes the worktree checkouts Paseo created for it.
- Test against a throwaway daemon: start one with its own home directory (`paseo daemon start --home <empty dir>`) and seed sample projects there.
- Screenshots and fixtures use sample project and host names, never real ones.

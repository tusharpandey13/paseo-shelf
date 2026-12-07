Playwright specs for Shelf. They are written, not run.

They use Paseo's own browser harness, so they cannot run from this repository alone. At a pinned
Paseo tag, copy support/shelf.ts into packages/app/e2e/support/helpers/ and browser/shelf.spec.ts
into packages/app/e2e/browser/, set SHELF_DIR to this repository's absolute path, and run them
with the harness's usual Playwright command on a machine with a browser (not the 16 GB box).

Daemon-client helper names (archiveWorkspace, archiveAgent, listAgents) follow the DaemonClient
API and need a check on the first run. Selectors use the accessibility labels the view sets.

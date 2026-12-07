// Copy to packages/app/e2e/support/helpers/shelf.ts in a Paseo checkout. Not run from this repository.
import { expect, type Page } from "@playwright/test";
import { approveClientPluginsInUi } from "./plugin-execution-approval";
import { connectNewWorkspaceDaemonClient } from "./new-workspace";
import { seedWorkspace } from "./seed-client";
import { gotoWorkspace } from "./launcher";
import { openSidebarNavSettings, leaveSettings } from "./sidebar-nav-settings";

export const SHELF_DIR = process.env.SHELF_DIR ?? "";

export async function withShelf(
  page: Page,
  run: (shelf: ReturnType<typeof shelfDriver>) => Promise<void>,
  options: { viewport?: { width: number; height: number } } = {},
) {
  if (!SHELF_DIR) throw new Error("Set SHELF_DIR to the Shelf repository path");
  const client = await connectNewWorkspaceDaemonClient({ ownProjects: false });
  const workspace = await seedWorkspace({ repoPrefix: "shelf-", title: "Shelf workspace" });
  try {
    await client.patchDaemonConfig({ pluginsEnabled: true });
    await client.installDirectoryPlugin(SHELF_DIR);
    await page.setViewportSize(options.viewport ?? { width: 1280, height: 900 });
    await gotoWorkspace(page, workspace.workspaceId);
    await approveClientPluginsInUi(page, ["shelf"]);
    await run(shelfDriver(page, client, workspace));
  } finally {
    await client.removePlugin("shelf");
    await client.close();
    await workspace.cleanup();
  }
}

export function shelfDriver(
  page: Page,
  client: Awaited<ReturnType<typeof connectNewWorkspaceDaemonClient>>,
  workspace: Awaited<ReturnType<typeof seedWorkspace>>,
) {
  const label = (name: string | RegExp) => page.getByLabel(name);
  async function choose() {
    await openSidebarNavSettings(page);
    await page.getByRole("button", { name: /^View:/ }).click();
    await page.getByRole("menuitem", { name: "Shelf", exact: true }).click();
    await leaveSettings(page);
  }
  async function fileProjectIntoNewGroup(project: string, group: string) {
    await label(`Actions for ${project}`).first().click();
    await page.getByRole("menuitem", { name: "Move to group" }).click();
    await page.getByRole("menuitem", { name: "New group…" }).click();
    await page.getByLabel("Group name").last().fill(group);
    await page.getByLabel("Group name").last().press("Enter");
    await expect(page.getByText(group, { exact: true }).first()).toBeVisible();
  }
  async function openArchive() {
    await label(/^Archived, /).click();
  }
  return { page, client, workspace, label, choose, fileProjectIntoNewGroup, openArchive };
}

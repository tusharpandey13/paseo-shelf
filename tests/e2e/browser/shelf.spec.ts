// Copy to packages/app/e2e/browser/shelf.spec.ts in a Paseo checkout. Not run from this repository.
import { expect } from "@playwright/test";
import { test } from "../support/fixtures";
import { withShelf } from "../support/helpers/shelf";

test("E1 select the view and see seeded projects under a machine section", async ({ page }) => {
  await withShelf(page, async (shelf) => {
    await shelf.choose();
    await expect(page.getByText("Other", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Open workspace Shelf workspace$/ }).or(page.getByText(/shelf-/).first())).toBeVisible();
  });
});

test("E2 create a group, move a project, reload, placement persists", async ({ page }) => {
  await withShelf(page, async (shelf) => {
    await shelf.choose();
    const project = (await page.getByLabel(/^Actions for /).first().getAttribute("aria-label"))!.replace("Actions for ", "");
    await shelf.fileProjectIntoNewGroup(project, "Work");
    await page.reload();
    await expect(page.getByText("Work", { exact: true }).first()).toBeVisible();
  });
});

test("E3 archive an agent through the SDK, the box count rises, restore returns it", async ({ page }) => {
  await withShelf(page, async (shelf) => {
    await shelf.choose();
    const agent = await shelf.client.createAgent({ cwd: shelf.workspace.directory, provider: "mock", title: "to archive" });
    await shelf.client.archiveAgent(agent.id);
    await expect(shelf.label(/^Archived, 1 items$/)).toBeVisible({ timeout: 15_000 });
    await shelf.openArchive();
    await page.getByRole("button", { name: /^Unarchive / }).first().click();
    await expect.poll(async () => (await shelf.client.listAgents({ includeArchived: false })).some((entry: { id: string }) => entry.id === agent.id)).toBe(true);
  });
});

test("E4 archive a workspace, open it from the box, Paseo's restore screen shows, restore, row returns", async ({ page }) => {
  await withShelf(page, async (shelf) => {
    await shelf.choose();
    const extra = await shelf.client.createWorkspace({ title: "to restore", cwd: shelf.workspace.directory });
    const agent = await shelf.client.createAgent({ cwd: extra.directory, provider: "mock", title: "inside" });
    await shelf.client.archiveWorkspace(extra.workspaceId);
    await shelf.openArchive();
    await page.getByRole("button", { name: /^Restore / }).first().click();
    await expect(page.getByTestId("workspace-recovery-action")).toBeVisible();
    await page.getByTestId("workspace-recovery-action").click();
    await expect(page.getByRole("button", { name: /^Open workspace to restore$/ })).toBeVisible({ timeout: 30_000 });
    void agent;
  });
});

test("E5 archive a project with its workspaces; the daemon archived them and the project still exists", async ({ page }) => {
  await withShelf(page, async (shelf) => {
    await shelf.choose();
    const project = (await page.getByLabel(/^Actions for /).first().getAttribute("aria-label"))!.replace("Actions for ", "");
    await shelf.label(`Actions for ${project}`).first().click();
    await page.getByRole("menuitem", { name: "Archive project" }).click();
    await page.getByRole("checkbox", { name: /^Also archive its/ }).click();
    await page.getByRole("button", { name: "Archive project" }).last().click();
    await expect.poll(async () => (await shelf.client.listWorkspaces()).length).toBe(0);
    expect((await shelf.client.listProjects()).length).toBeGreaterThan(0);
  });
});

test("E6 a second daemon disconnects: its section dims with cached rows, then returns live", async ({ page }) => {
  test.fixme(true, "Needs the harness's two-daemon fixture; write once that fixture is available at the pinned tag.");
  void page;
});

test("E7 compact viewport: long-press menu, move to group, navigation closes the sidebar", async ({ page }) => {
  await withShelf(
    page,
    async (shelf) => {
      await shelf.choose();
      await page.getByTestId("mobile-sidebar-open").click();
      const row = page.getByLabel(/^Actions for /).first();
      const project = (await row.getAttribute("aria-label"))!.replace("Actions for ", "");
      await shelf.fileProjectIntoNewGroup(project, "Phone");
      await page.getByRole("button", { name: /^Open workspace / }).first().click();
      await expect(page.getByTestId("plugin-sidebar-view")).toBeHidden();
    },
    { viewport: { width: 390, height: 844 } },
  );
});

test("E8 dark theme screenshot of the view matches the baseline", async ({ page }) => {
  await withShelf(page, async (shelf) => {
    await shelf.choose();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.getByTestId("plugin-sidebar-view")).toHaveScreenshot("shelf-dark.png", { maxDiffPixelRatio: 0.02 });
  });
});

test("C1 killing the home host during a layout write leaves no partial document", async ({ page }) => {
  test.fixme(true, "Needs a restartable disposable daemon in the harness; assert that settings/layout.json parses after the kill and that the retry succeeds.");
  void page;
});

test("C4 a host flapping every 2 seconds for a minute keeps one section per host", async ({ page }) => {
  test.fixme(true, "Needs the two-daemon fixture from E6. The component-level version runs in tests/view.test.tsx.");
  void page;
});

test("C7 disabling the plugin while the archive is open closes it without a toast loop", async ({ page }) => {
  await withShelf(page, async (shelf) => {
    await shelf.choose();
    await shelf.openArchive();
    await shelf.client.setPluginEnabled("shelf", false);
    await expect(page.getByLabel("Search the archive")).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole("status")).toHaveCount(0);
    await shelf.client.setPluginEnabled("shelf", true);
  });
});

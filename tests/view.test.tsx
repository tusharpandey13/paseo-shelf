import { act, create, type ReactTestRenderer, type ReactTestInstance } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShelfView } from "../client/view";
import { splitOwnerRepo, tileLetter, typeRamp } from "../client/kit";
import { outsidePress, placeAtPoint } from "../client/menu";
import { notify, resetWorld, world } from "./harness/client";
import { toasts } from "./harness/ui";
import { archiveCacheSchema } from "../shared/schema";
import { HOST_LOAD_GRACE_MS } from "../client/archive";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const theme = {
  colors: {
    surface0: "#000", surface1: "#111", surface2: "#222", border: "#333", foreground: "#fff", foregroundMuted: "#999",
    accent: "#08f", accentForeground: "#fff", statusSuccess: "#0f0", statusWarning: "#fa0", statusDanger: "#f00",
  },
};
const opened: string[] = [];
const props = (compact = false) => ({
  theme,
  layout: { compact, platform: "web" as const },
  active: { workspace: null, agent: null },
  navigation: {
    openWorkspace: (ref: { hostId: string; id: string }) => void opened.push(`ws:${ref.hostId}:${ref.id}`),
    openAgent: () => {},
    openTerminal: () => {},
    openProject: (ref: { hostId: string; id: string }) => void opened.push(`project:${ref.hostId}:${ref.id}`),
  },
  dismiss: () => {},
});

let tree: ReactTestRenderer;
const realSetTimeout = globalThis.setTimeout;
const sleep = (ms: number) => new Promise((resolve) => realSetTimeout(resolve, ms));
async function settle(ms = 30) {
  await act(async () => {
    await sleep(ms);
  });
}
/** Waits until `check` holds, up to `ms`: the archive count passes through two writes before the list shows it. */
async function eventually(check: () => boolean, ms = 6000) {
  for (let waited = 0; waited < ms && !check(); waited += 50) await settle(50);
}
async function mount(compact = false) {
  await act(async () => {
    tree = create(<ShelfView {...props(compact)} />);
  });
  await settle();
}
const all = (pred: (n: ReactTestInstance) => boolean) => tree.root.findAll(pred);
const byLabel = (label: string | RegExp) =>
  all((n) => typeof n.type === "string" && typeof n.props.accessibilityLabel === "string" && (typeof label === "string" ? n.props.accessibilityLabel === label : label.test(n.props.accessibilityLabel)));
async function press(label: string | RegExp, which: "onPress" | "onLongPress" = "onPress", event?: unknown) {
  const nodes = byLabel(label).filter((n) => typeof n.props[which] === "function");
  if (nodes.length === 0) throw new Error(`Nothing to ${which} with label ${String(label)}. Labels: ${all((n) => typeof n.type === "string" && n.props.accessibilityLabel).map((n) => n.props.accessibilityLabel).join(" | ")}`);
  await act(async () => {
    nodes[0].props[which](event);
    await sleep(20);
  });
  await settle();
}
async function type(label: string, text: string) {
  const input = byLabel(label).find((n) => typeof n.props.onChangeText === "function");
  if (!input) throw new Error(`No input ${label}`);
  await act(async () => {
    input.props.onChangeText(text);
  });
}
async function submit(label: string) {
  const input = byLabel(label).find((n) => typeof n.props.onSubmitEditing === "function");
  if (!input) throw new Error(`No input ${label}`);
  await act(async () => {
    input.props.onSubmitEditing();
    await sleep(20);
  });
  await settle();
}
async function escape() {
  const root = all((n) => typeof n.props.onKeyDown === "function")[0];
  await act(async () => {
    root.props.onKeyDown({ key: "Escape" });
  });
}
const cmd = { nativeEvent: { metaKey: true } };
const shift = { nativeEvent: { shiftKey: true } };
const texts = () => all((n) => (n.type as unknown) === "Text").map((n) => [n.props.children].flat().join(""));
const saved = (id: string) => world.settings.get(id)?.values as any;
const has = (label: string | RegExp) => byLabel(label).length > 0;
/** The names of the project rows, top to bottom. */
const projectRows = () => all((n) => typeof n.type === "string" && typeof n.props.onPress === "function" && typeof n.props.onLongPress === "function").map((n) => n.props.accessibilityLabel as string);

async function setGrouping(label: "Project" | "Status" | "Groups" | "Host") {
  await press("Display preferences");
  await press("Grouping");
  await press(label);
}

beforeEach(() => {
  resetWorld();
  toasts.length = 0;
  opened.length = 0;
  world.hosts = [
    { serverId: "mac", label: "MacBook", status: "online" },
    { serverId: "home", label: "Homeserver", status: "online" },
  ];
  world.projects = [
    { hostId: "mac", rootPath: "/work/alpha", displayName: "alpha" },
    { hostId: "mac", rootPath: "/work/beta", displayName: "beta" },
    { hostId: "home", rootPath: "/srv/lab", displayName: "lab" },
  ];
  world.workspaces = [
    { hostId: "mac", id: "w1", name: "feature-x", projectRoot: "/work/alpha", indicator: "running" },
    { hostId: "mac", id: "w2", name: "main", projectRoot: "/work/alpha", indicator: "done" },
  ];
  notify();
});
afterEach(async () => {
  // Real timers first: a test that faked them must not leave its timers or renderer behind.
  vi.useRealTimers();
  await act(async () => tree?.unmount());
  tree = undefined as unknown as ReactTestRenderer;
});

const seedGroups = (placement: Record<string, string> = {}) =>
  world.settings.set("layout", {
    revision: 1,
    values: {
      version: 1,
      mode: "groups",
      groups: [
        { id: "g1", name: "Work", color: "sky", order: 0 },
        { id: "g2", name: "Personal", color: "pink", order: 1 },
      ],
      placement,
    },
  });

describe("sidebar list", () => {
  it("J1: starts as Paseo's own list: Workspaces header, projects, no groups, Archived last", async () => {
    await mount();
    expect(texts()).toEqual(expect.arrayContaining(["Workspaces", "alpha", "beta", "lab", "Archived"]));
    expect(projectRows()).toEqual(["alpha", "beta", "lab"]);
    expect(texts()).not.toContain("Other");
    expect(has("Display preferences")).toBe(true);
    const sections = byLabel(/^(lab|Archived, 0 items)$/);
    expect(sections.map((n) => n.props.accessibilityLabel)).toEqual(["lab", "Archived, 0 items"]);
    expect(saved("layout")).toBeUndefined(); // nothing is written until the user acts
  });

  it("has no search bar and no mode pills", async () => {
    await mount();
    expect(has("Search projects")).toBe(false);
    expect(has(/^Show .* view$/)).toBe(false);
  });

  it("expands a project to its workspaces and opens one", async () => {
    await mount();
    await press("alpha");
    expect(texts()).toEqual(expect.arrayContaining(["feature-x", "main"]));
    await press("Open workspace feature-x");
    expect(opened).toEqual(["ws:mac:w1"]);
  });

  it("A1: a workspace created by an agent appears without user action", async () => {
    await mount();
    await press("alpha");
    await act(async () => {
      world.workspaces.push({ hostId: "mac", id: "w3", name: "agent-made", projectRoot: "/work/alpha" });
      notify();
    });
    expect(texts()).toContain("agent-made");
  });

  it("A2: a project an agent opens appears in the list", async () => {
    await mount();
    await act(async () => {
      world.projects.push({ hostId: "mac", rootPath: "/work/new-one", displayName: "new-one" });
      notify();
    });
    expect(projectRows()).toContain("new-one");
  });

  it("A4: nests a child workspace under its parent when the host reports one", async () => {
    world.workspaces.push({ hostId: "mac", id: "w9", name: "child", projectRoot: "/work/alpha", parent: "w1" });
    notify();
    await mount();
    await press("alpha");
    const parent = byLabel("Open workspace feature-x")[0];
    const row = byLabel("Open workspace child")[0];
    expect(parent).toBeDefined();
    const indent = (node: ReactTestInstance) => [node.props.style].flat(3).find((s: any) => s && s.paddingLeft !== undefined).paddingLeft;
    expect(indent(row)).toBeGreaterThan(indent(parent));
  });

  it("pins show in their own section, led by the project tile", async () => {
    world.workspaces.push({ hostId: "mac", id: "wp", name: "pinned-one", projectRoot: "/work/beta", pinnedAt: "2026-01-01T00:00:00Z" });
    notify();
    await mount();
    const t = texts();
    expect(t).toContain("Pinned");
    expect(t.indexOf("pinned-one")).toBeGreaterThan(t.indexOf("Pinned"));
    expect(t.indexOf("pinned-one")).toBeLessThan(t.indexOf("Workspaces"));
  });

  it("J5: a disconnected host keeps its cached rows, dimmed, and explains a tap", async () => {
    world.settings.set("local", {
      revision: 1,
      values: { cache: { home: { at: "2026-01-01T00:00:00Z", projects: [{ id: "home:/srv/lab", rootPath: "/srv/lab", displayName: "lab", workspaces: [] }] } } },
    });
    world.hosts[1].status = "offline";
    notify();
    await mount();
    expect(projectRows()).toContain("lab, host disconnected");
    await press(/^lab, host disconnected$/);
    expect(toasts.at(-1)?.message).toMatch(/disconnected/);
    await act(async () => {
      world.hosts[1].status = "online";
      notify();
    });
    expect(has("lab")).toBe(true);
    expect(has(/host disconnected/)).toBe(false);
  });

  it("never throws into the placeholder when the host document cannot be read (C3 banner)", async () => {
    world.hostDoc = "invalid";
    await mount();
    expect(texts().join(" ")).toMatch(/could not be read/);
    expect(texts()).toContain("alpha");
    await press("Start with defaults");
    expect(world.hostDoc).toBe("ready");
  });

  it("falls back to device storage when the home host refuses the document", async () => {
    world.hostDoc = "error";
    await mount();
    expect(texts().join(" ")).toMatch(/this device only/);
    await setGrouping("Groups");
    expect(saved("layout-device").mode).toBe("groups");
    expect(saved("layout")).toBeUndefined();
  });

  it("renders in the compact layout with 44px rows", async () => {
    await mount(true);
    expect(texts()).toContain("alpha");
    const row = byLabel("alpha").find((n) => typeof n.props.onPress === "function")!;
    expect([row.parent!.props.style, row.props.style].flat(3).some(Boolean)).toBe(true);
    const style = [row.props.style].flat(3).find((s: any) => s && s.minHeight !== undefined);
    expect(style.minHeight).toBe(44);
  });

  it("uses 36px rows and default 15px names with a pointer", async () => {
    await mount();
    const row = byLabel("alpha").find((n) => typeof n.props.onPress === "function")!;
    expect([row.props.style].flat(3).find((s: any) => s && s.minHeight !== undefined).minHeight).toBe(36);
    const name = all((n) => (n.type as unknown) === "Text" && n.props.children === "alpha")[0];
    expect([name.props.style].flat(3).find((s: any) => s && s.fontSize !== undefined).fontSize).toBe(15);
  });
});

describe("host badge", () => {
  const badges = () => byLabel(/^Host (MacBook|Homeserver)$/).map((n) => n.props.accessibilityLabel as string);

  it("marks each project row with its host's icon when there is more than one host", async () => {
    await mount();
    expect(badges().sort()).toEqual(["Host Homeserver", "Host MacBook", "Host MacBook"]);
    expect(texts()).not.toContain("MacBook"); // icon only: no host name on project rows
  });

  it("is hidden for the local host", async () => {
    world.settings.set("local", { revision: 1, values: { display: { localHostId: "mac" } } });
    await mount();
    expect(badges()).toEqual(["Host Homeserver"]);
  });

  it("is hidden when only one host exists", async () => {
    world.hosts = [world.hosts[0]];
    notify();
    await mount();
    expect(badges()).toEqual([]);
  });

  it("is hidden by Show > Host", async () => {
    await mount();
    await press("Display preferences");
    await press("Show");
    await press("Host");
    expect(saved("local").display.showHost).toBe(false);
    expect(badges()).toEqual([]);
  });
});

describe("menus at the pointer and project rename", () => {
  const alphaRow = () => byLabel("alpha").find((n) => typeof n.props.onPress === "function")!;
  const rightClick = (node: any, x = 120, y = 90) => act(async () => node.props.onContextMenu({ preventDefault() {}, nativeEvent: { clientX: x, clientY: y } }));

  it("a right-click menu opens with its corner at the pointer, upward in the lower half, inside the list", () => {
    const root = { x: 0, y: 0, width: 300, height: 800 };
    expect(placeAtPoint({ x: 120, y: 90 }, root, 240)).toMatchObject({ top: 90, left: 52 });
    expect(placeAtPoint({ x: 20, y: 90 }, root, 240)).toMatchObject({ left: 20 });
    expect(placeAtPoint({ x: 120, y: 700 }, root, 240)).toMatchObject({ bottom: 100 });
  });

  it("right-click passes the pointer to the menu and keeps the row highlighted while it is open", async () => {
    await mount();
    await rightClick(alphaRow());
    expect(has("Project actions")).toBe(true);
    const washes = alphaRow().findAll((n) => (n.type as unknown) === "View" && n.props.pointerEvents === "none");
    expect(washes.length).toBeGreaterThan(0);
  });

  it("a press anywhere outside the menu closes it; on the sidebar it is swallowed, elsewhere it goes through", () => {
    const panel = { contains: (t: unknown) => t === "menu-item" };
    const root = { contains: (t: unknown) => t === "menu-item" || t === "project-row" };
    expect(outsidePress("menu-item", panel, root)).toBe("ignore");
    expect(outsidePress("project-row", panel, root)).toBe("close-swallow");
    expect(outsidePress("paseo-chat", panel, root)).toBe("close");
  });

  it("row hover follows pointer enter and leave, not the Pressable hover callbacks", async () => {
    await mount();
    expect(typeof alphaRow().props.onPointerEnter).toBe("function");
    expect(alphaRow().props.onHoverOut).toBeUndefined();
  });

  it("the project menu lists groups inline and renames a project in place, with a way back", async () => {
    await mount();
    await rightClick(alphaRow());
    for (const label of ["New workspace", "Rename", "Copy path", "Other", "New group…", "Archive project"]) expect(has(label), label).toBe(true);
    await press("Rename");
    await act(async () => byLabel("Project name")[0].props.onChangeText("Alpha app"));
    await act(async () => byLabel("Project name")[0].props.onSubmitEditing());
    expect(saved("layout").projectNames).toMatchObject({ "mac:/work/alpha": "Alpha app" });
    expect(texts()).toContain("Alpha app");
    await rightClick(byLabel("Alpha app").find((n) => typeof n.props.onPress === "function")!);
    await press("Reset name to alpha");
    expect(saved("layout").projectNames).toEqual({});
  });
});

describe("workspace menu", () => {
  const pinnedRow = () => byLabel("Open workspace pinned-one").find((n) => typeof n.props.onPress === "function")!;
  beforeEach(() => {
    world.workspaces.push({ hostId: "mac", id: "wp", name: "pinned-one", projectRoot: "/work/beta", pinnedAt: "2026-01-01T00:00:00Z", branch: "feat/v1" });
    notify();
  });

  it("opens from right-click and offers Paseo's actions a plugin can carry out", async () => {
    await mount();
    await act(async () => pinnedRow().props.onContextMenu({ preventDefault() {} }));
    for (const label of ["Copy path", "Copy branch name", "Rename", "Unpin", "Archive"]) expect(has(label), label).toBe(true);
  });

  it("shows ⋮ in place of the time while the row is hovered", async () => {
    await mount();
    expect(has("Actions for pinned-one")).toBe(false);
    await act(async () => pinnedRow().props.onPointerEnter());
    expect(has("Actions for pinned-one")).toBe(true);
    await press("Actions for pinned-one");
    expect(has("Workspace actions")).toBe(true);
  });

  it("unpins and archives through the workspace's own host", async () => {
    await mount();
    await act(async () => pinnedRow().props.onContextMenu({ preventDefault() {} }));
    await press("Unpin");
    await act(async () => pinnedRow().props.onContextMenu({ preventDefault() {} }));
    await press("Archive");
    expect(world.calls).toContain("pin-workspace:mac:wp:false");
    expect(world.calls).toContain("archive-workspace:mac:wp");
  });

  it("renames in place", async () => {
    await mount();
    await act(async () => pinnedRow().props.onContextMenu({ preventDefault() {} }));
    await press("Rename");
    const field = byLabel("Workspace name")[0];
    await act(async () => field.props.onChangeText("better name"));
    await act(async () => byLabel("Workspace name")[0].props.onSubmitEditing());
    expect(world.calls).toContain("title-workspace:mac:wp:better name");
  });
});

describe("long owner/repo names", () => {
  it("splits at the last slash", () => {
    expect(splitOwnerRepo("someowner/project-specs")).toEqual({ owner: "someowner/", repo: "project-specs" });
    expect(splitOwnerRepo("docs")).toBeNull();
    expect(splitOwnerRepo("/leading")).toBeNull();
  });

  it("lets the owner shrink long before the repo", async () => {
    world.projects.push({ hostId: "mac", rootPath: "/w/k", displayName: "someowner/project-specs" });
    notify();
    await mount();
    const shrink = (text: string) => {
      const node = all((n) => (n.type as unknown) === "Text" && n.props.children === text)[0];
      return [node.props.style].flat(3).find((s: any) => s && s.flexShrink !== undefined).flexShrink;
    };
    expect(shrink("someowner/")).toBeGreaterThan(shrink("project-specs") * 100);
    expect(texts()).toContain("project-specs");
  });
});

describe("Display menu", () => {
  it("copies Paseo's rows and adds Groups and Host to Grouping", async () => {
    await mount();
    await press("Display preferences");
    expect(["Grouping", "Sort", "Title", "Show"].every((label) => has(label))).toBe(true);
    await press("Grouping");
    expect(["Project", "Status", "Groups", "Host"].every((label) => has(label))).toBe(true);
  });

  it("J3: Host grouping gives each host a section and drops the Workspaces header", async () => {
    await mount();
    await setGrouping("Host");
    expect(saved("layout").mode).toBe("host");
    const t = texts();
    expect(t).toEqual(expect.arrayContaining(["MacBook", "Homeserver"]));
    expect(t).not.toContain("Workspaces");
    expect(t.indexOf("alpha")).toBeGreaterThan(t.indexOf("MacBook"));
    expect(t.indexOf("lab")).toBeGreaterThan(t.indexOf("Homeserver"));
    expect(has("Display preferences")).toBe(true); // the first host section carries the button
  });

  it("Status grouping lists workspaces under their status", async () => {
    await mount();
    await setGrouping("Status");
    expect(saved("layout").mode).toBe("status");
    expect(has("Running group")).toBe(true);
    expect(texts()).toContain("feature-x");
  });

  it("filters to one host", async () => {
    await mount();
    await press("Display preferences");
    await press("Host");
    await press("Homeserver");
    expect(projectRows()).toEqual(["lab"]);
  });

  it("sorts by the newest workspace", async () => {
    await mount();
    await press("Display preferences");
    await press("Sort");
    await press("Last prompt");
    expect(saved("local").display.sort).toBe("lastPrompt");
    expect(projectRows()[0]).toBe("alpha");
  });
});

describe("groups", () => {
  async function fileAlphaIntoNewGroup(name: string) {
    await press("Actions for alpha");
    await press("New group…");
    await type("Group name", name);
    await submit("Group name");
  }

  it("J2: creates a group from the project menu, named in place, and files the project into it", async () => {
    await mount();
    await fileAlphaIntoNewGroup("Work");
    const layout = saved("layout");
    expect(layout.mode).toBe("groups");
    expect(layout.groups.map((g: any) => g.name)).toEqual(["Work"]);
    expect(layout.groups[0].color).toBe("violet"); // the first free palette color
    expect(layout.placement["mac:/work/alpha"]).toBe(layout.groups[0].id);
    expect(texts()).toContain("Work");
  });

  it("gives each new group the next free color", async () => {
    await mount();
    await fileAlphaIntoNewGroup("One");
    await press("Actions for beta");
    await press("New group…");
    await type("Group name", "Two");
    await submit("Group name");
    expect(saved("layout").groups.map((g: any) => g.color)).toEqual(["violet", "sky"]);
  });

  it("an empty name cancels the new group", async () => {
    await mount();
    await fileAlphaIntoNewGroup("   ");
    expect(saved("layout")?.groups ?? []).toEqual([]);
    expect(has("Group name")).toBe(false);
  });

  it("Move to group files a project into an existing group", async () => {
    seedGroups();
    await mount();
    await press("Actions for beta");
    await press("Personal");
    expect(saved("layout").placement["mac:/work/beta"]).toBe("g2");
  });

  it("Move to group > Other stores a hand placement into Other", async () => {
    seedGroups({ "mac:/work/beta": "g1" });
    await mount();
    await press("Actions for beta");
    await press("Other");
    expect(saved("layout").placement["mac:/work/beta"]).toBe("");
  });

  it("J2: placement survives a restart (new mount reads the saved document)", async () => {
    await mount();
    await fileAlphaIntoNewGroup("Work");
    await act(async () => tree.unmount());
    await mount();
    expect(texts()).toContain("Work");
  });

  it("lists groups in order with 16px between them and no indent under them", async () => {
    seedGroups({ "mac:/work/alpha": "g1", "mac:/work/beta": "g2" });
    await mount();
    const t = texts();
    expect(t.indexOf("Work")).toBeLessThan(t.indexOf("alpha"));
    expect(t.indexOf("alpha")).toBeLessThan(t.indexOf("Personal"));
    expect(t.indexOf("beta")).toBeLessThan(t.indexOf("Other"));
    expect(t.indexOf("Other")).toBeLessThan(t.indexOf("lab"));
    const gap = (name: string) => {
      let node: ReactTestInstance | null = byLabel(`${name} group`)[0];
      while (node && node.props.style?.marginTop === undefined) node = node.parent;
      return node?.props.style.marginTop;
    };
    expect(gap("Work")).toBe(0); // the first group sits right under the Workspaces header
    expect(gap("Personal")).toBe(16);
    expect(gap("Other")).toBe(16);
    // a project row in a group keeps its normal left padding
    const style = [byLabel("alpha")[0].props.style].flat(3).find((s: any) => s && s.paddingHorizontal !== undefined);
    expect(style.paddingHorizontal).toBe(8);
  });

  it("tints a group row with its color and keeps the folder in that color", async () => {
    seedGroups();
    await mount();
    const row = byLabel("Work group")[0];
    const wash = row.findAll((n) => typeof n.type === "string" && [n.props.style].flat(3).some((s: any) => s && typeof s.backgroundColor === "string" && s.backgroundColor.startsWith("#3d7ea6")))[0];
    expect(wash).toBeDefined();
    const folder = row.findAll((n) => (n.type as unknown) === "Icon" && n.props.name === "Folder")[0];
    expect(folder.props.color).toBe("#3d7ea6");
  });

  it("collapses a group and keeps its count", async () => {
    seedGroups({ "mac:/work/alpha": "g1" });
    await mount();
    await press("Work group");
    expect(saved("layout").groups[0].collapsed).toBe(true);
    expect(texts()).not.toContain("alpha");
  });

  it("J11: the same flow works with the compact layout and touch-only controls", async () => {
    await mount(true);
    await press("Actions for alpha");
    await press("New group…");
    await type("Group name", "Phone");
    await submit("Group name");
    expect(saved("layout").groups[0].name).toBe("Phone");
  });

  it("renames a group in place", async () => {
    seedGroups();
    await mount();
    await press("Actions for group Work");
    await press("Rename");
    await type("Group name", "Job");
    await submit("Group name");
    expect(saved("layout").groups[0].name).toBe("Job");
  });

  it("recolors a group", async () => {
    seedGroups();
    await mount();
    await press("Actions for group Work");
    await press("Color");
    await press("Teal");
    expect(saved("layout").groups[0].color).toBe("teal");
  });

  it("J4: renames a machine and sets its icon", async () => {
    await mount();
    await setGrouping("Host");
    await press("Actions for MacBook");
    await press("Server");
    await press("Actions for MacBook");
    await press("Rename");
    await type("Machine name", "Studio");
    await press("Save");
    expect(saved("layout").hosts.mac).toMatchObject({ icon: "server", alias: "Studio" });
    expect(texts()).toContain("Studio");
  });

  it("deletes a group and returns its projects to Other without deleting them", async () => {
    seedGroups({ "mac:/work/alpha": "g1" });
    await mount();
    await press("Actions for group Work");
    await press("Delete group");
    expect(saved("layout").groups).toHaveLength(2); // the menu item only asks
    await press("Cancel");
    expect(saved("layout").groups).toHaveLength(2);
    await press("Actions for group Work");
    await press("Delete group");
    await press("Delete group");
    expect(saved("layout").groups.map((g: any) => g.id)).toEqual(["g2"]);
    expect(saved("layout").placement).toEqual({});
    expect(texts()).toContain("alpha");
  });

  it("auto-files a new project by rule and never moves a hand-filed one", async () => {
    seedGroups({ "mac:/work/alpha": "g2" });
    await mount();
    await press("Actions for group Work");
    await press("Auto-filing rules");
    await type("Auto-filing for Work", "prefix:/work");
    await press("Save rules");
    expect(saved("layout").placement["mac:/work/beta"]).toBeUndefined();
    const cells = texts();
    expect(cells.indexOf("beta")).toBeGreaterThan(cells.indexOf("Work"));
    expect(cells.indexOf("beta")).toBeLessThan(cells.indexOf("Personal"));
    expect(cells.indexOf("alpha")).toBeGreaterThan(cells.indexOf("Personal"));
  });

  it("J13: exports a layout and imports it on a clean install, keeping unknown hosts", async () => {
    seedGroups({ "mac:/work/alpha": "g1" });
    await mount();
    await act(async () => tree.unmount());
    const exported = JSON.stringify({ ...saved("layout"), hosts: { gone: { order: 0, icon: "cloud" } } });
    resetWorld();
    world.hosts = [{ serverId: "mac", label: "MacBook", status: "online" }];
    world.projects = [{ hostId: "mac", rootPath: "/work/alpha", displayName: "alpha" }];
    notify();
    await mount();
    await press("Display preferences");
    await press("Shelf");
    await press("Import layout");
    await type("Import layout", exported);
    await press("Import");
    expect(saved("layout").groups[0].name).toBe("Work");
    expect(saved("layout").hosts.gone.icon).toBe("cloud");
  });

  it("rejects a broken import, changes nothing and keeps a backup", async () => {
    await mount();
    await press("Display preferences");
    await press("Shelf");
    await press("Import layout");
    await type("Import layout", "{not json");
    await press("Import");
    expect(toasts.at(-1)?.message).toMatch(/Nothing was changed/);
    expect(saved("local").backups[0].text).toBe("{not json");
    expect(saved("layout")).toBeUndefined();
  });
});

describe("multi-select", () => {
  it("⌘-click starts a selection with checkboxes and a toast with Group and an icon-only Archive", async () => {
    await mount();
    await press("alpha", "onPress", cmd);
    expect(texts()).toContain("1 selected");
    expect(has("Group")).toBe(true);
    const archive = byLabel("Archive").find((n) => typeof n.props.onPress === "function")!;
    expect(archive.findAll((n) => (n.type as unknown) === "Text" && n.props.children === "Archive")).toEqual([]);
    expect(archive.findAll((n) => (n.type as unknown) === "Icon" && n.props.name === "Archive")).toHaveLength(1);
    // a plain click now toggles instead of expanding
    await press("beta");
    expect(texts()).toContain("2 selected");
    await press("beta");
    expect(texts()).toContain("1 selected");
    expect(opened).toEqual([]);
  });

  it("a plain click still expands when nothing is selected", async () => {
    await mount();
    await press("alpha");
    expect(texts().join(" ")).not.toMatch(/selected/);
    expect(texts()).toContain("feature-x");
  });

  it("⇧-click selects the range from the anchor", async () => {
    await mount();
    await press("alpha", "onPress", cmd);
    await press("lab", "onPress", shift);
    expect(texts()).toContain("3 selected");
    await press("beta", "onPress", shift); // a nearer Shift-click shrinks the range
    expect(texts()).toContain("2 selected");
  });

  it("Escape ends the selection", async () => {
    await mount();
    await press("alpha", "onPress", cmd);
    await escape();
    expect(texts().join(" ")).not.toMatch(/selected/);
    expect(has("Exit selection")).toBe(false);
  });

  it("the × button ends the selection", async () => {
    await mount();
    await press("alpha", "onPress", cmd);
    await press("Exit selection");
    expect(has("Exit selection")).toBe(false);
  });

  it("a long press starts a selection by touch", async () => {
    await mount(true);
    await press("alpha", "onLongPress");
    expect(texts()).toContain("1 selected");
    await press("beta");
    expect(texts()).toContain("2 selected");
  });

  it("Group files the whole selection into a new group named in place", async () => {
    await mount();
    await press("alpha", "onPress", cmd);
    await press("lab", "onPress", shift);
    await press("Group");
    await press("New group…");
    await type("Group name", "Trio");
    await submit("Group name");
    const layout = saved("layout");
    const id = layout.groups[0].id;
    expect(layout.placement).toEqual({ "mac:/work/alpha": id, "mac:/work/beta": id, "home:/srv/lab": id });
    expect(texts().join(" ")).not.toMatch(/selected/);
  });

  it("Group files the selection into an existing group", async () => {
    seedGroups();
    await mount();
    await press("alpha", "onPress", cmd);
    await press("beta");
    await press("Group");
    await press("Work");
    expect(saved("layout").placement).toEqual({ "mac:/work/alpha": "g1", "mac:/work/beta": "g1" });
  });

  it("Archive hides the selected projects in Shelf without touching their workspaces", async () => {
    await mount();
    await press("alpha", "onPress", cmd);
    await press("beta");
    await press("Archive");
    expect(Object.keys(saved("layout").archivedProjects).sort()).toEqual(["mac:/work/alpha", "mac:/work/beta"]);
    expect(world.calls.filter((c) => c.startsWith("archive-workspace"))).toEqual([]);
    expect(projectRows()).toEqual(["lab"]);
  });
});

describe("archive", () => {
  const entry = (id: string, workspaceId: string | null, at: string) => ({
    agent: { id, title: `agent ${id}`, provider: "pi", archivedAt: at, workspaceId },
    project: { projectName: "alpha", workspaceName: `ws ${workspaceId}`, checkout: { currentBranch: "main" } },
  });
  const openArchive = () => press(/^Archived, /);

  it("J6: archives a project without touching its workspaces", async () => {
    await mount();
    await press("Actions for alpha");
    await press("Archive project");
    await press("Archive project");
    expect(saved("layout").archivedProjects["mac:/work/alpha"].displayName).toBe("alpha");
    expect(world.calls.filter((c) => c.startsWith("archive-workspace"))).toEqual([]);
    expect(projectRows()).not.toContain("alpha");
    expect(has("Archived, 1 items")).toBe(true);
  });

  it("J7: archives the project and each active workspace through Paseo", async () => {
    await mount();
    await press("Actions for alpha");
    await press("Archive project");
    await press(/^Also archive its 2 active workspaces$/);
    await press("Archive project");
    expect(world.calls.filter((c) => c.startsWith("archive-workspace")).sort()).toEqual(["archive-workspace:mac:w1", "archive-workspace:mac:w2"]);
    expect(saved("layout").archivedProjects["mac:/work/alpha"]).toBeDefined();
  });

  it("12: also archiving workspaces reaches the workspace's own host, not the selected one", async () => {
    world.workspaces.push({ hostId: "home", id: "hw", name: "lab-main", projectRoot: "/srv/lab" });
    notify();
    await mount();
    await press("Actions for lab");
    await press("Archive project");
    await press(/^Also archive its 1 active workspace$/);
    await press("Archive project");
    expect(world.calls.filter((c) => c.startsWith("archive-workspace"))).toEqual(["archive-workspace:home:hw"]);
  });

  it("7: the confirmation says worktree checkouts are removed", async () => {
    await mount();
    await press("Actions for alpha");
    await press("Archive project");
    expect(texts().join(" ")).toMatch(/Worktree checkouts that Paseo created/);
  });

  it("the Archived section is the last row; opening it shows a back row and a search field", async () => {
    await mount();
    await openArchive();
    expect(has("Back from Archived")).toBe(true);
    expect(has("Search archived")).toBe(true);
    expect(has("alpha")).toBe(false);
    await press("Back from Archived");
    expect(projectRows()).toEqual(["alpha", "beta", "lab"]);
  });

  it("J10: restoring a project returns it to its previous group", async () => {
    seedGroups({ "mac:/work/alpha": "g1" });
    await mount();
    await press("Actions for alpha");
    await press("Archive project");
    await press("Archive project");
    await openArchive();
    expect(texts()).toContain("Projects");
    await press("Restore alpha");
    expect(saved("layout").archivedProjects).toEqual({});
    expect(saved("layout").placement["mac:/work/alpha"]).toBe("g1");
  });

  it("6: a failed restore of a project says so and keeps the row", async () => {
    await mount();
    await press("alpha", "onPress", cmd);
    await press("Archive");
    await openArchive();
    world.saveFails = true;
    await press("Restore alpha");
    await settle(4500); // each failed write waits for the conflicting document before it tries again
    expect(toasts.at(-1)).toMatchObject({ variant: "error" });
    expect(toasts.map((t) => t.message).join(" ")).not.toMatch(/back in the list/);
    expect(has("Restore alpha")).toBe(true);
  }, 20000);

  it("A3 and J8: archived agents and workspaces appear in the box; restoring an agent unarchives it", async () => {
    world.archived = [
      { hostId: "mac", entries: [entry("a1", "w1", "2026-02-01T00:00:00Z"), entry("a2", "gone", "2026-02-03T00:00:00Z"), entry("a3", "gone", "2026-02-02T00:00:00Z")] },
    ];
    await mount();
    await eventually(() => has("Archived, 4 items"));
    expect(has("Archived, 4 items")).toBe(true); // 3 agents plus the "gone" workspace derived from them
    await openArchive();
    expect(texts()).toEqual(expect.arrayContaining(["Workspaces", "Agents"]));
    await press(/^Unarchive /);
    expect(world.calls).toContain("reload:mac:a2"); // newest first
    await settle(100);
    expect(opened).toContain("ws:mac:gone");
    await press("Back from Archived");
    await eventually(() => has("Archived, 3 items"));
    expect(has("Archived, 3 items")).toBe(true);
  });

  it("J9: restoring a workspace opens Paseo's restore screen for that workspace id", async () => {
    world.archived = [{ hostId: "mac", entries: [entry("a2", "gone", "2026-02-03T00:00:00Z")] }];
    await mount();
    await settle(500);
    await openArchive();
    await press(/^Restore /);
    expect(opened).toEqual(["ws:mac:gone"]);
  });

  it("disables restore for a host that is disconnected and says since when", async () => {
    world.workspaces.push({ hostId: "home", id: "hx", name: "lab-main", projectRoot: "/srv/lab" });
    world.archived = [{ hostId: "home", entries: [entry("a1", "x", "2026-02-01T00:00:00Z")] }];
    await mount();
    await settle(500);
    await act(async () => {
      world.hosts[1].status = "offline";
      notify();
    });
    await openArchive();
    expect(texts().join(" ")).toMatch(/is disconnected\. Showing items as of/);
    expect(byLabel(/^Unarchive /)[0].props.disabled).toBe(true);
  });

  it("filters the archive by search text", async () => {
    world.archived = [{ hostId: "mac", entries: [entry("a1", "x", "2026-02-01T00:00:00Z"), { ...entry("a2", "y", "2026-02-02T00:00:00Z"), agent: { id: "a2", title: "needle", provider: "pi", archivedAt: "2026-02-02T00:00:00Z", workspaceId: "y" } }] }];
    await mount();
    await settle(500);
    await openArchive();
    await eventually(() => texts().includes("needle"));
    await type("Search archived", "needle");
    await eventually(() => !texts().includes("agent a1"));
    expect(texts().filter((t) => t === "needle")).toHaveLength(1);
    expect(texts()).not.toContain("agent a1");
  });
});

describe("hardening", () => {
  it("C6: prunes the placement of a project the daemon removed, keeps the group", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    world.settings.set("layout", {
      revision: 1,
      values: { version: 1, groups: [{ id: "g", name: "Work", color: "blue", order: 0 }], placement: { "mac:/work/alpha": "g", "mac:/work/ghost": "g" } },
    });
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4500);
    });
    const layout = saved("layout");
    expect(layout.placement).toEqual({ "mac:/work/alpha": "g" });
    expect(layout.groups).toHaveLength(1);
    expect(texts()).not.toContain("ghost");
  });

  it("5: forgets the cached rows of a host the app no longer lists", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    world.settings.set("local", {
      revision: 1,
      values: { cache: { removed: { at: "2026-01-01T00:00:00Z", projects: [{ id: "removed:/x", rootPath: "/x", displayName: "x", workspaces: [] }] } } },
    });
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4500);
    });
    expect(Object.keys(saved("local").cache).sort()).toEqual(["home", "mac"]);
  });

  it("does not prune when a host's list is momentarily empty", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    world.settings.set("layout", { revision: 1, values: { version: 1, groups: [{ id: "g", name: "Work", color: "blue", order: 0 }], placement: { "home:/srv/lab": "g" } } });
    world.projects = world.projects.filter((p) => p.hostId !== "home");
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4500);
    });
    expect(saved("layout").placement["home:/srv/lab"]).toBe("g");
  });

  it("C5: renders 300 projects and 5,000 archived agents without long work", async () => {
    world.projects = Array.from({ length: 300 }, (_, i) => ({ hostId: "mac", rootPath: `/p/${i}`, displayName: `proj-${i}` }));
    world.archived = [{ hostId: "mac", entries: Array.from({ length: 5000 }, (_, i) => entry(`a${i}`, i % 7 === 0 ? `w${i}` : null, new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString())) }];
    notify();
    const start = performance.now();
    await mount();
    await settle(800);
    const elapsed = performance.now() - start;
    expect(has("Archived, 5715 items")).toBe(true);
    expect(elapsed).toBeLessThan(5000);
    const t0 = performance.now();
    await act(async () => {
      world.workspaces.push({ hostId: "mac", id: "w-new", name: "n", projectRoot: "/p/1", indicator: "running" });
      notify();
    });
    expect(performance.now() - t0).toBeLessThan(1500);
  }, 60_000);

  it("12: one query serves every project's workspaces, however many rows are open", async () => {
    world.projects = Array.from({ length: 20 }, (_, i) => ({ hostId: "mac", rootPath: `/p/${i}`, displayName: `proj-${i}` }));
    world.workspaces = Array.from({ length: 40 }, (_, i) => ({ hostId: "mac", id: `x${i}`, name: `ws-${i}`, projectRoot: `/p/${i % 20}` }));
    notify();
    await mount();
    for (let i = 0; i < 20; i += 1) await press(`proj-${i}`);
    expect(texts().filter((t) => t.startsWith("ws-"))).toHaveLength(40);
  });
});

function entry(id: string, workspaceId: string | null, at: string) {
  return {
    agent: { id, title: `agent ${id}`, provider: "pi", archivedAt: at, workspaceId },
    project: { projectName: "alpha", workspaceName: `ws ${workspaceId}`, checkout: { currentBranch: "main" } },
  };
}

describe("chaos at component level", () => {
  it("C4: a host that flaps 60 times leaves one row per project and no errors", async () => {
    await mount();
    for (let i = 0; i < 60; i += 1) {
      await act(async () => {
        world.hosts[1].status = i % 2 === 0 ? "offline" : "online";
        notify();
      });
    }
    expect(projectRows().filter((label) => label.startsWith("lab"))).toHaveLength(1);
  });

  it("C7: unmounting while the archive is open throws nothing and loops no toast", async () => {
    world.archived = [{ hostId: "mac", entries: [entry("a1", "x", "2026-02-01T00:00:00Z")] }];
    await mount();
    await settle(400);
    await press(/^Archived, /);
    const before = toasts.length;
    await act(async () => tree.unmount());
    await act(async () => {
      world.hosts[0].status = "offline";
      notify();
      await sleep(50);
    });
    expect(toasts.length).toBe(before);
    await mount();
  });

  it("A5: 200 agents archived in a burst cause a handful of refreshes, not 200", async () => {
    world.agents = Array.from({ length: 200 }, (_, i) => ({ hostId: "mac", id: `x${i}` }));
    world.archived = [{ hostId: "mac", entries: [] }];
    notify();
    await mount();
    await settle(400);
    world.calls.length = 0;
    for (let i = 0; i < 200; i += 1) {
      await act(async () => {
        world.agents = world.agents.slice(1);
        (world.archived[0].entries as unknown[]).push(entry(`x${i}`, null, new Date(Date.UTC(2026, 1, 1, 0, 0, i)).toISOString()));
        notify();
      });
    }
    await settle(2500);
    expect(world.calls.filter((c) => c.startsWith("list:mac")).length).toBeLessThanOrEqual(3);
    expect(has("Archived, 200 items")).toBe(true);
  }, 60_000);

  it("A6: a project removed in Paseo drops out of its group on the next sync", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    seedGroups({ "mac:/work/alpha": "g1", "mac:/work/beta": "g1" });
    await mount();
    await act(async () => {
      world.projects = world.projects.filter((p) => p.rootPath !== "/work/beta");
      notify();
      await vi.advanceTimersByTimeAsync(4500);
    });
    expect(saved("layout").placement).toEqual({ "mac:/work/alpha": "g1" });
    expect(saved("layout").groups).toHaveLength(2);
  });
});

describe("review fixes: archive reads", () => {
  it("1: a restore that cannot be confirmed keeps the row and says so", async () => {
    world.archived = [{ hostId: "mac", entries: [entry("a1", "w1", "2026-02-01T00:00:00Z")] }];
    await mount();
    await settle(500);
    await press(/^Archived, /);
    world.refreshFails = true;
    await press(/^Unarchive /);
    expect(toasts.map((t) => t.message)).toEqual(expect.arrayContaining([expect.stringMatching(/could not confirm/i)]));
    expect(has(/^Unarchive /)).toBe(true);
  });

  it("1: a restore asks for one agent, not the whole archive again", async () => {
    world.archived = [{ hostId: "mac", entries: [entry("a1", "w1", "2026-02-01T00:00:00Z")] }];
    await mount();
    await settle(500);
    await press(/^Archived, /);
    world.calls.length = 0;
    await press(/^Unarchive /);
    expect(world.calls).toContain("refresh:mac:a1");
    expect(world.calls.filter((c) => c.startsWith("list:"))).toEqual([]);
  });

  it("2: restoring an agent on a non-selected host goes to that host", async () => {
    world.workspaces.push({ hostId: "home", id: "hx", name: "lab-main", projectRoot: "/srv/lab" });
    world.archived = [{ hostId: "home", entries: [entry("h1", "hw", "2026-02-01T00:00:00Z")] }];
    await mount();
    await settle(500);
    await press(/^Archived, /);
    await press(/^Unarchive /);
    expect(world.calls).toContain("reload:home:h1");
    expect(world.calls).not.toContain("reload:mac:h1");
  });

  it("4: waits for the workspace list before deriving archived workspaces", async () => {
    world.workspaces = [];
    world.archived = [{ hostId: "mac", entries: [entry("a1", "w1", "2026-02-01T00:00:00Z")] }];
    notify();
    await mount();
    await settle(600);
    expect(world.calls.filter((c) => c.startsWith("list:"))).toEqual([]);
    await act(async () => {
      world.workspaces = [{ hostId: "mac", id: "w1", name: "feature-x", projectRoot: "/work/alpha" }];
      notify();
    });
    await eventually(() => has("Archived, 1 items"));
    expect(has("Archived, 1 items")).toBe(true); // w1 is active, so only the agent is archived
  });

  it("4: a change that arrives while a read is running is read afterwards", async () => {
    world.archived = [{ hostId: "mac", entries: [] }];
    world.listDelay = 2500;
    world.hosts = [world.hosts[0]];
    notify();
    await mount();
    await settle(500);
    await act(async () => {
      (world.archived[0].entries as unknown[]).push(entry("late", null, "2026-03-01T00:00:00Z"));
      world.agents = [{ hostId: "mac", id: "late" }];
      notify();
    });
    await eventually(() => has("Archived, 1 items"));
    expect(has("Archived, 1 items")).toBe(true);
  }, 20000);
});

describe("review fixes: archived projects and host filter", () => {
  it("10: workspaces of a Shelf-archived project leave Pinned and Status grouping", async () => {
    world.workspaces.push({ hostId: "mac", id: "wp", name: "pinned-one", projectRoot: "/work/beta", pinnedAt: "2026-01-01T00:00:00Z" });
    world.workspaces.push({ hostId: "mac", id: "wr", name: "run-beta", projectRoot: "/work/beta", indicator: "running" });
    world.settings.set("layout", { revision: 1, values: { version: 1, mode: "status", archivedProjects: { "mac:/work/beta": { at: "2026-01-01T00:00:00Z", displayName: "beta" } } } });
    notify();
    await mount();
    expect(texts()).not.toContain("Pinned");
    expect(texts()).not.toContain("pinned-one");
    expect(texts()).not.toContain("run-beta");
    expect(texts()).toContain("feature-x");
  });

  it("10: Status grouping follows the Host filter", async () => {
    world.workspaces.push({ hostId: "home", id: "hw", name: "home-run", projectRoot: "/srv/lab", indicator: "running" });
    world.settings.set("layout", { revision: 1, values: { version: 1, mode: "status" } });
    notify();
    await mount();
    expect(texts()).toContain("home-run");
    await press("Display preferences");
    await press("Host");
    await press("Homeserver");
    expect(texts()).toContain("home-run");
    expect(texts()).not.toContain("feature-x");
  });
});

describe("review fixes: archive refresh and cache", () => {
  it("4: with a fresh cache a change reads only the newest pages and writes nothing when nothing changed", async () => {
    const entries = Array.from({ length: 1000 }, (_, i) => entry(`a${i}`, null, new Date(Date.UTC(2026, 5, 1, 0, 0, 0) - i * 1000).toISOString()));
    world.archived = [{ hostId: "mac", entries }];
    notify();
    await mount();
    await settle(600);
    expect(world.calls.filter((c) => c.startsWith("list:mac"))).toHaveLength(5); // the first read is complete
    expect(has("Archived, 1000 items")).toBe(true);
    world.calls.length = 0;
    await act(async () => {
      world.workspaces.push({ hostId: "mac", id: "w9", name: "n", projectRoot: "/work/beta" });
      notify();
    });
    await settle(2000);
    expect(world.calls.filter((c) => c.startsWith("list:mac"))).toEqual(["list:mac:0", "list:mac:200"]);
    expect(world.calls).not.toContain("save:archive-cache");
    // A newly archived agent is merged in, and the older ones stay.
    entries.unshift(entry("fresh", null, new Date(Date.UTC(2026, 5, 1, 1, 0, 0)).toISOString()));
    await act(async () => {
      world.workspaces.push({ hostId: "mac", id: "w10", name: "n", projectRoot: "/work/beta" });
      notify();
    });
    await eventually(() => has("Archived, 1001 items"));
    expect(has("Archived, 1001 items")).toBe(true);
    expect(world.calls.filter((c) => c === "save:archive-cache")).toHaveLength(1);
  });

  it("5: the store the list renders from never parses the archive cache", async () => {
    world.archived = [{ hostId: "mac", entries: [entry("a1", "x", "2026-02-01T00:00:00Z")] }];
    await mount();
    await settle(500);
    await act(async () => tree.unmount()); // only the Probe renders from here on
    const spy = vi.spyOn(archiveCacheSchema, "safeParse");
    const { useShelfStore } = await import("../client/store");
    function Probe() {
      useShelfStore();
      return null;
    }
    await act(async () => void (tree = create(<Probe />)));
    for (let i = 0; i < 5; i += 1) await act(async () => notify());
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("5: the list's archived total comes from local, not from the cache document", async () => {
    world.archived = [{ hostId: "mac", entries: [entry("a1", "x", "2026-02-01T00:00:00Z")] }];
    await mount();
    await settle(500);
    expect(saved("local").archiveCounts).toEqual({ workspaces: 1, agents: 1 });
    expect(has("Archived, 2 items")).toBe(true);
  });

  it("6: a host with no active workspace still refreshes its archive", async () => {
    world.workspaces = [];
    world.archived = [{ hostId: "mac", entries: [entry("a1", "w1", "2026-02-01T00:00:00Z")] }];
    notify();
    await mount();
    await settle(HOST_LOAD_GRACE_MS + 1500);
    expect(world.calls.some((c) => c.startsWith("list:mac"))).toBe(true);
    expect(has("Archived, 2 items")).toBe(true); // the agent and its archived workspace
  });
});

describe("review fixes: store", () => {
  it("2: an outage keeps showing the last shared layout, and recovery replays edits onto a non-empty host layout", async () => {
    world.settings.set("layout", {
      revision: 1,
      values: {
        version: 1,
        mode: "groups",
        groups: [{ id: "g1", name: "Work", color: "sky", order: 0 }, { id: "g2", name: "Personal", color: "pink", order: 1 }],
        placement: { "mac:/work/alpha": "g1" },
        archivedProjects: { "mac:/work/beta": { at: "2026-01-01T00:00:00Z", displayName: "beta" } },
      },
    });
    await mount();
    await settle(200);
    expect(saved("layout-device").groups).toHaveLength(2); // mirrored on the host read
    await act(async () => {
      world.hostDoc = "error";
      notify();
    });
    expect(texts()).toContain("Work"); // the outage still shows the shared groups
    await setGrouping("Status");
    expect(saved("local").fallbackOps).toEqual([{ type: "setMode", mode: "status" }]);
    await act(async () => {
      world.hostDoc = "ready";
      notify();
    });
    await press("Use this device's edits");
    const host = saved("layout");
    expect(host.mode).toBe("status");
    expect(host.groups.map((g: any) => g.id)).toEqual(["g1", "g2"]);
    expect(host.placement).toEqual({ "mac:/work/alpha": "g1" });
    expect(Object.keys(host.archivedProjects)).toEqual(["mac:/work/beta"]);
    expect(saved("local").fallbackOps).toEqual([]);
  });

  it("3: the archive cache lives in its own document, not in `local`", async () => {
    world.archived = [{ hostId: "mac", entries: [entry("a1", "x", "2026-02-01T00:00:00Z")] }];
    await mount();
    await settle(500);
    expect(saved("archive-cache").hosts.mac.agents).toHaveLength(1);
    expect(JSON.stringify(saved("local") ?? {})).not.toMatch(/agent a1/);
    const before = world.calls.filter((c) => c === "save:archive-cache").length;
    await press("Actions for alpha"); // collapse state and menus never rewrite the archive cache
    expect(world.calls.filter((c) => c === "save:archive-cache").length).toBe(before);
  });

  it("3: values keep their identity across renders while a document is unchanged", async () => {
    await mount();
    await press("alpha"); // writes `local` once
    const layoutsSeen = new Set<unknown>();
    const { useShelfStore } = await import("../client/store");
    function Probe() {
      const store = useShelfStore();
      layoutsSeen.add(store.layout);
      return null;
    }
    await act(async () => void (tree = create(<Probe />)));
    await settle();
    const seen = layoutsSeen.size;
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        notify();
      });
    }
    expect(layoutsSeen.size).toBe(seen);
  });

  it("11: edits made while the home host cannot store the layout are offered back when it recovers", async () => {
    world.hostDoc = "error";
    await mount();
    await setGrouping("Groups");
    expect(saved("layout-device").mode).toBe("groups");
    expect(saved("local").fallbackEdits).toBe(true);
    await act(async () => {
      world.hostDoc = "ready";
      notify();
    });
    expect(texts().join(" ")).toMatch(/home host is back/);
    await press("Use this device's edits");
    expect(saved("layout").mode).toBe("groups");
    expect(saved("local").fallbackEdits).toBe(false);
    expect(texts().join(" ")).not.toMatch(/home host is back/);
  });

  it("11: keeping the shared layout forgets the device edits", async () => {
    world.hostDoc = "error";
    await mount();
    await setGrouping("Groups");
    await act(async () => {
      world.hostDoc = "ready";
      notify();
    });
    await press("Keep the shared layout");
    expect(saved("layout")).toBeUndefined();
    expect(saved("local").fallbackEdits).toBe(false);
  });

  it("11: switching storage takes the layout along", async () => {
    seedGroups({ "mac:/work/alpha": "g1" });
    await mount();
    await press("Display preferences");
    await press("Shelf");
    await press("Keep layout on this device only");
    expect(saved("local").storage).toBe("device");
    expect(saved("layout-device").groups.map((g: any) => g.name)).toEqual(["Work", "Personal"]);
    expect(saved("layout-device").placement).toEqual({ "mac:/work/alpha": "g1" });
  });
});

describe("owner review: row details", () => {
  const style = (node: ReactTestInstance) => Object.assign({}, ...[node.props.style].flat(3).filter(Boolean)) as Record<string, any>;
  const iconNames = (node: ReactTestInstance) => node.findAll((n) => (n.type as unknown) === "Icon").map((n) => n.props.name as string);

  it("U1: Host grouping shows no host badge on project rows; other groupings do", async () => {
    await mount();
    expect(has(/^Host /)).toBe(true);
    await setGrouping("Host");
    expect(has(/^Host /)).toBe(false);
    await setGrouping("Groups");
    expect(has(/^Host /)).toBe(true);
  });

  it("U1b: in Host grouping, Pinned rows still name their host under the title, as Paseo's do", async () => {
    world.workspaces.push({ hostId: "mac", id: "wp", name: "pinned-one", projectRoot: "/work/beta", pinnedAt: "2026-01-01T00:00:00Z" });
    notify();
    await mount();
    await setGrouping("Host");
    const row = byLabel("Open workspace pinned-one")[0];
    const rowTexts = row.findAll((n) => (n.type as unknown) === "Text").flatMap((n) => [n.props.children].flat());
    expect(rowTexts).toContain("MacBook");
  });

  it("U8: a running workspace shows Paseo's blue ring, not the theme accent", async () => {
    world.workspaces.push({ hostId: "mac", id: "wp", name: "pinned-one", projectRoot: "/work/beta", pinnedAt: "2026-01-01T00:00:00Z", indicator: "running" });
    notify();
    await mount();
    const ring = byLabel("status running")[0];
    const colors = ring.findAll(() => true).map((n) => style(n)).flatMap((s) => [s.borderColor, s.borderTopColor, s.backgroundColor]);
    expect(colors).toContain("#5caaf6"); // the test theme is dark
    expect(colors).not.toContain("#08f");
  });

  it("U9: text follows the Text size setting, 15px by default, scaled the way Paseo scales its type", async () => {
    await mount();
    const sizeOf = (label: string) => all((n) => (n.type as unknown) === "Text" && [n.props.children].flat().includes(label)).map((n) => style(n).fontSize)[0];
    expect(sizeOf("alpha")).toBe(15);
    await press("Display preferences");
    await press("Shelf");
    await press("Text size");
    await press("14px");
    expect(saved("local").display.textSize).toBe(14);
    expect(sizeOf("alpha")).toBe(14);
  });

  it("U10: Paseo's type ramp: 15px interface gives 13px small text, 14px gives 12px", () => {
    expect(typeRamp(15)).toEqual({ base: 15, sm: 13 });
    expect(typeRamp(14)).toEqual({ base: 14, sm: 12 });
  });

  it("U2: project rows carry only the host icon, at the far right, so the name keeps the room", async () => {
    await mount();
    const badge = byLabel("Host MacBook")[0];
    expect(iconNames(badge)).toEqual(["Laptop"]);
    expect(badge.findAll((n) => (n.type as unknown) === "Text")).toHaveLength(0);
    expect(style(badge).flexShrink).toBe(0);
  });

  it("U3: every project row reserves the same actions width, so badges end at one edge", async () => {
    world.settings.set("local", {
      revision: 1,
      values: { cache: { off: { at: "2026-01-01T00:00:00Z", projects: [{ id: "off:/x", rootPath: "/x", displayName: "cached", workspaces: [] }] } } },
    });
    world.hosts.push({ serverId: "off", label: "Offline box", status: "offline" });
    notify();
    await mount();
    const widths = byLabel("Row actions").map((n) => style(n).width);
    expect(widths.length).toBeGreaterThanOrEqual(4);
    expect(new Set(widths).size).toBe(1);
  });

  it("U4: an owner/repo project's tile shows the repo's first letter", () => {
    expect(tileLetter("someowner/homelab")).toBe("H");
    expect(tileLetter("alpha")).toBe("A");
    expect(tileLetter("a/b/")).toBe("B");
  });

  it("U5: a section chevron shows on hover with a pointer, always when compact", async () => {
    world.workspaces.push({ hostId: "mac", id: "wp", name: "pinned-one", projectRoot: "/work/beta", pinnedAt: "2026-01-01T00:00:00Z" });
    notify();
    await mount();
    expect(iconNames(byLabel("Pinned")[0]).filter((n) => n.startsWith("Chevron"))).toEqual([]);
    await act(async () => byLabel("Pinned")[0].props.onPointerEnter());
    expect(iconNames(byLabel("Pinned")[0]).filter((n) => n.startsWith("Chevron"))).toEqual(["ChevronDown"]);
    await act(async () => tree.unmount());
    await mount(true);
    expect(iconNames(byLabel("Pinned")[0]).filter((n) => n.startsWith("Chevron"))).toEqual(["ChevronDown"]);
  });

  it("U6: the branch is off by default, as in Paseo's rows", async () => {
    world.workspaces.push({ hostId: "mac", id: "wp", name: "pinned-one", projectRoot: "/work/beta", pinnedAt: "2026-01-01T00:00:00Z", branch: "feat/v1" });
    notify();
    await mount();
    expect(texts()).toContain("pinned-one");
    expect(texts()).not.toContain("feat/v1");
    await press("Display preferences");
    await press("Show");
    await press("Branch");
    expect(texts()).toContain("feat/v1");
  });

  it("U6b: Branch saved on by the first build is dropped once; a choice saved since is kept", async () => {
    world.workspaces.push({ hostId: "mac", id: "wp", name: "pinned-one", projectRoot: "/work/beta", pinnedAt: "2026-01-01T00:00:00Z", branch: "feat/v1" });
    world.settings.set("local", { revision: 1, values: { display: { showBranch: true } } });
    notify();
    await mount();
    expect(texts()).not.toContain("feat/v1");
    await act(async () => tree.unmount());
    world.settings.set("local", { revision: 2, values: { display: { revision: 2, showBranch: true } } });
    await mount();
    expect(texts()).toContain("feat/v1");
  });

  it("U7: a host whose name suggests a laptop gets the laptop icon, others the server icon", async () => {
    await mount();
    await setGrouping("Host");
    const section = (label: string) => iconNames(all((n) => typeof n.type === "string" && n.props.accessibilityLabel === label && typeof n.props.onPress === "function")[0]);
    expect(section("MacBook")).toContain("Laptop");
    expect(section("Homeserver")).toContain("Server");
    expect(section("Homeserver")).not.toContain("Laptop");
  });
});

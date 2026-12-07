import { describe, expect, it } from "vitest";
import { applyOp, applyOps, type Op } from "../shared/ops";
import { commit } from "../shared/replay";
import { emptyLayout } from "../shared/schema";

const base = () =>
  applyOps(emptyLayout(), [
    { type: "createGroup", id: "a", name: "A", color: "red" },
    { type: "createGroup", id: "b", name: "B", color: "blue" },
    { type: "createGroup", id: "c", name: "C", color: "emerald" },
  ]);

describe("ops", () => {
  it("creates, renames, recolors and collapses groups", () => {
    const l = applyOps(base(), [
      { type: "renameGroup", id: "a", name: "Alpha" },
      { type: "recolorGroup", id: "a", color: "pink" },
      { type: "collapseGroup", id: "a", collapsed: true },
    ]);
    expect(l.groups[0]).toMatchObject({ name: "Alpha", color: "pink", collapsed: true });
  });

  it("reorders groups and clamps at the ends", () => {
    let l = applyOp(base(), { type: "moveGroup", id: "c", delta: -1 });
    expect(l.groups.map((g) => g.id)).toEqual(["a", "c", "b"]);
    l = applyOp(l, { type: "moveGroup", id: "a", delta: -1 });
    expect(l.groups.map((g) => g.id)).toEqual(["a", "c", "b"]);
    expect(l.groups.map((g) => g.order)).toEqual([0, 1, 2]);
  });

  it("deleting a group returns its projects to Other and keeps others", () => {
    let l = applyOps(base(), [
      { type: "moveProject", projectId: "h:/p1", groupId: "a" },
      { type: "moveProject", projectId: "h:/p2", groupId: "b" },
    ]);
    l = applyOp(l, { type: "deleteGroup", id: "a" });
    expect(l.placement).toEqual({ "h:/p2": "b" });
    expect(l.groups.map((g) => g.id)).toEqual(["b", "c"]);
    expect(l.groups.map((g) => g.order)).toEqual([0, 1]);
  });

  it("archives and unarchives a project without touching placement", () => {
    let l = applyOps(base(), [{ type: "moveProject", projectId: "h:/p", groupId: "a" }]);
    l = applyOp(l, { type: "archiveProject", projectId: "h:/p", at: "2026-01-01T00:00:00Z", displayName: "p" });
    expect(l.archivedProjects["h:/p"].displayName).toBe("p");
    expect(l.placement["h:/p"]).toBe("a");
    l = applyOp(l, { type: "unarchiveProject", projectId: "h:/p" });
    expect(l.archivedProjects).toEqual({});
    expect(l.placement["h:/p"]).toBe("a");
  });

  it("sets host icon and alias and clears the alias", () => {
    let l = applyOp(emptyLayout(), { type: "setHost", hostId: "h", icon: "server", alias: " Home " });
    expect(l.hosts.h).toMatchObject({ icon: "server", alias: "Home" });
    l = applyOp(l, { type: "setHost", hostId: "h", alias: null });
    expect(l.hosts.h.alias).toBeUndefined();
  });

  it("moves hosts, including hosts that have no stored order yet", () => {
    const l = applyOp(emptyLayout(), { type: "moveHost", hostId: "z", delta: -1, hostIds: ["a", "z"] });
    const order = Object.entries(l.hosts).sort((x, y) => x[1].order - y[1].order).map(([id]) => id);
    expect(order).toEqual(["z", "a"]);
  });

  it("prunes placements of one host only", () => {
    const l = applyOps(base(), [
      { type: "moveProject", projectId: "h1:/a", groupId: "a" },
      { type: "moveProject", projectId: "h1:/b", groupId: "a" },
      { type: "moveProject", projectId: "h2:/a", groupId: "a" },
      { type: "pruneProjects", hostId: "h1", keep: ["h1:/a"] },
    ]);
    expect(Object.keys(l.placement).sort()).toEqual(["h1:/a", "h2:/a"]);
  });

  it("ignores moves into a group that does not exist", () => {
    expect(applyOp(base(), { type: "moveProject", projectId: "h:/p", groupId: "nope" }).placement).toEqual({});
  });

  it("does not mutate its input", () => {
    const l = base();
    const frozen = JSON.stringify(l);
    applyOp(l, { type: "deleteGroup", id: "a" });
    expect(JSON.stringify(l)).toBe(frozen);
  });

  const samples: Op[] = [
    { type: "createGroup", id: "a", name: "A", color: "red" },
    { type: "renameGroup", id: "a", name: "Z" },
    { type: "recolorGroup", id: "b", color: "pink" },
    { type: "collapseGroup", id: "b", collapsed: true },
    { type: "deleteGroup", id: "c" },
    { type: "moveProject", projectId: "h:/p", groupId: "a" },
    { type: "moveProject", projectId: "h:/q", groupId: null },
    { type: "archiveProject", projectId: "h:/p", at: "2026-01-01T00:00:00Z", displayName: "p" },
    { type: "unarchiveProject", projectId: "h:/p" },
    { type: "setMode", mode: "host" },
    { type: "setHost", hostId: "h", icon: "cloud", alias: "x" },
    { type: "setRules", id: "a", rules: [{ kind: "name", pattern: "x", caseSensitive: false }] },
    { type: "pruneProjects", hostId: "h", keep: [] },
  ];

  it.each(samples.map((op) => [op.type, op] as const))("%s is idempotent", (_t, op) => {
    const once = applyOp(base(), op);
    expect(applyOp(once, op)).toEqual(once);
  });

  it("operations on different entities commute", () => {
    const pairs: [Op, Op][] = [
      [{ type: "renameGroup", id: "a", name: "X" }, { type: "recolorGroup", id: "b", color: "pink" }],
      [{ type: "moveProject", projectId: "h:/p", groupId: "a" }, { type: "archiveProject", projectId: "h:/q", at: "t", displayName: "q" }],
      [{ type: "deleteGroup", id: "a" }, { type: "moveProject", projectId: "h:/p", groupId: "a" }],
      [{ type: "setHost", hostId: "h1", icon: "cloud" }, { type: "setHost", hostId: "h2", icon: "phone" }],
      [{ type: "setMode", mode: "groups" }, { type: "collapseGroup", id: "c", collapsed: true }],
      [{ type: "archiveProject", projectId: "h:/p", at: "t", displayName: "p" }, { type: "unarchiveProject", projectId: "h:/q" }],
    ];
    for (const [x, y] of pairs) {
      expect(applyOps(base(), [x, y])).toEqual(applyOps(base(), [y, x]));
    }
  });
});

describe("moves into a group deleted meanwhile", () => {
  it("11: reports a failure instead of a silent no-op", async () => {
    let layout = base();
    const backend = {
      async read() {
        return { layout, revision: "1" };
      },
      async write(next: typeof layout) {
        layout = next;
        return true;
      },
    };
    layout = applyOp(layout, { type: "deleteGroup", id: "a" });
    const many = await commit(backend, { type: "moveProjects", projectIds: ["h:/p"], groupId: "a" });
    const one = await commit(backend, { type: "moveProject", projectId: "h:/p", groupId: "a" });
    expect(many.ok).toBe(false);
    expect(one.ok).toBe(false);
    expect(layout.placement).toEqual({});
    expect((await commit(backend, { type: "moveProjects", projectIds: ["h:/p"], groupId: "b" })).ok).toBe(true);
  });
});

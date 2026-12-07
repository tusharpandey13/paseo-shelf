import { describe, expect, it } from "vitest";
import { commit, createQueue, type Backend } from "../shared/replay";
import { applyOp, applyOps, type Op } from "../shared/ops";
import { emptyLayout, GROUP_COLORS, recoverLayout, type Layout } from "../shared/schema";
import { projectId, resolveGroup } from "../shared/identity";

/** Deterministic generator. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** In-memory revision-checked store that yields to the scheduler between read and write. */
function memoryStore(initial: Layout) {
  let layout = initial;
  let revision = 0;
  const commits: Op[] = [];
  return {
    commits,
    get layout() {
      return layout;
    },
    backend(): Backend & { current: Op | null } {
      const self: Backend & { current: Op | null } = {
        current: null,
        async read() {
          await Promise.resolve();
          return { layout: structuredClone(layout), revision: String(revision) };
        },
        async write(next, expected) {
          await Promise.resolve();
          if (String(revision) !== expected) return false;
          layout = next;
          revision += 1;
          if (self.current) commits.push(self.current);
          return true;
        },
      };
      return self;
    },
  };
}

function clientOps(client: "a" | "b", count: number, next: () => number): Op[] {
  // Each client owns its own groups, projects and host, so the two logs touch disjoint entities.
  const groups = [`${client}-g1`, `${client}-g2`, `${client}-g3`];
  const ops: Op[] = groups.map((id) => ({ type: "createGroup", id, name: id, color: "blue" }));
  const projects = Array.from({ length: 8 }, (_, i) => `h-${client}:/p/${i}`);
  while (ops.length < count) {
    const r = next();
    const g = groups[Math.floor(next() * groups.length)];
    const p = projects[Math.floor(next() * projects.length)];
    if (r < 0.3) ops.push({ type: "moveProject", projectId: p, groupId: g });
    else if (r < 0.4) ops.push({ type: "moveProject", projectId: p, groupId: null });
    else if (r < 0.5) ops.push({ type: "renameGroup", id: g, name: `${g}-${ops.length}` });
    else if (r < 0.6) ops.push({ type: "recolorGroup", id: g, color: GROUP_COLORS[Math.floor(next() * GROUP_COLORS.length)] });
    else if (r < 0.7) ops.push({ type: "archiveProject", projectId: p, at: "2026-01-01T00:00:00Z", displayName: p });
    else if (r < 0.8) ops.push({ type: "unarchiveProject", projectId: p });
    else if (r < 0.9) ops.push({ type: "collapseGroup", id: g, collapsed: next() < 0.5 });
    else ops.push({ type: "setHost", hostId: `h-${client}`, icon: next() < 0.5 ? "server" : "cloud", alias: `n${ops.length}` });
  }
  return ops;
}

const canonical = (l: Layout) => ({
  ...l,
  groups: [...l.groups].sort((x, y) => x.id.localeCompare(y.id)).map(({ order: _o, ...rest }) => rest),
});

describe("C2 two clients edit at once", () => {
  it("applies 100 random operations per client with no lost update", async () => {
    for (const seed of [1, 7, 42]) {
      const next = rng(seed);
      const a = clientOps("a", 100, next);
      const b = clientOps("b", 100, next);
      const store = memoryStore(emptyLayout());
      const runClient = async (ops: Op[]) => {
        const backend = store.backend();
        const queue = createQueue();
        await Promise.all(
          ops.map((op) =>
            queue(async () => {
              backend.current = op;
              const result = await commit(backend, op, undefined, 50);
              expect(result.ok).toBe(true);
            }),
          ),
        );
      };
      await Promise.all([runClient(a), runClient(b)]);
      expect(store.commits).toHaveLength(200);
      // The final document equals the serial application of the commit-order log.
      expect(store.layout).toEqual(applyOps(emptyLayout(), store.commits));
      // Disjoint entity sets: the order of the two logs does not matter.
      expect(canonical(store.layout)).toEqual(canonical(applyOps(emptyLayout(), [...a, ...b])));
      expect(canonical(store.layout)).toEqual(canonical(applyOps(emptyLayout(), [...b, ...a])));
      // Each client's own ops stayed in order.
      for (const log of [a, b]) {
        const mine = store.commits.filter((op) => log.includes(op));
        expect(mine).toEqual(log);
      }
    }
  });

  it("gives up after three attempts and reports it", async () => {
    let reads = 0;
    const backend: Backend = {
      async read() {
        reads += 1;
        return { layout: emptyLayout(), revision: String(reads) };
      },
      async write() {
        return false;
      },
    };
    const result = await commit(backend, { type: "setMode", mode: "project" });
    expect(result).toEqual({ ok: false, attempts: 3 });
    expect(reads).toBe(3);
  });

  it("retries a conflicted operation against the fresh document", async () => {
    const store = memoryStore(emptyLayout());
    const backend = store.backend();
    const stale = await backend.read();
    backend.current = { type: "createGroup", id: "x", name: "X", color: "red" };
    expect((await commit(backend, backend.current)).ok).toBe(true);
    backend.current = { type: "setMode", mode: "groups" };
    const result = await commit(backend, backend.current, stale);
    expect(result).toEqual({ ok: true, attempts: 2 });
    expect(store.layout.groups.map((g) => g.id)).toEqual(["x"]);
    expect(store.layout.mode).toBe("groups");
  });
});

describe("C3 corrupt layout", () => {
  it("falls back to defaults with a backup and a banner reason for every corrupt shape", () => {
    for (const text of ["{", "", "[1]", '{"version":2}', '{"mode":5,"groups":{}}', "\u0000garbage"]) {
      const result = recoverLayout(text);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.backup).toBe(text);
        expect(result.layout).toEqual(emptyLayout());
      }
    }
  });
});

describe("C6 project removed on the daemon", () => {
  it("prunes the placement and leaves no ghost row", () => {
    const keepId = projectId("h1", "/keep");
    const goneId = projectId("h1", "/gone");
    let layout = applyOps(emptyLayout(), [
      { type: "createGroup", id: "g", name: "G", color: "red" },
      { type: "moveProject", projectId: keepId, groupId: "g" },
      { type: "moveProject", projectId: goneId, groupId: "g" },
      { type: "moveProject", projectId: projectId("h2", "/other"), groupId: "g" },
    ]);
    layout = applyOp(layout, { type: "pruneProjects", hostId: "h1", keep: [keepId] });
    expect(layout.placement[goneId]).toBeUndefined();
    expect(layout.placement[keepId]).toBe("g");
    expect(layout.placement[projectId("h2", "/other")]).toBe("g");
    expect(layout.groups.map((g) => g.id)).toEqual(["g"]);
    expect(resolveGroup(layout, { hostId: "h1", rootPath: "/gone", displayName: "gone" })).toBe("");
  });
});

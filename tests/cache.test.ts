import { describe, expect, it } from "vitest";
import { capCache, isStale, pruneRemovedHosts, putArchiveCache, putHostCache } from "../shared/cache";
import { emptyArchiveCache, emptyLocal, type HostCache } from "../shared/schema";

const host = (at: string, n = 1): HostCache => ({
  at,
  projects: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, rootPath: `/p/${i}`, displayName: `p${i}`, workspaces: [] })),
});

describe("cache", () => {
  it("detects stale and unparseable timestamps", () => {
    const now = Date.parse("2026-01-02T00:00:00Z");
    expect(isStale("2026-01-01T23:59:00Z", now, 60 * 60 * 1000)).toBe(false);
    expect(isStale("2025-12-01T00:00:00Z", now, 60 * 60 * 1000)).toBe(true);
    expect(isStale("garbage", now, 1)).toBe(true);
  });

  it("drops hosts removed from the configuration", () => {
    expect(Object.keys(pruneRemovedHosts({ a: host("2026-01-01T00:00:00Z"), b: host("2026-01-01T00:00:00Z") }, ["b"]))).toEqual(["b"]);
  });

  it("evicts the oldest host first when over the cap", () => {
    const cache = { old: host("2026-01-01T00:00:00Z", 400), mid: host("2026-01-02T00:00:00Z", 400), new: host("2026-01-03T00:00:00Z", 400) };
    const size = JSON.stringify(cache).length;
    const capped = capCache(cache, Math.floor(size * 0.75));
    expect(Object.keys(capped).sort()).toEqual(["mid", "new"]);
    expect(Object.keys(capCache(cache, 10))).toEqual([]);
  });

  it("keeps everything under the cap", () => {
    const cache = { a: host("2026-01-01T00:00:00Z") };
    expect(capCache(cache)).toEqual(cache);
  });

  it("applies the 2 MB default cap when a host is stored", () => {
    let local = emptyLocal();
    local = putHostCache(local, "a", host("2026-01-01T00:00:00Z", 20000));
    local = putHostCache(local, "b", host("2026-01-02T00:00:00Z", 20000));
    expect(JSON.stringify(local.cache).length).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(local.cache.b).toBeDefined();
  });

  it("never evicts the entry just written: it shortens that entry instead", () => {
    const cache = { old: host("2026-01-01T00:00:00Z", 10), fresh: host("2026-01-05T00:00:00Z", 2000) };
    const size = JSON.stringify(cache.fresh).length;
    const trim = (entry: HostCache): HostCache => ({ ...entry, projects: entry.projects.slice(0, entry.projects.length / 2) });
    const capped = capCache(cache, Math.floor(size * 0.6), { id: "fresh", trim });
    expect(capped.fresh).toBeDefined();
    expect(capped.old).toBeUndefined();
    expect(capped.fresh.projects.length).toBeLessThan(2000);
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(Math.floor(size * 0.6));
  });

  it("keeps the host just written when its own archive is over the 2 MB cap", () => {
    const agents = Array.from({ length: 30000 }, (_, i) => ({ id: `a${i}`, title: `agent number ${i} with a long title`, provider: "pi", archivedAt: "2026-01-01T00:00:00Z", workspaceId: null, projectName: "p" }));
    const doc = putArchiveCache(emptyArchiveCache(), "big", { at: "2026-02-01T00:00:00Z", agents, workspaces: [] });
    expect(doc.hosts.big).toBeDefined();
    expect(JSON.stringify(doc.hosts).length).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(doc.hosts.big.agents[0].id).toBe("a0");
  });

  it("keeps the archive and the project snapshot on separate timestamps", () => {
    let local = putHostCache(emptyLocal(), "h", host("2026-01-01T00:00:00Z"));
    const doc = putArchiveCache(emptyArchiveCache(), "h", { at: "2026-03-01T00:00:00Z", agents: [], workspaces: [] });
    expect(local.cache.h.at).toBe("2026-01-01T00:00:00Z");
    expect(doc.hosts.h.at).toBe("2026-03-01T00:00:00Z");
    local = putHostCache(local, "h", host("2026-04-01T00:00:00Z"));
    expect(doc.hosts.h.at).toBe("2026-03-01T00:00:00Z");
  });
});

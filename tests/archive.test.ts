import { describe, expect, it } from "vitest";
import { archiveKey, countArchive, deriveHostArchive, type ArchiveEntry } from "../shared/archive";

const entry = (id: string, workspaceId: string | null, archivedAt: string | null, project = "proj"): ArchiveEntry => ({
  agent: { id, title: `t-${id}`, provider: "pi", archivedAt, workspaceId },
  project: { projectName: project, workspaceName: `ws-${workspaceId}`, checkout: { currentBranch: "main" } },
});

describe("deriveHostArchive", () => {
  it("keeps only archived agents", () => {
    const out = deriveHostArchive([entry("a", "w1", null), entry("b", "w1", "2026-01-02T00:00:00Z")], new Set(["w1"]));
    expect(out.agents.map((a) => a.id)).toEqual(["b"]);
    expect(out.workspaces).toEqual([]);
  });

  it("derives archived workspaces from agents whose workspace is not active", () => {
    const out = deriveHostArchive(
      [entry("a", "w1", "2026-01-01T00:00:00Z"), entry("b", "w1", "2026-01-03T00:00:00Z"), entry("c", "w2", "2026-01-02T00:00:00Z")],
      new Set(["w2"]),
    );
    expect(out.workspaces).toHaveLength(1);
    expect(out.workspaces[0]).toMatchObject({ id: "w1", agentCount: 2, archivedAt: "2026-01-03T00:00:00Z", branch: "main", projectName: "proj" });
    expect(out.agents).toHaveLength(3);
  });

  it("handles agents without a workspace", () => {
    const out = deriveHostArchive([entry("a", null, "2026-01-01T00:00:00Z")], new Set());
    expect(out.agents).toHaveLength(1);
    expect(out.workspaces).toEqual([]);
  });

  it("ignores duplicate agent entries and sorts newest first", () => {
    const out = deriveHostArchive(
      [entry("a", "w", "2026-01-01T00:00:00Z"), entry("a", "w", "2026-01-01T00:00:00Z"), entry("b", "w2", "2026-02-01T00:00:00Z")],
      new Set(),
    );
    expect(out.agents.map((a) => a.id)).toEqual(["b", "a"]);
    expect(out.workspaces.map((w) => w.id)).toEqual(["w2", "w"]);
  });

  it("keeps duplicate ids on different hosts apart", () => {
    const a = deriveHostArchive([entry("same", "w", "2026-01-01T00:00:00Z")], new Set());
    const b = deriveHostArchive([entry("same", "w", "2026-01-01T00:00:00Z")], new Set());
    expect(archiveKey("h1", "same")).not.toBe(archiveKey("h2", "same"));
    expect(countArchive(2, { h1: a, h2: b })).toEqual({ projects: 2, workspaces: 2, agents: 2 });
  });
});

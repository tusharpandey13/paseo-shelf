import { describe, expect, it } from "vitest";
import { projectId, resolveGroup, ruleMatches } from "../shared/identity";
import { emptyLayout, type Layout } from "../shared/schema";
import { applyOps } from "../shared/ops";

const proj = (rootPath: string, hostId = "h1", displayName = rootPath.split("/").pop() ?? "") => ({ hostId, rootPath, displayName });

describe("identity", () => {
  it("is stable and distinguishes hosts", () => {
    expect(projectId("h1", "/a/b")).toBe("h1:/a/b");
    expect(projectId("h1", "/a/b")).toBe(projectId("h1", "/a/b"));
    expect(projectId("h2", "/a/b")).not.toBe(projectId("h1", "/a/b"));
  });

  it("matches prefixes on folder boundaries, case-insensitively by default", () => {
    const rule = { kind: "prefix", pattern: "/Work/a", caseSensitive: false } as const;
    expect(ruleMatches(rule, proj("/work/a"))).toBe(true);
    expect(ruleMatches(rule, proj("/work/a/sub"))).toBe(true);
    expect(ruleMatches(rule, proj("/work/ab"))).toBe(false);
    expect(ruleMatches({ ...rule, caseSensitive: true }, proj("/work/a"))).toBe(false);
  });

  it("matches globs and names", () => {
    expect(ruleMatches({ kind: "glob", pattern: "/src/*/api", caseSensitive: false }, proj("/src/x/api"))).toBe(true);
    expect(ruleMatches({ kind: "glob", pattern: "/src/*/api", caseSensitive: false }, proj("/src/x/y/api"))).toBe(false);
    expect(ruleMatches({ kind: "glob", pattern: "/src/**/api", caseSensitive: false }, proj("/src/x/y/api"))).toBe(true);
    expect(ruleMatches({ kind: "name", pattern: "infra-*", caseSensitive: false }, proj("/a/Infra-prod"))).toBe(true);
    expect(ruleMatches({ kind: "name", pattern: "homelab", caseSensitive: false }, proj("/a/HomeLab"))).toBe(true);
    expect(ruleMatches({ kind: "glob", pattern: "/a.b", caseSensitive: false }, proj("/axb"))).toBe(false);
  });

  const withRules = (): Layout =>
    applyOps(emptyLayout(), [
      { type: "createGroup", id: "work", name: "Work", color: "blue" },
      { type: "createGroup", id: "infra", name: "Infra", color: "teal" },
      { type: "setRules", id: "work", rules: [{ kind: "prefix", pattern: "/work", caseSensitive: false }] },
      { type: "setRules", id: "infra", rules: [{ kind: "prefix", pattern: "/work/infra", caseSensitive: false }] },
    ]);

  it("lets the first group by order win among matching rules", () => {
    expect(resolveGroup(withRules(), proj("/work/infra/x"))).toBe("work");
  });

  it("puts unmatched projects in Other", () => {
    expect(resolveGroup(withRules(), proj("/home/x"))).toBe("");
  });

  it("lets a hand placement win over rules, including a placement into Other", () => {
    let layout = withRules();
    layout = applyOps(layout, [{ type: "moveProject", projectId: projectId("h1", "/work/a"), groupId: "infra" }]);
    expect(resolveGroup(layout, proj("/work/a"))).toBe("infra");
    layout = applyOps(layout, [{ type: "moveProject", projectId: projectId("h1", "/work/a"), groupId: null }]);
    expect(resolveGroup(layout, proj("/work/a"))).toBe("");
  });

  it("ignores a placement that points at a missing group", () => {
    const layout = withRules();
    layout.placement[projectId("h1", "/home/x")] = "gone";
    expect(resolveGroup(layout, proj("/home/x"))).toBe("");
  });
});

import { formatRules, parseRules, splitProjectId } from "../shared/identity";

describe("rules text and project ids", () => {
  it("round-trips rules and reports bad lines", () => {
    const { rules, invalid } = parseRules("prefix:/work\nGLOB(cs): /src/*/api\n\nnonsense\nname:infra-*");
    expect(rules).toEqual([
      { kind: "prefix", pattern: "/work", caseSensitive: false },
      { kind: "glob", pattern: "/src/*/api", caseSensitive: true },
      { kind: "name", pattern: "infra-*", caseSensitive: false },
    ]);
    expect(invalid).toEqual(["nonsense"]);
    expect(parseRules(formatRules(rules)).rules).toEqual(rules);
  });

  it("splits ids by known host, longest first", () => {
    expect(splitProjectId("h1:/a/b", ["h1", "h2"])).toEqual({ hostId: "h1", rootPath: "/a/b" });
    expect(splitProjectId("h:1:/a", ["h", "h:1"])).toEqual({ hostId: "h:1", rootPath: "/a" });
    expect(splitProjectId("zz:/a", ["h"])).toEqual({ hostId: "zz", rootPath: "/a" });
    expect(splitProjectId("nocolon", [])).toBeNull();
  });
});

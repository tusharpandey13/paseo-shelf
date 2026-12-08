import { describe, expect, it } from "vitest";
import { emptyLayout, emptyLocal, layoutSchema, localSchema, migrateLayout, recoverLayout } from "../shared/schema";

describe("schema", () => {
  it("parses an empty object into a complete document", () => {
    const layout = layoutSchema.parse({});
    expect(layout).toEqual({
      version: 1, mode: "project", hosts: {}, groups: [], placement: {}, archivedProjects: {}, projectNames: {},
    });
    expect(localSchema.parse({}).storage).toBe("host");
  });

  it("keeps unknown fields at every level", () => {
    const raw = {
      version: 1, future: { a: 1 },
      groups: [{ id: "g", name: "Work", color: "blue", order: 0, collapsed: false, rules: [], extra: "x" }],
      hosts: { h: { order: 0, icon: "server", note: "n" } },
    };
    const out = layoutSchema.parse(raw) as Record<string, unknown>;
    expect(out.future).toEqual({ a: 1 });
    expect((out.groups as Record<string, unknown>[])[0].extra).toBe("x");
    expect((out.hosts as Record<string, Record<string, unknown>>).h.note).toBe("n");
    expect(layoutSchema.parse(JSON.parse(JSON.stringify(out)))).toEqual(out);
  });

  it("falls back to defaults for unknown enum values instead of dropping the document", () => {
    const out = layoutSchema.parse({ mode: "weird", groups: [{ id: "g", name: "A", color: "chartreuse" }] });
    expect(out.mode).toBe("project");
    expect(out.groups[0].color).toBe("blue");
  });

  it("reads the mode and color names of the first build", () => {
    const out = layoutSchema.parse({
      mode: "machine",
      groups: [{ id: "a", name: "A", color: "slate" }, { id: "b", name: "B", color: "green" }, { id: "c", name: "C", color: "purple" }],
    });
    expect(out.mode).toBe("host");
    expect(layoutSchema.parse({ mode: "group" }).mode).toBe("groups");
    expect(layoutSchema.parse({ mode: "flat" }).mode).toBe("project");
    expect(out.groups.map((g) => g.color)).toEqual(["blue", "emerald", "violet"]);
  });

  it("migrates version 1 as identity and rejects newer versions", () => {
    const doc = { version: 1, mode: "project" };
    expect(migrateLayout(doc, 1)).toBe(doc);
    expect(() => migrateLayout(doc, 2)).toThrow(/newer/);
  });

  it("builds fresh empty documents each call", () => {
    const a = emptyLayout();
    a.groups.push({ id: "x", name: "x", color: "red", order: 0, collapsed: false, rules: [] });
    expect(emptyLayout().groups).toHaveLength(0);
    expect(emptyLocal().cache).toEqual({});
  });
});

describe("recoverLayout (C3 logic)", () => {
  it.each([
    ["invalid JSON", "{nope"],
    ["an array", "[]"],
    ["a string", '"x"'],
    ["a bad version", '{"version":"two"}'],
    ["an unknown newer version", '{"version":99}'],
    ["a wrong shape", '{"groups":"nope"}'],
  ])("returns defaults and a backup for %s", (_name, text) => {
    const result = recoverLayout(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.backup).toBe(text);
      expect(result.reason.length).toBeGreaterThan(0);
      expect(result.layout).toEqual(emptyLayout());
    }
  });

  it("accepts a valid document", () => {
    const result = recoverLayout(JSON.stringify({ version: 1, mode: "groups" }));
    expect(result.ok && result.layout.mode).toBe("groups");
  });

  it("never throws on arbitrary input", () => {
    for (const text of ["", "null", "0", "{}", "{\"version\":null}", "\u0000", "{\"groups\":[null]}"]) {
      expect(() => recoverLayout(text)).not.toThrow();
    }
  });
});

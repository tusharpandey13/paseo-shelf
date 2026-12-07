import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(__dirname, "..", "client");
const files = readdirSync(dir).filter((name) => /\.tsx?$/.test(name));
const source = (name: string) => readFileSync(join(dir, name), "utf8");

describe("plugin rules for client/", () => {
  it("uses no DOM, no HTML elements and no CSS strings", () => {
    // The paseo-plugin skill's rg audit, with the HTML-element pattern anchored so TypeScript generics such as Promise<boolean> do not match.
    const banned = /document\.|window\.|localStorage|navigator\.|(?<![A-Za-z0-9_$])<[a-z]+[ >]|className=|onClick=/;
    for (const name of files) expect(source(name), name).not.toMatch(banned);
  });

  it("9: takes every color from the theme, except Paseo's tile palette and status-dot colours", () => {
    for (const name of files) {
      const text = source(name).replace(/\/\*\*[\s\S]*?\*\//g, "");
      const body =
        name === "kit.tsx"
          ? text.replace(/export const IDENTITY[\s\S]*?\n};/, "")
          : name === "status.tsx"
            ? text.replace(/^const (LIGHT|DARK) = .*$/gm, "")
            : text;
      expect(body.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [], name).toEqual([]);
    }
  });

  it("10: sizes lists by their content, not by a fixed minimum height", () => {
    for (const name of files) expect(source(name), name).not.toMatch(/minHeight: ?360/);
  });
});

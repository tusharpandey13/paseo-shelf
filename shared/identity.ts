import type { Group, Layout, Rule } from "./schema";
import { OTHER } from "./schema";

export interface ProjectIdentity {
  hostId: string;
  rootPath: string;
  displayName: string;
}

/** Stable across restarts: the host plus the project's root folder. */
export function projectId(hostId: string, rootPath: string): string {
  return `${hostId}:${rootPath}`;
}

function escapeRegex(char: string): string {
  return /[\\^$.*+?()[\]{}|/-]/.test(char) ? `\\${char}` : char;
}

/** `**` crosses folders, `*` and `?` stay inside one folder. */
export function globToRegExp(pattern: string, caseSensitive: boolean): RegExp {
  let source = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "*") {
      if (pattern[i + 1] === "*") {
        source += ".*";
        i += 1;
        if (pattern[i + 1] === "/") i += 1;
      } else source += "[^/]*";
    } else if (char === "?") source += "[^/]";
    else source += escapeRegex(char);
  }
  return new RegExp(`^${source}$`, caseSensitive ? "" : "i");
}

function folderName(rootPath: string): string {
  const trimmed = rootPath.replace(/[\\/]+$/, "");
  return trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1);
}

export function ruleMatches(rule: Rule, project: ProjectIdentity): boolean {
  const cs = rule.caseSensitive === true;
  const fold = (value: string) => (cs ? value : value.toLowerCase());
  if (rule.kind === "prefix") {
    const prefix = fold(rule.pattern);
    const path = fold(project.rootPath);
    if (!path.startsWith(prefix)) return false;
    // "/work/a" must not match "/work/ab"; a trailing slash in the pattern already ends the folder.
    return prefix.endsWith("/") || path.length === prefix.length || path[prefix.length] === "/";
  }
  const target = rule.kind === "name" ? project.displayName : project.rootPath;
  if (rule.kind === "name" && !/[*?]/.test(rule.pattern)) {
    return fold(target) === fold(rule.pattern) || fold(folderName(project.rootPath)) === fold(rule.pattern);
  }
  return globToRegExp(rule.pattern, cs).test(target);
}

export function sortedGroups(groups: readonly Group[]): Group[] {
  return [...groups].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/**
 * Group id for a project, or OTHER. A hand placement always wins, including a hand placement into
 * Other. Rules apply only to projects the user never filed, first matching group by order.
 */
export function resolveGroup(layout: Layout, project: ProjectIdentity): string {
  const id = projectId(project.hostId, project.rootPath);
  const placed = layout.placement[id];
  if (placed !== undefined) {
    if (placed === OTHER) return OTHER;
    if (layout.groups.some((group) => group.id === placed)) return placed;
    // Placement points at a deleted group: the project is back in Other, and rules may take it.
  }
  for (const group of sortedGroups(layout.groups)) {
    if (group.rules?.some((rule) => ruleMatches(rule, project))) return group.id;
  }
  return OTHER;
}

/** Split a project id back into host and root path, using the known host ids so a colon in either part is safe. */
export function splitProjectId(id: string, hostIds: readonly string[]): { hostId: string; rootPath: string } | null {
  const host = [...hostIds].sort((a, b) => b.length - a.length).find((candidate) => id.startsWith(`${candidate}:`));
  if (host) return { hostId: host, rootPath: id.slice(host.length + 1) };
  const cut = id.indexOf(":");
  return cut > 0 ? { hostId: id.slice(0, cut), rootPath: id.slice(cut + 1) } : null;
}

const RULE_LINE = /^(prefix|glob|name)(\(cs\))?:\s*(.+)$/i;

// One rule per line: "prefix:/work", "glob:/src/**/api", "name:infra-*". Add (cs) after the kind for case-sensitive.
export function parseRules(text: string): { rules: Rule[]; invalid: string[] } {
  const rules: Rule[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const match = RULE_LINE.exec(line);
    if (!match) {
      invalid.push(line);
      continue;
    }
    rules.push({
      kind: match[1].toLowerCase() as Rule["kind"],
      pattern: match[3].trim().slice(0, 500),
      caseSensitive: Boolean(match[2]),
    });
  }
  return { rules, invalid };
}

export function formatRules(rules: readonly Rule[]): string {
  return rules.map((rule) => `${rule.kind}${rule.caseSensitive ? "(cs)" : ""}:${rule.pattern}`).join("\n");
}

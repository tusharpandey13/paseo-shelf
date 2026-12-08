import type { GroupColor, HostIcon, HostPref, Layout, Mode, Rule } from "./schema";
import { OTHER } from "./schema";
import { sortedGroups } from "./identity";

/**
 * Every user action is one small operation applied to the latest document. A save conflict re-reads
 * the document and applies the same operation again, so operations are idempotent and each one only
 * touches the entities it names.
 */
export type Op =
  | { type: "createGroup"; id: string; name: string; color: GroupColor }
  | { type: "renameGroup"; id: string; name: string }
  | { type: "renameProject"; projectId: string; name: string | null }
  | { type: "recolorGroup"; id: string; color: GroupColor }
  | { type: "moveGroup"; id: string; delta: -1 | 1 }
  | { type: "collapseGroup"; id: string; collapsed: boolean }
  | { type: "deleteGroup"; id: string }
  | { type: "setRules"; id: string; rules: Rule[] }
  | { type: "moveProject"; projectId: string; groupId: string | null }
  | { type: "moveProjects"; projectIds: string[]; groupId: string | null }
  | { type: "archiveProject"; projectId: string; at: string; displayName: string }
  | { type: "archiveProjects"; projects: { projectId: string; displayName: string }[]; at: string }
  | { type: "unarchiveProject"; projectId: string }
  | { type: "setMode"; mode: Mode }
  | { type: "setHost"; hostId: string; icon?: HostIcon; alias?: string | null }
  | { type: "moveHost"; hostId: string; delta: -1 | 1; hostIds: string[] }
  | { type: "pruneProjects"; hostId: string; keep: string[] }
  | { type: "replace"; layout: Layout };

/** New hosts sort after ordered ones, by id, so creating a preference never depends on creation order. */
const UNORDERED = 1_000_000;

function renumber<T extends { order: number }>(items: T[]): void {
  items.forEach((item, index) => {
    item.order = index;
  });
}

function hostPref(layout: Layout, hostId: string): HostPref {
  const existing = layout.hosts[hostId];
  if (existing) return existing;
  const next: HostPref = { order: UNORDERED, icon: "generic" };
  layout.hosts[hostId] = next;
  return next;
}

/** True when the op names a group the document no longer has: applying it would change nothing. */
export function isRejected(layout: Layout, op: Op): boolean {
  if (op.type !== "moveProject" && op.type !== "moveProjects") return false;
  if (op.groupId === null || op.groupId === OTHER) return false;
  return !layout.groups.some((group) => group.id === op.groupId);
}

/** Pure: returns a new document and leaves the input untouched. */
export function applyOp(input: Layout, op: Op): Layout {
  if (op.type === "replace") return structuredClone(op.layout);
  const layout = structuredClone(input);
  switch (op.type) {
    case "createGroup": {
      if (layout.groups.some((group) => group.id === op.id)) break;
      layout.groups.push({
        id: op.id,
        name: op.name,
        color: op.color,
        order: layout.groups.length,
        collapsed: false,
        rules: [],
      });
      break;
    }
    case "renameGroup": {
      const group = layout.groups.find((item) => item.id === op.id);
      if (group) group.name = op.name;
      break;
    }
    case "recolorGroup": {
      const group = layout.groups.find((item) => item.id === op.id);
      if (group) group.color = op.color;
      break;
    }
    case "collapseGroup": {
      const group = layout.groups.find((item) => item.id === op.id);
      if (group) group.collapsed = op.collapsed;
      break;
    }
    case "setRules": {
      const group = layout.groups.find((item) => item.id === op.id);
      if (group) group.rules = op.rules;
      break;
    }
    case "moveGroup": {
      const ordered = sortedGroups(layout.groups);
      const from = ordered.findIndex((group) => group.id === op.id);
      const to = from + op.delta;
      if (from < 0 || to < 0 || to >= ordered.length) {
        renumber(ordered);
        layout.groups = ordered;
        break;
      }
      [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
      renumber(ordered);
      layout.groups = ordered;
      break;
    }
    case "deleteGroup": {
      layout.groups = sortedGroups(layout.groups).filter((group) => group.id !== op.id);
      renumber(layout.groups);
      for (const [project, group] of Object.entries(layout.placement)) {
        if (group === op.id) delete layout.placement[project];
      }
      break;
    }
    case "moveProject": {
      if (op.groupId === null || op.groupId === OTHER) layout.placement[op.projectId] = OTHER;
      else if (layout.groups.some((group) => group.id === op.groupId)) {
        layout.placement[op.projectId] = op.groupId;
      }
      break;
    }
    case "moveProjects": {
      const known = op.groupId === null || op.groupId === OTHER || layout.groups.some((group) => group.id === op.groupId);
      if (known) for (const projectId of op.projectIds) layout.placement[projectId] = op.groupId ?? OTHER;
      break;
    }
    case "archiveProjects": {
      for (const { projectId, displayName } of op.projects) {
        if (!layout.archivedProjects[projectId]) layout.archivedProjects[projectId] = { at: op.at, displayName };
      }
      break;
    }
    case "archiveProject": {
      if (!layout.archivedProjects[op.projectId]) {
        layout.archivedProjects[op.projectId] = { at: op.at, displayName: op.displayName };
      }
      break;
    }
    case "unarchiveProject": {
      delete layout.archivedProjects[op.projectId];
      break;
    }
    case "renameProject": {
      const name = op.name?.trim().slice(0, 80) ?? "";
      if (name === "") delete layout.projectNames[op.projectId];
      else layout.projectNames[op.projectId] = name;
      break;
    }
    case "setMode": {
      layout.mode = op.mode;
      break;
    }
    case "setHost": {
      const pref = hostPref(layout, op.hostId);
      if (op.icon) pref.icon = op.icon;
      if (op.alias !== undefined) {
        if (op.alias === null || op.alias.trim() === "") delete pref.alias;
        else pref.alias = op.alias.trim();
      }
      break;
    }
    case "moveHost": {
      const ids = [...new Set([...op.hostIds, ...Object.keys(layout.hosts)])];
      for (const id of ids) hostPref(layout, id);
      const ordered = ids.sort(
        (a, b) => layout.hosts[a].order - layout.hosts[b].order || a.localeCompare(b),
      );
      const from = ordered.indexOf(op.hostId);
      const to = from + op.delta;
      if (from >= 0 && to >= 0 && to < ordered.length) {
        [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
      }
      ordered.forEach((id, index) => {
        layout.hosts[id].order = index;
      });
      break;
    }
    case "pruneProjects": {
      const keep = new Set(op.keep);
      const prefix = `${op.hostId}:`;
      for (const id of Object.keys(layout.placement)) {
        if (id.startsWith(prefix) && !keep.has(id)) delete layout.placement[id];
      }
      break;
    }
  }
  return layout;
}

export function applyOps(layout: Layout, ops: readonly Op[]): Layout {
  return ops.reduce(applyOp, layout);
}

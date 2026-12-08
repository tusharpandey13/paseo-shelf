import { z } from "zod";

export const HOST_ICONS = ["generic", "laptop", "desktop", "server", "cloud", "phone"] as const;
export type HostIcon = (typeof HOST_ICONS)[number];

/** The names of Paseo's project-tile palette, in the order a new group takes them. */
export const GROUP_COLORS = [
  "violet",
  "sky",
  "emerald",
  "orange",
  "pink",
  "indigo",
  "teal",
  "red",
  "amber",
  "blue",
] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];

/** Color names from the first build map onto the nearest palette name. */
const LEGACY_COLORS: Record<string, GroupColor> = { slate: "blue", green: "emerald", purple: "violet" };

/** Grouping choices of the Display menu. "project" is Paseo's own list and the default. */
export const MODES = ["project", "status", "groups", "host"] as const;
export type Mode = (typeof MODES)[number];

/** Mode names from the first build map onto the new grouping choices. */
const LEGACY_MODES: Record<string, Mode> = { machine: "host", group: "groups", flat: "project" };

const renamed = (table: Record<string, string>) => (value: unknown) =>
  typeof value === "string" && value in table ? table[value] : value;

export const LAYOUT_VERSION = 1;

/** Sentinel group id: the project was filed into "Other" by hand, so rules must not move it. */
export const OTHER = "";

export const ruleSchema = z.looseObject({
  kind: z.enum(["prefix", "glob", "name"]),
  pattern: z.string().min(1).max(500),
  caseSensitive: z.boolean().default(false),
});
export type Rule = z.infer<typeof ruleSchema>;

export const groupSchema = z.looseObject({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  color: z.preprocess(renamed(LEGACY_COLORS), z.enum(GROUP_COLORS)).catch("blue"),
  order: z.number().default(0),
  collapsed: z.boolean().default(false),
  rules: z.array(ruleSchema).default([]),
});
export type Group = z.infer<typeof groupSchema>;

export const hostPrefSchema = z.looseObject({
  order: z.number().default(0),
  icon: z.enum(HOST_ICONS).catch("generic"),
  alias: z.string().max(60).optional(),
});
export type HostPref = z.infer<typeof hostPrefSchema>;

export const archivedProjectSchema = z.looseObject({
  at: z.string(),
  displayName: z.string(),
});
export type ArchivedProject = z.infer<typeof archivedProjectSchema>;

/** The shared layout document. Unknown fields survive a parse and a save. */
export const layoutSchema = z.looseObject({
  version: z.number().int().positive().default(LAYOUT_VERSION),
  mode: z.preprocess(renamed(LEGACY_MODES), z.enum(MODES)).catch("project").default("project"),
  hosts: z.record(z.string(), hostPrefSchema).default({}),
  groups: z.array(groupSchema).default([]),
  placement: z.record(z.string(), z.string()).default({}),
  archivedProjects: z.record(z.string(), archivedProjectSchema).default({}),
  /** Display names the user gave projects in Shelf. Paseo's own project name is unchanged. */
  projectNames: z.record(z.string(), z.string().max(80)).default({}),
});
export type Layout = z.infer<typeof layoutSchema>;

export const cachedWorkspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export const cachedProjectSchema = z.object({
  id: z.string(),
  rootPath: z.string(),
  displayName: z.string(),
  workspaces: z.array(cachedWorkspaceSchema).default([]),
});
export type CachedProject = z.infer<typeof cachedProjectSchema>;

export const archivedAgentSchema = z.object({
  id: z.string(),
  title: z.string().nullable().default(null),
  provider: z.string().default(""),
  archivedAt: z.string(),
  workspaceId: z.string().nullable().default(null),
  projectName: z.string().default(""),
});
export type ArchivedAgent = z.infer<typeof archivedAgentSchema>;

export const archivedWorkspaceSchema = z.object({
  id: z.string(),
  name: z.string().default(""),
  projectName: z.string().default(""),
  branch: z.string().nullable().default(null),
  archivedAt: z.string(),
  agentCount: z.number().default(0),
});
export type ArchivedWorkspace = z.infer<typeof archivedWorkspaceSchema>;

/** The projects a host had when it was last online. `at` is when that list was read. */
export const hostCacheSchema = z.object({
  at: z.string(),
  projects: z.array(cachedProjectSchema).default([]),
});
export type HostCache = z.infer<typeof hostCacheSchema>;

/** One host's archived agents and workspaces. `at` is when this list was read, not the projects'. */
export const archiveCacheEntrySchema = z.object({
  at: z.string(),
  agents: z.array(archivedAgentSchema).default([]),
  workspaces: z.array(archivedWorkspaceSchema).default([]),
});
export type ArchiveCacheEntry = z.infer<typeof archiveCacheEntrySchema>;

/** The archive cache has its own device document, so it can reach megabytes without slowing the small ones. */
export const archiveCacheSchema = z.looseObject({
  version: z.number().int().positive().default(1),
  hosts: z.record(z.string(), archiveCacheEntrySchema).default({}),
});
export type ArchiveCache = z.infer<typeof archiveCacheSchema>;

export const SORTS = ["manual", "created", "lastPrompt"] as const;
export type Sort = (typeof SORTS)[number];
export const TITLES = ["title", "branch"] as const;
export type TitleMode = (typeof TITLES)[number];

export const TEXT_SIZE_MIN = 12;
export const TEXT_SIZE_MAX = 18;
export const DEFAULT_TEXT_SIZE = 15;
const DISPLAY_REVISION = 2;

/** The Display menu's choices that Shelf keeps for the device. */
const displayFields = z.looseObject({
  /** 2 from the release where Branch became off by default; see `displaySchema`. */
  revision: z.number().int().default(DISPLAY_REVISION),
  sort: z.enum(SORTS).catch("manual").default("manual"),
  title: z.enum(TITLES).catch("title").default("title"),
  /** Off by default, as in Paseo's own sidebar rows. */
  showBranch: z.boolean().default(false),
  showHost: z.boolean().default(true),
  showActivity: z.boolean().default(true),
  /**
   * Paseo's Interface size, in px. Plugins cannot read Paseo's own setting, so Shelf keeps a copy and
   * scales its type the way Paseo does.
   */
  textSize: z.number().int().min(TEXT_SIZE_MIN).max(TEXT_SIZE_MAX).catch(DEFAULT_TEXT_SIZE).default(DEFAULT_TEXT_SIZE),
  /** Only projects of this host, or every host when null. */
  hostFilter: z.string().nullable().default(null),
  /** The host this device runs on. Its rows carry no host badge, as in Paseo. */
  localHostId: z.string().nullable().default(null),
});
export const displayTextSize = displayFields.shape.textSize;

/**
 * Display choices saved before revision 2 carry Branch on, the first build's default. Paseo's rows show no
 * branch by default, so those saved values drop it once; anything saved since keeps the user's choice.
 */
export const displaySchema = z.preprocess((value) => {
  if (!value || typeof value !== "object") return value;
  const saved = value as { revision?: unknown; showBranch?: unknown };
  if (typeof saved.revision === "number" && saved.revision >= DISPLAY_REVISION) return value;
  const { showBranch: _dropped, ...rest } = saved;
  return { ...rest, revision: DISPLAY_REVISION };
}, displayFields);
export type Display = z.infer<typeof displaySchema>;

/** Per-installation preferences and caches. Never leaves the device. */
export const localSchema = z.looseObject({
  version: z.number().int().positive().default(1),
  storage: z.enum(["host", "device"]).catch("host").default("host"),
  collapsedHosts: z.array(z.string()).default([]),
  expandedProjects: z.array(z.string()).default([]),
  cache: z.record(z.string(), hostCacheSchema).default({}),
  display: displaySchema.default(() => displaySchema.parse({})),
  /** Edits made on the device copy while the home host could not store the layout. */
  fallbackEdits: z.boolean().default(false),
  /** The operations behind those edits, in order, replayed onto the host layout when it recovers. */
  fallbackOps: z.array(z.looseObject({ type: z.string() })).default([]),
  /** Archived workspaces and agents as last counted, so the list can show the total without reading the cache. */
  archiveCounts: z.object({ workspaces: z.number().default(0), agents: z.number().default(0) }).default({ workspaces: 0, agents: 0 }),
  collapsedSections: z.array(z.string()).default([]),
  backups: z.array(z.object({ at: z.string(), reason: z.string(), text: z.string() })).default([]),
});
export type Local = z.infer<typeof localSchema>;

export function emptyLayout(): Layout {
  return layoutSchema.parse({});
}
export function emptyLocal(): Local {
  return localSchema.parse({});
}
export function emptyArchiveCache(): ArchiveCache {
  return archiveCacheSchema.parse({});
}

/** Migrate a stored layout from an older schema version. Version 1 is the first, so only the guard exists. */
export function migrateLayout(values: unknown, fromVersion: number): unknown {
  if (fromVersion > LAYOUT_VERSION) {
    throw new Error("This layout was written by a newer Shelf. Update the plugin to read it.");
  }
  return values;
}

export type Recovery =
  | { ok: true; layout: Layout }
  | { ok: false; layout: Layout; reason: string; backup: string };

/**
 * Parse layout text (an imported or stored document). Never throws. On failure it returns defaults
 * plus the original text so the caller can keep a backup copy and show a recovery banner.
 */
export function recoverLayout(text: string): Recovery {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, layout: emptyLayout(), reason: "The layout is not valid JSON.", backup: text };
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return { ok: false, layout: emptyLayout(), reason: "The layout is not an object.", backup: text };
  }
  const version = (json as { version?: unknown }).version;
  if (version !== undefined && (typeof version !== "number" || !Number.isInteger(version) || version < 1)) {
    return { ok: false, layout: emptyLayout(), reason: "The layout version is invalid.", backup: text };
  }
  try {
    const migrated = migrateLayout(json, typeof version === "number" ? version : LAYOUT_VERSION);
    const parsed = layoutSchema.safeParse(migrated);
    if (!parsed.success) {
      return { ok: false, layout: emptyLayout(), reason: "The layout has an unexpected shape.", backup: text };
    }
    return { ok: true, layout: parsed.data };
  } catch (error) {
    return {
      ok: false,
      layout: emptyLayout(),
      reason: error instanceof Error ? error.message : String(error),
      backup: text,
    };
  }
}

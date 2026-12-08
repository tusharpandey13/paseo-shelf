import { useMemo, useRef, useSyncExternalStore } from "react";

export interface WorldProject { hostId: string; rootPath: string; displayName: string }
export interface WorldWorkspace {
  hostId: string; id: string; name: string; projectRoot: string; indicator?: string;
  pinnedAt?: string | null; parent?: string | null; branch?: string | null;
}
export interface WorldHost { serverId: string; label: string; status: "online" | "offline" | "connecting" | "idle" | "error" }
export interface ArchivedFixture { hostId: string; entries: unknown[] }

export const world = {
  hosts: [] as WorldHost[],
  projects: [] as WorldProject[],
  workspaces: [] as WorldWorkspace[],
  agents: [] as { hostId: string; id: string }[],
  archived: [] as ArchivedFixture[],
  settings: new Map<string, { revision: number; values: unknown }>(),
  /** Behaviour of the host-scope layout document. */
  /** Make agent refresh() reject, as a dropped connection would. */
  refreshFails: false,
  /** Make every settings save fail, as a dropped connection would. */
  saveFails: false,
  /** Delay every agents.list call, to model a slow host. */
  listDelay: 0,
  hostDoc: "ready" as "ready" | "error" | "invalid" | "loading",
  calls: [] as string[],
  listeners: new Set<() => void>(),
  version: 0,
};

export function resetWorld() {
  world.hosts = [];
  world.projects = [];
  world.workspaces = [];
  world.agents = [];
  world.archived = [];
  world.settings = new Map();
  world.hostDoc = "ready";
  world.refreshFails = false;
  world.saveFails = false;
  world.listDelay = 0;
  world.calls = [];
  world.version += 1;
  notify();
}
export function notify() {
  world.version += 1;
  for (const listener of [...world.listeners]) listener();
}
function useWorld(): number {
  return useSyncExternalStore(
    (listener) => {
      world.listeners.add(listener);
      return () => void world.listeners.delete(listener);
    },
    () => world.version,
  );
}

const ref = (kind: string, hostId: string, id: string) => ({ kind, hostId, id, key: `${hostId}:${id}` });
const projectKeyOf = (hostId: string, root: string) => `${hostId}:${root}`;

function projectSnapshot(p: WorldProject) {
  return { ref: ref("project", p.hostId, p.rootPath), hostId: p.hostId, displayName: p.displayName, rootPath: p.rootPath, kind: "git" };
}
function workspaceSnapshot(w: WorldWorkspace) {
  const project = world.projects.find((p) => p.hostId === w.hostId && p.rootPath === w.projectRoot);
  return {
    projectDisplayName: project?.displayName ?? w.projectRoot, projectRootPath: w.projectRoot,
    ref: ref("workspace", w.hostId, w.id), hostId: w.hostId, id: w.id, name: w.name, title: null,
    project: ref("project", w.hostId, w.projectRoot), indicator: w.indicator ?? "done", pinnedAt: w.pinnedAt ?? null,
    lastPromptAt: null, createdAt: null, branch: w.branch ?? null,
    parentWorkspace: w.parent ? ref("workspace", w.hostId, w.parent) : null, labels: [],
  };
}

type Snap = { ref: ReturnType<typeof ref>; hostId: string } & Record<string, any>;
function query(all: Snap[], q: any = {}): any {
  let items = all.filter((s) => (!q.hosts || q.hosts.includes(s.hostId)) && (!q.where || q.where(s)));
  if (typeof q.orderBy === "function") items = [...items].sort(q.orderBy);
  else if (typeof q.orderBy === "string") items = [...items].sort((a, b) => String(a[q.orderBy]).localeCompare(String(b[q.orderBy])));
  if (!q.groupBy) return items.map((s) => s.ref);
  const groups = new Map<string, { key: string; title: string | null; color: string | null; items: unknown[] }>();
  for (const s of items) {
    const r = q.groupBy(s);
    for (const g of Array.isArray(r) ? r : [r]) {
      const spec = typeof g === "string" ? { key: g } : g;
      const entry = groups.get(spec.key) ?? { key: spec.key, title: spec.title ?? null, color: spec.color ?? null, items: [] as unknown[] };
      entry.items.push(s.ref);
      groups.set(spec.key, entry);
    }
  }
  return [...groups.values()];
}

const online = (hostId: string) => world.hosts.some((h) => h.serverId === hostId && h.status === "online");

export function useProjects(q?: any) {
  useWorld();
  return query(world.projects.filter((p) => online(p.hostId)).map(projectSnapshot) as any, q);
}
export function useWorkspaces(q?: any) {
  useWorld();
  return query(world.workspaces.filter((w) => online(w.hostId)).map(workspaceSnapshot) as any, q);
}
export function useAgents(q?: any) {
  useWorld();
  return query(world.agents.filter((a) => online(a.hostId)).map((a) => ({ ref: ref("agent", a.hostId, a.id), hostId: a.hostId })) as any, q);
}
export function useWorkspace(r: { hostId: string; id: string }) {
  useWorld();
  const w = world.workspaces.find((x) => x.hostId === r.hostId && x.id === r.id);
  return w && online(w.hostId) ? workspaceSnapshot(w) : null;
}
export function useHosts() {
  useWorld();
  return useMemo(() => world.hosts.map((h) => ({ ...h })), [world.version]);
}
export function getPaseoClient(hostId: string) {
  if (!online(hostId)) throw new Error("Paseo host is disconnected");
  return fakeApi(hostId);
}
const apis = new Map<string, ReturnType<typeof fakeApi>>();
/** One API per host for the app's lifetime, like the real installation API. */
export function usePaseo() {
  const id = world.hosts[0]?.serverId ?? "none";
  if (!apis.has(id)) apis.set(id, fakeApi(id));
  return apis.get(id)!;
}

function fakeApi(selectedHostId: string) {
  const hostId = selectedHostId;
  return {
    agents: {
      async list(options: any) {
        const fixture = world.archived.find((a) => a.hostId === hostId);
        const all = (fixture?.entries ?? []) as any[];
        const limit = options?.page?.limit ?? 200;
        const start = options?.page?.cursor ? Number(options.page.cursor) : 0;
        const slice = all.slice(start, start + limit);
        const more = start + limit < all.length;
        world.calls.push(`list:${hostId}:${start}`);
        if (world.refreshFails) throw new Error("connection dropped");
        if (world.listDelay) await new Promise((resolve) => setTimeout(resolve, world.listDelay));
        return { entries: slice, pageInfo: { hasMore: more, nextCursor: more ? String(start + limit) : null } };
      },
      ref(target: string | { hostId: string; id: string }) {
        // Like the real reference API: an object ref routes to its own host, a string stays on the selected one.
        const id = typeof target === "string" ? target : target.id;
        const hostId = typeof target === "string" ? selectedHostId : target.hostId;
        return {
          async refresh() {
            world.calls.push(`refresh:${hostId}:${id}`);
            if (world.refreshFails) throw new Error("connection dropped");
            const fixture = world.archived.find((a) => a.hostId === hostId);
            const found = (fixture?.entries as any[] | undefined)?.find((entry) => entry.agent.id === id);
            return found ? { agent: { ...found.agent }, project: null } : null;
          },
          async reload() {
            world.calls.push(`reload:${hostId}:${id}`);
            const fixture = world.archived.find((a) => a.hostId === hostId);
            if (fixture) {
              for (const entry of fixture.entries as any[]) if (entry.agent.id === id) entry.agent.archivedAt = null;
            }
          },
        };
      },
    },
    workspaces: {
      ref(r: any) {
        // Like agents.ref: an object ref routes to its own host, a string stays on the selected one.
        const id = typeof r === "string" ? r : r.id;
        const target = typeof r === "string" ? selectedHostId : r.hostId;
        return {
          async archive() { world.calls.push(`archive-workspace:${target}:${id}`); },
          async setPinned(pinned: boolean) { world.calls.push(`pin-workspace:${target}:${id}:${pinned}`); },
          async setTitle(title: string | null) { world.calls.push(`title-workspace:${target}:${id}:${title}`); },
        };
      },
    },
  };
}

/** In-memory settings with real revision checks. */
export function useSettings(definition: { id: string; scope: "host" | "device"; schema: any; migrate?: any }) {
  useWorld();
  const hostBlocked = definition.scope === "host" && world.hostDoc !== "ready";
  const entry = world.settings.get(definition.id);
  // Like the real hook, hand out a freshly parsed object on every render.
  const parsed = hostBlocked ? null : definition.schema.safeParse(structuredClone(entry?.values ?? {}));
  const revision = String(entry?.revision ?? 0);
  const actions = {
    saving: false,
    saveError: null,
    async save(values: unknown, rev: string) {
      const current = String(world.settings.get(definition.id)?.revision ?? 0);
      if (world.saveFails || rev !== current) return false;
      const result = definition.schema.safeParse(values);
      if (!result.success) return false;
      world.settings.set(definition.id, { revision: Number(current) + 1, values: JSON.parse(JSON.stringify(result.data)) });
      world.calls.push(`save:${definition.id}`);
      notify();
      return true;
    },
    async reset() {
      world.settings.set(definition.id, { revision: (world.settings.get(definition.id)?.revision ?? 0) + 1, values: {} });
      if (definition.scope === "host") world.hostDoc = "ready";
      notify();
      return true;
    },
    async reload() {},
  };
  const stable = useRef(actions);
  stable.current = actions;
  if (hostBlocked) {
    if (world.hostDoc === "loading") return { status: "loading", ...actions };
    if (world.hostDoc === "invalid") return { status: "invalid", error: "bad", revision, ...actions };
    return { status: "error", error: "no permission", ...actions };
  }
  if (!parsed || !parsed.success) return { status: "invalid", error: "bad", revision, ...actions };
  return { status: "ready", values: parsed.data, revision, ...actions };
}

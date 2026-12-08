import { useEffect, useMemo, useRef } from "react";
import { useHosts, useProjects, type ProjectRef } from "@getpaseo/plugin/client";
import { pruneRemovedHosts, putHostCache } from "../shared/cache";
import { projectId, resolveGroup, sortedGroups, type ProjectIdentity } from "../shared/identity";
import type { Group, HostIcon, Layout, Local } from "../shared/schema";
import type { ShelfStore } from "./store";

export interface ShelfProject extends ProjectIdentity {
  id: string;
  name: string;
  refs: readonly ProjectRef[];
  /** False for a row drawn from the cache because its host is not connected. */
  live: boolean;
}

export interface ShelfHost {
  id: string;
  label: string;
  status: "idle" | "connecting" | "online" | "offline" | "error";
  icon: HostIcon;
  alias: string | undefined;
  order: number;
}

const groupByIdentity = (project: { hostId: string; rootPath: string; displayName: string }) => ({
  key: projectId(project.hostId, project.rootPath),
  title: project.displayName,
});

/** A host nobody gave an icon shows a laptop when its name says so ("MacBook", "Laptop"), else a server. */
export function guessHostIcon(label: string): HostIcon {
  return /book|laptop/i.test(label) ? "laptop" : "generic";
}

export function hostName(host: ShelfHost): string {
  return host.alias ?? host.label;
}

export function useShelfHosts(layout: Layout): ShelfHost[] {
  const hosts = useHosts();
  return useMemo(
    () =>
      hosts
        .map((host) => {
          const pref = layout.hosts[host.serverId];
          return {
            id: host.serverId,
            label: host.label,
            status: host.status,
            icon: pref?.icon ?? guessHostIcon(host.label),
            alias: pref?.alias,
            order: pref?.order ?? 1_000_000,
          } satisfies ShelfHost;
        })
        .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label) || a.id.localeCompare(b.id)),
    [hosts, layout.hosts],
  );
}

/** Live projects from online hosts plus cached rows for hosts that dropped out. */
export function useShelfProjects(hosts: ShelfHost[], local: Local, names: Readonly<Record<string, string>> = {}): ShelfProject[] {
  const groups = useProjects({ groupBy: groupByIdentity });
  return useMemo(() => {
    const result: ShelfProject[] = [];
    const liveHosts = new Set<string>();
    for (const group of groups) {
      const first = group.items[0];
      if (!first) continue;
      const hostId = first.hostId;
      liveHosts.add(hostId);
      result.push({
        id: group.key,
        hostId,
        rootPath: group.key.slice(hostId.length + 1),
        displayName: group.title ?? group.key,
        name: names[group.key] ?? group.title ?? group.key,
        refs: group.items,
        live: true,
      });
    }
    for (const host of hosts) {
      if (host.status === "online" && liveHosts.has(host.id)) continue;
      if (host.status === "online") continue; // Online with no projects: nothing to show.
      for (const cached of local.cache[host.id]?.projects ?? []) {
        result.push({
          id: cached.id,
          hostId: host.id,
          rootPath: cached.rootPath,
          displayName: cached.displayName,
          name: names[cached.id] ?? cached.displayName,
          refs: [],
          live: false,
        });
      }
    }
    return result.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }, [groups, hosts, local.cache, names]);
}

export interface Section {
  key: string;
  group: Group | null;
  projects: ShelfProject[];
}

/** Split projects into the user's groups, in order, with Other last. Empty groups are kept so they can be dropped into. */
export function partitionByGroup(layout: Layout, projects: ShelfProject[], keepEmpty: boolean): Section[] {
  const buckets = new Map<string, ShelfProject[]>();
  for (const project of projects) {
    const id = resolveGroup(layout, project);
    const list = buckets.get(id);
    if (list) list.push(project);
    else buckets.set(id, [project]);
  }
  const sections: Section[] = [];
  for (const group of sortedGroups(layout.groups)) {
    const list = buckets.get(group.id) ?? [];
    if (list.length > 0 || keepEmpty) sections.push({ key: group.id, group, projects: list });
  }
  const other = buckets.get("") ?? [];
  if (other.length > 0 || sections.length === 0) sections.push({ key: "", group: null, projects: other });
  return sections;
}

/**
 * Keeps the device cache of each online host's projects fresh and prunes placements of projects the
 * daemon no longer has. Both wait for the host's list to hold still, so a half-synced list never
 * erases anything.
 */
export function useHostSync(store: ShelfStore, hosts: ShelfHost[], projects: ShelfProject[]): void {
  const storeRef = useRef(store);
  storeRef.current = store;
  const signature = useMemo(() => {
    const parts: string[] = [];
    for (const host of hosts) {
      if (host.status !== "online") continue;
      const ids = projects.filter((p) => p.hostId === host.id && p.live).map((p) => p.id);
      parts.push(`${host.id}=${ids.sort().join("|")}`);
    }
    return parts.join("\n");
  }, [hosts, projects]);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const hostsRef = useRef(hosts);
  hostsRef.current = hosts;

  useEffect(() => {
    if (!store.ready || !store.localReady) return;
    const timer = setTimeout(() => {
      const current = storeRef.current;
      for (const host of hostsRef.current) {
        if (host.status !== "online") continue;
        const live = projectsRef.current.filter((p) => p.hostId === host.id && p.live);
        if (live.length === 0) continue;
        const keep = live.map((p) => p.id);
        const placed = Object.keys(current.layout.placement).some(
          (id) => id.startsWith(`${host.id}:`) && !keep.includes(id),
        );
        if (placed) void current.dispatch({ type: "pruneProjects", hostId: host.id, keep });
        const cached = current.local.cache[host.id]?.projects.map((p) => p.id).sort().join("|");
        if (cached !== [...keep].sort().join("|")) {
          void current.updateLocal((value) => {
            const next = putHostCache(value, host.id, {
              at: new Date().toISOString(),
              projects: live.map((p) => ({ id: p.id, rootPath: p.rootPath, displayName: p.name, workspaces: [] })),
            });
            // A host the app no longer lists takes its cached rows with it.
            return { ...next, cache: pruneRemovedHosts(next.cache, hostsRef.current.map((item) => item.id)) };
          });
        }
      }
    }, 4000);
    return () => clearTimeout(timer);
  }, [signature, store.ready, store.localReady]);
}

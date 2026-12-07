import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getPaseoClient, useAgents, useHosts, useWorkspaces, usePaseo } from "@getpaseo/plugin/client";
import type { PaseoApi } from "@getpaseo/client";
import { countArchive, deriveHostArchive, mergeHostArchive, type ArchiveCounts, type ArchiveEntry, type HostArchive, type HostArchives } from "../shared/archive";
import { pruneRemovedHosts, putArchiveCache } from "../shared/cache";
import type { ShelfHost } from "./model";
import { useArchiveStore, type ShelfStore } from "./store";

const PAGE = 200;
const MAX_PAGES = 40;
const DEBOUNCE_MS = 1500;
const FRESH_MS = 30_000;
/** A cache read this recently is topped up from the newest pages only. */
const FULL_EVERY_MS = 10 * 60_000;
const INCREMENTAL_PAGES = 2;
/** How long an online host may show no workspace before it counts as having none. */
export const HOST_LOAD_GRACE_MS = 3000;

type Api = PaseoApi;

/**
 * The API of one connected host. getPaseoClient exists on newer apps only; without it the
 * installation's own API serves the installation host alone, never another host.
 */
export function useHostApis(): (hostId: string) => Api | null {
  const selected = usePaseo() as unknown as Api;
  const hosts = useHosts();
  const onlyHost = hosts.length === 1 ? hosts[0].serverId : null;
  return useCallback(
    (hostId: string) => {
      if (typeof getPaseoClient === "function") {
        try {
          return getPaseoClient(hostId);
        } catch {
          return null;
        }
      }
      return hostId === onlyHost ? selected : null;
    },
    [selected, onlyHost],
  );
}

async function listArchived(api: Api, maxPages: number): Promise<{ entries: ArchiveEntry[]; complete: boolean }> {
  const entries: ArchiveEntry[] = [];
  let cursor: string | undefined;
  let complete = false;
  for (let page = 0; page < maxPages; page += 1) {
    const result = (await api.agents.list({
      filter: { includeArchived: true },
      page: { limit: PAGE, cursor },
    } as never)) as unknown as {
      entries: ArchiveEntry[];
      pageInfo?: { hasMore?: boolean; nextCursor?: string | null };
    };
    for (const entry of result.entries) if (entry.agent.archivedAt) entries.push(entry);
    if (!result.pageInfo?.hasMore || !result.pageInfo.nextCursor) {
      complete = true;
      break;
    }
    cursor = result.pageInfo.nextCursor;
  }
  return { entries, complete };
}

export interface ArchiveState {
  counts: ArchiveCounts;
  byHost: HostArchives;
  /** ISO time of each host's last successful refresh, from the cache. */
  asOf: Record<string, string>;
  refreshing: boolean;
  error: string | null;
  refresh(): Promise<void>;
  restoreAgent(
    hostId: string,
    agentId: string,
  ): Promise<"restored" | "started-failed" | "still-archived" | "unknown">;
}

export function useArchive(store: ShelfStore, hosts: ShelfHost[], active: boolean): ArchiveState {
  const apiFor = useHostApis();
  const paseo = usePaseo();
  const paseoRef = useRef(paseo);
  paseoRef.current = paseo;
  const workspaces = useWorkspaces();
  const agents = useAgents();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const storeRef = useRef(store);
  storeRef.current = store;
  const archiveStore = useArchiveStore();
  const archiveStoreRef = useRef(archiveStore);
  archiveStoreRef.current = archiveStore;
  const hostsRef = useRef(hosts);
  hostsRef.current = hosts;
  const busy = useRef(false);
  const pending = useRef(false);
  const lastAt = useRef(0);

  const activeIds = useMemo(() => {
    const byHost = new Map<string, Set<string>>();
    for (const ref of workspaces) {
      const set = byHost.get(ref.hostId) ?? new Set<string>();
      set.add(ref.id);
      byHost.set(ref.hostId, set);
    }
    return byHost;
  }, [workspaces]);
  const activeIdsRef = useRef(activeIds);
  activeIdsRef.current = activeIds;
  // A host's workspace list has loaded once it holds a workspace, or once the host has been online
  // for a grace period: a host with no active workspace never holds one, and must still refresh.
  const onlineSince = useRef(new Map<string, number>());
  for (const host of hosts) {
    if (host.status !== "online") onlineSince.current.delete(host.id);
    else if (!onlineSince.current.has(host.id)) onlineSince.current.set(host.id, Date.now());
  }
  const loadedRef = useRef<(hostId: string) => boolean>(() => false);
  loadedRef.current = (hostId: string) =>
    activeIds.has(hostId) || Date.now() - (onlineSince.current.get(hostId) ?? Date.now()) >= HOST_LOAD_GRACE_MS;
  const refreshRef = useRef<() => Promise<void>>(async () => {});

  const refresh = useCallback(async () => {
    if (busy.current) {
      // A change arrived mid-read; read again once this pass ends.
      pending.current = true;
      return;
    }
    busy.current = true;
    setRefreshing(true);
    try {
      const results = new Map<string, HostArchive>();
      let failed = 0;
      const cache = archiveStoreRef.current.archive.hosts;
      for (const host of hostsRef.current) {
        if (host.status !== "online") continue;
        // Until the host's workspace list has loaded, every workspace would look archived.
        if (!loadedRef.current(host.id)) continue;
        const api = apiFor(host.id);
        if (!api) continue;
        try {
          const cached = cache[host.id];
          const age = cached ? Date.now() - Date.parse(cached.at) : Infinity;
          // A recent cache only needs the newest pages; an old or missing one is read in full.
          const incremental = cached !== undefined && age < FULL_EVERY_MS;
          const { entries, complete } = await listArchived(api, incremental ? INCREMENTAL_PAGES : MAX_PAGES);
          const active = activeIdsRef.current.get(host.id) ?? new Set<string>();
          const next = incremental ? mergeHostArchive(cached, entries, complete, active) : deriveHostArchive(entries, active);
          // Nothing changed and the cache is recent: skip the write of a document that can reach megabytes.
          const unchanged = incremental && JSON.stringify({ agents: cached.agents, workspaces: cached.workspaces }) === JSON.stringify(next);
          if (!unchanged) results.set(host.id, next);
        } catch {
          failed += 1;
        }
      }
      setError(failed > 0 ? `${failed} host${failed === 1 ? "" : "s"} could not be read.` : null);
      const configured = hostsRef.current.map((host) => host.id);
      const stale = Object.keys(cache).some((id) => !configured.includes(id));
      if (results.size > 0 || stale) {
        const at = new Date().toISOString();
        await archiveStoreRef.current.updateArchive((value) => {
          let next = value;
          for (const [hostId, archive] of results) next = putArchiveCache(next, hostId, { at, ...archive });
          return { ...next, hosts: pruneRemovedHosts(next.hosts, configured) };
        });
      }
      lastAt.current = Date.now();
    } finally {
      busy.current = false;
      setRefreshing(false);
      if (pending.current) {
        pending.current = false;
        void refreshRef.current();
      }
    }
  }, [apiFor]);
  refreshRef.current = refresh;

  // Refresh when the set of live workspaces or agents changes, after a pause so a burst counts once.
  const onlineKey = hosts.filter((host) => host.status === "online").map((host) => host.id).join(",");
  const signature = `${workspaces.length}:${agents.length}:${onlineKey}`;
  useEffect(() => {
    if (!store.localReady || onlineKey === "") return;
    const timer = setTimeout(() => void refresh(), lastAt.current === 0 ? 300 : DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [signature, store.localReady, refresh, onlineKey]);
  // A host with no active workspace has none to wait for: look again once its grace period ends.
  const waitingKey = hosts.filter((host) => host.status === "online" && !activeIds.has(host.id)).map((host) => host.id).join(",");
  useEffect(() => {
    if (!store.localReady || waitingKey === "") return;
    const timer = setTimeout(() => void refreshRef.current(), HOST_LOAD_GRACE_MS + 100);
    return () => clearTimeout(timer);
  }, [waitingKey, store.localReady]);
  // Opening the archive refreshes it unless it was read a moment ago.
  useEffect(() => {
    if (active && store.localReady && Date.now() - lastAt.current >= FRESH_MS) void refresh();
  }, [active, store.localReady, refresh]);

  const byHost = useMemo(() => {
    const result: HostArchives = {};
    for (const [hostId, entry] of Object.entries(archiveStore.archive.hosts)) {
      result[hostId] = { agents: entry.agents, workspaces: entry.workspaces };
    }
    return result;
  }, [archiveStore.archive.hosts]);
  const asOf = useMemo(() => {
    const result: Record<string, string> = {};
    for (const [hostId, entry] of Object.entries(archiveStore.archive.hosts)) result[hostId] = entry.at;
    return result;
  }, [archiveStore.archive.hosts]);
  const counts = useMemo(
    () => countArchive(Object.keys(store.layout.archivedProjects).length, byHost),
    [store.layout.archivedProjects, byHost],
  );
  // The list shows the total without reading the cache: keep the two counts in `local`.
  const kept = store.local.archiveCounts;
  useEffect(() => {
    if (!store.localReady || !archiveStore.ready) return;
    if (kept.workspaces === counts.workspaces && kept.agents === counts.agents) return;
    void storeRef.current.updateLocal((value) => ({ ...value, archiveCounts: { workspaces: counts.workspaces, agents: counts.agents } }));
  }, [store.localReady, archiveStore.ready, counts.workspaces, counts.agents, kept.workspaces, kept.agents]);

  const restoreAgent = useCallback(async (hostId: string, agentId: string) => {
    // Reference routing sends the call to the row's own host, not the selected one.
    const handle = paseoRef.current.agents.ref({ kind: "agent", hostId, id: agentId } as never);
    let startFailed = false;
    try {
      await handle.reload();
    } catch {
      // reload() clears the archive flag before the provider session starts, so a rejection is not final.
      startFailed = true;
    }
    let archivedAt: string | null;
    try {
      const result = await handle.refresh();
      if (!result) return "unknown" as const;
      archivedAt = result.agent.archivedAt ?? null;
    } catch {
      return "unknown" as const;
    }
    if (archivedAt) return "still-archived" as const;
    void archiveStoreRef.current.updateArchive((value) => {
      const entry = value.hosts[hostId];
      if (!entry) return value;
      return { ...value, hosts: { ...value.hosts, [hostId]: { ...entry, agents: entry.agents.filter((agent) => agent.id !== agentId) } } };
    });
    return startFailed ? ("started-failed" as const) : ("restored" as const);
  }, []);

  return { counts, byHost, asOf, refreshing, error, refresh, restoreAgent };
}

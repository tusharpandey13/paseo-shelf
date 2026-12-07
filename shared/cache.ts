import type { ArchiveCache, ArchiveCacheEntry, HostCache, Local } from "./schema";

export const CACHE_LIMIT_BYTES = 2 * 1024 * 1024;

export function isStale(at: string, now: number, maxAgeMs: number): boolean {
  const time = Date.parse(at);
  return Number.isNaN(time) || now - time > maxAgeMs;
}

/** Drop hosts no longer in the app's host list. */
export function pruneRemovedHosts<T>(cache: Record<string, T>, configuredHostIds: readonly string[]): Record<string, T> {
  const keep = new Set(configuredHostIds);
  return Object.fromEntries(Object.entries(cache).filter(([id]) => keep.has(id)));
}

function size(cache: object): number {
  return new TextEncoder().encode(JSON.stringify(cache)).length;
}

/**
 * Evict the oldest host's entry until the cache fits the cap. The entry named by `keep` (the one
 * just written) is never evicted: when it alone is over the cap, `trim` shortens it instead.
 */
export function capCache<T extends { at: string }>(
  cache: Record<string, T>,
  limit: number = CACHE_LIMIT_BYTES,
  keep?: { id: string; trim(entry: T): T },
): Record<string, T> {
  const next = { ...cache };
  while (Object.keys(next).length > 0 && size(next) > limit) {
    const evictable = Object.entries(next)
      .filter(([id]) => id !== keep?.id)
      .sort((a, b) => (Date.parse(a[1].at) || 0) - (Date.parse(b[1].at) || 0));
    if (evictable.length > 0) {
      delete next[evictable[0][0]];
    } else if (keep && next[keep.id]) {
      const trimmed = keep.trim(next[keep.id]);
      if (size(trimmed) >= size(next[keep.id])) break;
      next[keep.id] = trimmed;
    } else break;
  }
  return next;
}

const half = <T,>(list: readonly T[]): T[] => list.slice(0, Math.floor(list.length / 2));

export function putHostCache(local: Local, hostId: string, entry: HostCache): Local {
  const trim = (value: HostCache): HostCache => ({ ...value, projects: half(value.projects) });
  return { ...local, cache: capCache({ ...local.cache, [hostId]: entry }, CACHE_LIMIT_BYTES, { id: hostId, trim }) };
}

/** Newest archived items stay when one host alone is over the cap (lists arrive newest first). */
export function putArchiveCache(doc: ArchiveCache, hostId: string, entry: ArchiveCacheEntry): ArchiveCache {
  const trim = (value: ArchiveCacheEntry): ArchiveCacheEntry => ({
    ...value,
    agents: half(value.agents),
    workspaces: half(value.workspaces),
  });
  return { ...doc, hosts: capCache({ ...doc.hosts, [hostId]: entry }, CACHE_LIMIT_BYTES, { id: hostId, trim }) };
}

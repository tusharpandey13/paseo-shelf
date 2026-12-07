import type { ArchivedAgent, ArchivedWorkspace } from "./schema";

/** The slice of an `agents.list` entry that derivation needs. */
export interface ArchiveEntry {
  agent: {
    id: string;
    title?: string | null;
    provider?: string;
    archivedAt?: string | null;
    workspaceId?: string | null;
  };
  project?: {
    projectName?: string;
    workspaceName?: string;
    checkout?: { currentBranch?: string | null } | null;
  } | null;
}

export interface HostArchive {
  agents: ArchivedAgent[];
  workspaces: ArchivedWorkspace[];
}

function newer(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/**
 * Archived agents are the entries with `archivedAt`. Archived workspaces are the workspace ids those
 * agents point at which the host no longer lists as active, the same rule the app uses. A workspace
 * archived with no agents is invisible to both.
 */
export function deriveHostArchive(
  entries: readonly ArchiveEntry[],
  activeWorkspaceIds: ReadonlySet<string>,
): HostArchive {
  const agents: ArchivedAgent[] = [];
  const workspaces = new Map<string, ArchivedWorkspace>();
  const seen = new Set<string>();
  for (const entry of entries) {
    const archivedAt = entry.agent.archivedAt;
    if (!archivedAt || seen.has(entry.agent.id)) continue;
    seen.add(entry.agent.id);
    const workspaceId = entry.agent.workspaceId ?? null;
    agents.push({
      id: entry.agent.id,
      title: entry.agent.title ?? null,
      provider: entry.agent.provider ?? "",
      archivedAt,
      workspaceId,
      projectName: entry.project?.projectName ?? "",
    });
    if (!workspaceId || activeWorkspaceIds.has(workspaceId)) continue;
    const existing = workspaces.get(workspaceId);
    if (existing) {
      existing.agentCount += 1;
      existing.archivedAt = newer(existing.archivedAt, archivedAt);
    } else {
      workspaces.set(workspaceId, {
        id: workspaceId,
        name: entry.project?.workspaceName ?? "",
        projectName: entry.project?.projectName ?? "",
        branch: entry.project?.checkout?.currentBranch ?? null,
        archivedAt,
        agentCount: 1,
      });
    }
  }
  const byDate = <T extends { archivedAt: string }>(a: T, b: T) =>
    Date.parse(b.archivedAt) - Date.parse(a.archivedAt);
  return { agents: agents.sort(byDate), workspaces: [...workspaces.values()].sort(byDate) };
}

/**
 * Merge a read of only the newest pages into the cached archive. `complete` says the read reached
 * the end of the list, so it replaces the cache. Otherwise the cache keeps what is older than the
 * oldest archived entry the read saw, and what is newer comes from the read alone (so an agent
 * unarchived meanwhile drops out). Archived workspaces are rebuilt from the merged agents.
 */
export function mergeHostArchive(
  cached: HostArchive,
  entries: readonly ArchiveEntry[],
  complete: boolean,
  activeWorkspaceIds: ReadonlySet<string>,
): HostArchive {
  const fresh = deriveHostArchive(entries, activeWorkspaceIds);
  if (complete) return fresh;
  const times = fresh.agents.map((agent) => Date.parse(agent.archivedAt)).filter((time) => !Number.isNaN(time));
  const cutoff = times.length > 0 ? Math.min(...times) : Infinity;
  const freshIds = new Set(fresh.agents.map((agent) => agent.id));
  const byDate = <T extends { archivedAt: string }>(a: T, b: T) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt);
  const agents = [
    ...fresh.agents,
    ...cached.agents.filter((agent) => !freshIds.has(agent.id) && Date.parse(agent.archivedAt) < cutoff),
  ].sort(byDate);
  const names = new Map([...cached.workspaces, ...fresh.workspaces].map((workspace) => [workspace.id, workspace] as const));
  const merged = new Map<string, ArchivedWorkspace>();
  for (const agent of agents) {
    const id = agent.workspaceId;
    if (!id || activeWorkspaceIds.has(id)) continue;
    const known = names.get(id);
    const existing = merged.get(id);
    if (existing) {
      existing.agentCount += 1;
      existing.archivedAt = newer(existing.archivedAt, agent.archivedAt);
    } else {
      merged.set(id, {
        id,
        name: known?.name ?? "",
        projectName: known?.projectName ?? agent.projectName,
        branch: known?.branch ?? null,
        archivedAt: agent.archivedAt,
        agentCount: 1,
      });
    }
  }
  return { agents, workspaces: [...merged.values()].sort(byDate) };
}

export interface HostArchives {
  [hostId: string]: HostArchive;
}

export interface ArchiveCounts {
  projects: number;
  workspaces: number;
  agents: number;
}

export function countArchive(projects: number, hosts: HostArchives): ArchiveCounts {
  let workspaces = 0;
  let agents = 0;
  for (const archive of Object.values(hosts)) {
    workspaces += archive.workspaces.length;
    agents += archive.agents.length;
  }
  return { projects, workspaces, agents };
}

/** Keys stay unique when two hosts hold the same entity id. */
export function archiveKey(hostId: string, id: string): string {
  return `${hostId}\u0000${id}`;
}

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useSettings } from "@getpaseo/plugin/client";
import { archiveCache as archiveDoc, layoutDevice, layoutHost, local as localDoc } from "../shared/docs";
import type { Op } from "../shared/ops";
import { commit, commitWith, createQueue, type Backend } from "../shared/replay";
import { DEFAULT_TEXT_SIZE, displayTextSize, emptyArchiveCache, emptyLayout, emptyLocal, type ArchiveCache, type Layout, type Local } from "../shared/schema";

/** The slice of a settings state that the store reads and writes. */
interface DocState<T> {
  status: "loading" | "error" | "invalid" | "ready";
  revision?: string;
  values?: T;
  error?: string;
  save(values: T, revision: string): Promise<boolean>;
  reload(): Promise<void>;
  reset(): Promise<boolean>;
}

const MAX_FALLBACK_OPS = 500;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A revision-checked view of one settings document that always reads the freshest render. */
function backendFor<T>(ref: { current: DocState<T> }): Backend<T> {
  let lastWritten: string | null = null;
  return {
    async read() {
      let state = ref.current;
      if (lastWritten !== null && state.status === "ready" && state.revision === lastWritten) {
        // A conflict means someone else saved. Ask for the new document and wait for it to arrive.
        await state.reload();
        for (let i = 0; i < 40 && ref.current.revision === lastWritten; i += 1) await sleep(50);
        state = ref.current;
      }
      if (state.status !== "ready" || state.values === undefined || state.revision === undefined) {
        throw new Error("Settings are not ready");
      }
      return { layout: state.values, revision: state.revision };
    },
    async write(next, revision) {
      lastWritten = revision;
      const saved = await ref.current.save(next, revision);
      // The saved document reaches the next render a moment later. Wait for it, so the next
      // operation in a row starts from the document this one produced, not the one before.
      if (saved) for (let i = 0; i < 100 && ref.current.revision === revision; i += 1) await sleep(20);
      return saved;
    },
  };
}

export type Banner =
  | null
  | { kind: "fallback"; text: string }
  | { kind: "invalid"; text: string; resettable: boolean }
  | { kind: "merge"; text: string };

export interface ShelfStore {
  ready: boolean;
  layout: Layout;
  local: Local;
  localReady: boolean;
  /** Where the layout actually lives right now. */
  storage: "host" | "device";
  banner: Banner;
  /** True while a save is in flight. */
  saving: boolean;
  dispatch(op: Op): Promise<boolean>;
  updateLocal(change: (local: Local) => Local): Promise<boolean>;
  setStorage(storage: "host" | "device"): Promise<boolean>;
  /** Replace an unreadable stored layout with defaults. The unreadable text cannot be read back, so it stays untouched until the user agrees. */
  resetLayout(): Promise<boolean>;
  /** The home host is readable again: copy the edits made on this device meanwhile over the shared layout. */
  mergeDeviceEdits(): Promise<boolean>;
  /** The home host is readable again: keep the shared layout and forget the device edits. */
  keepSharedLayout(): Promise<boolean>;
}

/**
 * A settings state hands out a freshly parsed `values` object on every render. Keep the first
 * object seen for each revision, so memo keys and effects see a value change only when the
 * document did.
 */
function useStableValues<T>(state: DocState<T>): T | undefined {
  const kept = useRef<{ key: string; values: T | undefined }>({ key: "", values: undefined });
  const key = `${state.status}:${state.revision ?? ""}`;
  if (kept.current.key !== key) kept.current = { key, values: state.values };
  return kept.current.values;
}

const isEmptyLayout = (layout: Layout) =>
  layout.groups.length === 0 && Object.keys(layout.placement).length === 0 && Object.keys(layout.archivedProjects).length === 0;

/** The text-size setting alone, for the skin that wraps the whole view; reads the device document only. */
export function useTextSize(): number {
  const local = useSettings(localDoc) as unknown as DocState<Local>;
  const parsed = displayTextSize.safeParse((local.values as { display?: { textSize?: unknown } } | undefined)?.display?.textSize);
  return parsed.success ? parsed.data : DEFAULT_TEXT_SIZE;
}

export function useShelfStore(): ShelfStore {
  const host = useSettings(layoutHost) as unknown as DocState<Layout>;
  const device = useSettings(layoutDevice) as unknown as DocState<Layout>;
  const local = useSettings(localDoc) as unknown as DocState<Local>;
  const hostRef = useRef(host);
  const deviceRef = useRef(device);
  const localRef = useRef(local);
  hostRef.current = host;
  deviceRef.current = device;
  localRef.current = local;
  const queue = useMemo(() => createQueue(), []);

  const hostValues = useStableValues(host);
  const deviceValues = useStableValues(device);
  const localValues0 = useStableValues(local);

  const wantsHost = (local.status === "ready" ? localValues0?.storage : "host") !== "device";
  const hostUsable = host.status === "ready";
  const hostPending = host.status === "loading";
  const useHost = wantsHost && hostUsable;
  const active = useHost ? host : device;
  const activeRef = useHost ? hostRef : deviceRef;
  // Read when a queued task runs, not when it was queued, so a host that recovers (or drops)
  // between the tap and the write gets the right target.
  const route = useRef({ useHost, wantsHost });
  route.current = { useHost, wantsHost };

  const dispatch = useCallback(
    (op: Op) =>
      queue(async () => {
        const { useHost: toHost, wantsHost: wanted } = route.current;
        try {
          const result = await commit(backendFor<Layout>(toHost ? hostRef : deviceRef), op);
          if (result.ok && wanted && !toHost) {
            // The edit went to the device copy because the home host could not take it. Keep the
            // operation, so recovery replays it onto the host instead of replacing the shared layout.
            await commitWith(backendFor<Local>(localRef), (value) => ({
              ...value,
              fallbackEdits: true,
              fallbackOps: [...value.fallbackOps, op as Local["fallbackOps"][number]].slice(-MAX_FALLBACK_OPS),
            }));
          }
          return result.ok;
        } catch {
          return false;
        }
      }),
    [queue],
  );

  const updateLocal = useCallback(
    (change: (value: Local) => Local) =>
      queue(async () => {
        try {
          return (await commitWith(backendFor<Local>(localRef), change)).ok;
        } catch {
          return false;
        }
      }),
    [queue],
  );

  const setStorage = useCallback(
    (storage: "host" | "device") =>
      queue(async () => {
        try {
          const from = route.current.useHost ? hostRef : deviceRef;
          const to = storage === "host" ? hostRef : deviceRef;
          // Take the layout along unless the destination already holds one of its own.
          if (from !== to && from.current.status === "ready" && to.current.status === "ready") {
            const current = from.current.values;
            if (current && to.current.values && isEmptyLayout(to.current.values) && !isEmptyLayout(current)) {
              await commitWith(backendFor<Layout>(to), () => structuredClone(current));
            }
          }
          return (await commitWith(backendFor<Local>(localRef), (value) => ({ ...value, storage }))).ok;
        } catch {
          return false;
        }
      }),
    [queue],
  );

  const resetLayout = useCallback(async () => {
    const state = wantsHost && hostRef.current.status === "invalid" ? hostRef.current : activeRef.current;
    return state.status === "invalid" ? state.reset() : false;
  }, [activeRef, wantsHost]);

  const clearEdits = (value: Local): Local => ({ ...value, fallbackEdits: false, fallbackOps: [] });
  const mergeDeviceEdits = useCallback(
    () =>
      queue(async () => {
        try {
          if (hostRef.current.status === "ready") {
            // Replay each edit onto the shared layout. An edit that no longer applies (its group
            // is gone) is skipped; a failed save stops the merge and keeps the edits for a retry.
            for (const op of localRef.current.values?.fallbackOps ?? []) {
              const result = await commit(backendFor<Layout>(hostRef), op as unknown as Op);
              if (!result.ok && !("rejected" in result && result.rejected)) return false;
            }
          }
          return (await commitWith(backendFor<Local>(localRef), clearEdits)).ok;
        } catch {
          return false;
        }
      }),
    [queue],
  );
  const keepSharedLayout = useCallback(() => updateLocal(clearEdits), [updateLocal]);

  // Mirror the shared layout into the device copy on every successful host read, so an outage
  // shows the last shared layout instead of an empty one.
  const mirrorKey = useHost ? `${host.revision}` : null;
  const pendingEdits = local.status === "ready" && Boolean(localValues0?.fallbackEdits);
  useEffect(() => {
    if (mirrorKey === null || pendingEdits || host.status !== "ready" || !hostValues) return;
    const same = JSON.stringify(deviceRef.current.values ?? null) === JSON.stringify(hostValues);
    if (same || deviceRef.current.status === "loading") return;
    void queue(async () => {
      try {
        await commitWith(backendFor<Layout>(deviceRef), () => structuredClone(hostValues));
      } catch {
        // The copy is a convenience: the next host read tries again.
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mirrorKey, pendingEdits]);

  const localValues = local.status === "ready" && localValues0 ? localValues0 : emptyLocalStable;

  // Without a readable host document the device copy takes over, and the user is told why.
  let banner: Banner = null;
  if (wantsHost && host.status === "error") {
    banner = {
      kind: "fallback",
      text: "The home host cannot store the shared layout, so Shelf is using this device only.",
    };
  } else if (wantsHost && host.status === "invalid") {
    banner = {
      kind: "invalid",
      text: "The shared layout could not be read. Its data is untouched. Shelf is using this device's layout until you reset it.",
      resettable: true,
    };
  } else if (active.status === "invalid") {
    banner = {
      kind: "invalid",
      text: "The stored layout could not be read. Its data is untouched. Shelf is showing defaults until you reset it.",
      resettable: true,
    };
  } else if (useHost && local.status === "ready" && localValues.fallbackEdits) {
    banner = {
      kind: "merge",
      text: "The home host is back. You changed the layout on this device while it was away.",
    };
  }

  const activeValues = useHost ? hostValues : deviceValues;
  const layout = useMemo(
    () => (active.status === "ready" && activeValues ? activeValues : emptyLayout()),
    [active.status, activeValues],
  );
  const loading = local.status === "loading" || (wantsHost && hostPending) || active.status === "loading";

  return {
    ready: !loading,
    layout,
    local: localValues,
    localReady: local.status === "ready",
    storage: useHost ? "host" : "device",
    banner,
    saving: active.status !== "loading" && "saving" in active ? Boolean((active as { saving?: boolean }).saving) : false,
    dispatch,
    updateLocal,
    setStorage,
    resetLayout,
    mergeDeviceEdits,
    keepSharedLayout,
  };
}

// Stable empties, so a loading document does not look like a new value on every render.
const emptyLocalStable = emptyLocal();


export interface ArchiveStore {
  ready: boolean;
  archive: ArchiveCache;
  updateArchive(change: (archive: ArchiveCache) => ArchiveCache): Promise<boolean>;
}

const emptyArchiveStable = emptyArchiveCache();

/**
 * The archive cache document, read only by the components that show or refresh the archive. The
 * real settings hook parses its document on every render, and this one can reach megabytes, so the
 * list's own render path never subscribes to it.
 */
export function useArchiveStore(): ArchiveStore {
  const archive = useSettings(archiveDoc) as unknown as DocState<ArchiveCache>;
  const archiveRef = useRef(archive);
  archiveRef.current = archive;
  const values = useStableValues(archive);
  const queue = useMemo(() => createQueue(), []);
  const updateArchive = useCallback(
    (change: (value: ArchiveCache) => ArchiveCache) =>
      queue(async () => {
        try {
          return (await commitWith(backendFor<ArchiveCache>(archiveRef), change)).ok;
        } catch {
          return false;
        }
      }),
    [queue],
  );
  return {
    ready: archive.status !== "loading",
    archive: archive.status === "ready" && values ? values : emptyArchiveStable,
    updateArchive,
  };
}

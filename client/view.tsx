import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Pressable, Text, View } from "react-native";
import { usePaseo, useWorkspaces, type PluginSidebarViewProps, type WorkspaceRef } from "@getpaseo/plugin/client";
import { FlatList, Icon, useToast } from "@getpaseo/plugin/client/ui";
import type { Op } from "../shared/ops";
import { GROUP_COLORS, type Group, type GroupColor } from "../shared/schema";
import { useArchive } from "./archive";
import { ArchiveView } from "./archive-view";
import { Dialogs } from "./dialogs";
import { Banner, HOST_ICON_NAME, IconBtn, PillButton, PressRow, SectionHeader, SkinProvider, useHovered, useSkin, tint } from "./kit";
import { Menus, type DialogState, type MenuContext, type MenuState } from "./menus";
import { RootContext } from "./menu";
import {
  partitionByGroup,
  useHostSync,
  useShelfHosts,
  useShelfProjects,
  type ShelfHost,
  type ShelfProject,
} from "./model";
import { GroupRow, NewGroupRow, ProjectRow, STATUS_ORDER, WorkspaceRow, statusColor, type ProjectTree, type RowCtx, type Status } from "./rows";
import { NO_SELECTION, enter, press, readModifiers, reconcile, toggle, type Selection } from "./selection";
import { useShelfStore, useTextSize, type ShelfStore } from "./store";
import { projectId } from "../shared/identity";

const STATUS_LABEL: Record<Status, string> = { needs_input: "Needs input", failed: "Failed", running: "Running", attention: "Needs attention" };
const STATUS_ICON: Record<Status, string> = { needs_input: "CircleAlert", failed: "CircleX", running: "CircleDot", attention: "CircleCheck" };

type Item =
  | { t: "section"; key: string; title: string; icon?: string; collapsed?: boolean; onPress?: () => void; display?: boolean; host?: ShelfHost; dim?: boolean }
  | { t: "pinned"; key: string; reference: WorkspaceRef }
  | { t: "group"; key: string; group: Group | null; collapsed: boolean; count: number; space: boolean }
  | { t: "newgroup"; key: string; color: GroupColor; space: boolean }
  | { t: "project"; key: string; project: ShelfProject }
  | { t: "status"; key: string; status: Status; count: number; collapsed: boolean; space: boolean }
  | { t: "workspace"; key: string; reference: WorkspaceRef }
  | { t: "note"; key: string; text: string }
  | { t: "archived"; key: string; total: number };

const statusKeyOf = (workspace: { project: { key: string }; indicator: string }) => `${workspace.project.key}\u0000${workspace.indicator}`;
const parentKeyOf = (workspace: { project: { key: string }; pinnedAt: string | null }) =>
  (workspace as { parentWorkspace?: { key: string } | null }).parentWorkspace?.key ?? "";

export function newGroupId(): string {
  return `g_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** The next palette color no group uses yet, then around again. */
export function nextGroupColor(groups: readonly Group[]): GroupColor {
  const used = new Set(groups.map((group) => group.color));
  return GROUP_COLORS.find((color) => !used.has(color)) ?? GROUP_COLORS[groups.length % GROUP_COLORS.length];
}

export function ShelfView(view: PluginSidebarViewProps) {
  const textSize = useTextSize();
  return (
    <SkinProvider theme={view.theme} compact={view.layout.compact} native={view.layout.platform !== "web"} textSize={textSize}>
      <ShelfBody view={view} />
    </SkinProvider>
  );
}

function StatusGroupRow({ item, onToggle }: { item: Extract<Item, { t: "status" }>; onToggle: () => void }) {
  const skin = useSkin();
  return (
    <View style={{ marginTop: item.space ? 16 : 0 }}>
      <PressRow
        label={`${STATUS_LABEL[item.status]} group`}
        onPress={onToggle}
        style={{ minHeight: skin.rowHeight, paddingVertical: skin.rowPad, paddingHorizontal: 8, marginBottom: 8, gap: 8 }}
      >
        <StatusGroupLead status={item.status} collapsed={item.collapsed} />
        <Text style={[skin.muted, { flexShrink: 1 }]} numberOfLines={1}>
          {STATUS_LABEL[item.status]}
        </Text>
        {item.collapsed ? <Text style={[skin.small, { opacity: 0.75 }]}>{item.count}</Text> : null}
      </PressRow>
    </View>
  );
}

function StatusGroupLead({ status, collapsed }: { status: Status; collapsed: boolean }) {
  const { theme } = useSkin();
  const hovered = useHovered();
  return (
    <View style={{ width: 16, height: 20, alignItems: "center", justifyContent: "center" }}>
      {hovered ? (
        <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={14} color={theme.colors.foregroundMuted} />
      ) : (
        <Icon name={STATUS_ICON[status]} size={14} color={statusColor(status, theme) ?? theme.colors.foregroundMuted} />
      )}
    </View>
  );
}

/** The sidebar's selection toast: how many, Group, an icon-only Archive, and a way out. */
function SelectionToast({ count, onGroup, onArchive, onExit }: { count: number; onGroup(anchor: RefObject<unknown>): void; onArchive(): void; onExit(): void }) {
  const skin = useSkin();
  const { colors } = skin.theme;
  const groupRef = useRef<unknown>(null);
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 8, right: 8, bottom: 8, alignItems: "center" }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 12,
          paddingVertical: 6,
          paddingLeft: 14,
          paddingRight: 6,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface0,
          shadowColor: colors.foreground,
          shadowOpacity: 0.06,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 4 },
          elevation: 4,
          maxWidth: "100%",
        }}
      >
        <Text style={skin.text}>{`${count} selected`}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <PillButton label="Group" icon="Folder" anchorRef={groupRef} onPress={() => onGroup(groupRef)} />
          <PillButton label="Archive" icon="Archive" iconOnly onPress={onArchive} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Exit selection"
            onPress={onExit}
            style={{ width: skin.compact ? 36 : 28, height: skin.compact ? 36 : 28, borderRadius: 18, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="X" size={14} color={colors.foregroundMuted} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** Keeps the archive cache fresh while the list shows. It renders nothing, so the cache never reaches the list's render path. */
function ArchiveSync({ store, hosts }: { store: ShelfStore; hosts: ShelfHost[] }) {
  useArchive(store, hosts, false);
  return null;
}

function ArchivePage({ store, hosts, onBack, openWorkspace }: { store: ShelfStore; hosts: ShelfHost[]; onBack: () => void; openWorkspace: (hostId: string, workspaceId: string) => void }) {
  const archive = useArchive(store, hosts, true);
  return <ArchiveView store={store} hosts={hosts} archive={archive} onBack={onBack} openWorkspace={openWorkspace} />;
}

function ShelfBody({ view }: { view: PluginSidebarViewProps }) {
  const skin = useSkin();
  const toast = useToast();
  const store = useShelfStore();
  const hosts = useShelfHosts(store.layout);
  const allProjects = useShelfProjects(hosts, store.local, store.layout.projectNames);
  useHostSync(store, hosts, allProjects);
  const [page, setPage] = useState<"list" | "archive">("list");
  const [menu, setMenu] = useState<MenuState>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  /** A group being named in the list: a new one (no id), or an existing one being renamed. */
  const [naming, setNaming] = useState<{ groupId: string | null; projectIds: string[] } | null>(null);
  const rootRef = useRef<unknown>(null);
  const { display } = store.local;
  const mode = store.layout.mode;

  const run = useCallback(
    async (op: Op) => {
      const ok = await store.dispatch(op);
      if (!ok) toast.error("Could not save the change. Try again.");
      return ok;
    },
    [store, toast],
  );

  // One query for every project's workspaces, split by parent: no per-row queries.
  const forest = useWorkspaces({
    orderBy: (a, b) => (b.lastPromptAt ?? b.createdAt ?? "").localeCompare(a.lastPromptAt ?? a.createdAt ?? ""),
    groupBy: (workspace) => (workspace.pinnedAt ? [] : `${workspace.project.key}\u0000${parentKeyOf(workspace)}`),
  });
  const tree = useMemo(() => {
    const present = new Set<string>();
    for (const group of forest) for (const item of group.items) present.add(item.key);
    const result = new Map<string, ProjectTree>();
    const of = (projectKey: string) => {
      let entry = result.get(projectKey);
      if (!entry) result.set(projectKey, (entry = { roots: [], children: new Map() }));
      return entry;
    };
    for (const group of forest) {
      const [projectKey, parentKey] = group.key.split("\u0000");
      const entry = of(projectKey);
      if (parentKey === "" || !present.has(parentKey)) entry.roots.push(...group.items);
      else entry.children.set(parentKey, [...(entry.children.get(parentKey) ?? []), ...group.items]);
    }
    return result;
  }, [forest]);

  const statusGroups = useWorkspaces({ groupBy: statusKeyOf });
  const statuses = useMemo(() => {
    const rank = new Map<string, number>();
    const result = new Map<string, Status>();
    for (const group of statusGroups) {
      const [projectKey, indicator] = group.key.split("\u0000");
      const order = STATUS_ORDER.indexOf(indicator as Status);
      if (order < 0) continue;
      if (!rank.has(projectKey) || order < (rank.get(projectKey) ?? 99)) {
        rank.set(projectKey, order);
        result.set(projectKey, indicator as Status);
      }
    }
    return result;
  }, [statusGroups]);

  // A workspace of a project that Shelf archived stays out of every list, as the project does.
  const shelved = (workspace: { hostId: string; projectRootPath: string }) =>
    Boolean(store.layout.archivedProjects[projectId(workspace.hostId, workspace.projectRootPath)]);
  const pinned = useWorkspaces({ where: (workspace) => Boolean(workspace.pinnedAt) && !shelved(workspace), orderBy: ["pinnedAt", "desc"] });
  const byStatus = useWorkspaces({
    where: (workspace) =>
      mode === "status" && !workspace.pinnedAt && !shelved(workspace) && (display.hostFilter === null || workspace.hostId === display.hostFilter),
    orderBy: (a, b) => (b.lastPromptAt ?? b.createdAt ?? "").localeCompare(a.lastPromptAt ?? a.createdAt ?? ""),
    groupBy: (workspace) => workspace.indicator,
  });
  // Projects ordered by their newest workspace, for Sort: Created and Last prompt.
  const recency = useWorkspaces({
    where: () => display.sort !== "manual",
    orderBy: [display.sort === "created" ? "createdAt" : "lastPromptAt", "desc"],
    groupBy: (workspace) => workspace.project.key,
  });

  const hostById = useMemo(() => new Map(hosts.map((host) => [host.id, host])), [hosts]);
  const badge = useCallback(
    // Host grouping names the host in its section header, so rows under one carry no badge. Pinned rows sit
    // above every host section, so they keep theirs, as in Paseo.
    (hostId: string, pinned = false) =>
      (mode !== "host" || pinned) && hosts.length > 1 && hostId !== display.localHostId ? hostById.get(hostId) ?? null : null,
    [mode, hosts.length, display.localHostId, hostById],
  );
  const expanded = useMemo(() => new Set(store.local.expandedProjects), [store.local.expandedProjects]);
  const collapsedHosts = useMemo(() => new Set(store.local.collapsedHosts), [store.local.collapsedHosts]);
  const collapsedSections = useMemo(() => new Set(store.local.collapsedSections), [store.local.collapsedSections]);

  const visible = useMemo(() => {
    const order = new Map(recency.map((group, index) => [group.key, index] as const));
    const rank = (project: ShelfProject) => Math.min(...project.refs.map((ref) => order.get(ref.key) ?? Infinity), Infinity);
    return allProjects
      .filter((project) => !store.layout.archivedProjects[project.id] && (display.hostFilter === null || project.hostId === display.hostFilter))
      .sort((a, b) => (display.sort === "manual" ? 0 : rank(a) - rank(b) || 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }, [allProjects, store.layout.archivedProjects, display.hostFilter, display.sort, recency]);

  const toggleIn = useCallback(
    (field: "expandedProjects" | "collapsedHosts" | "collapsedSections", id: string) =>
      void store.updateLocal((value) => {
        const list = value[field];
        return { ...value, [field]: list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id] };
      }),
    [store],
  );

  const items = useMemo(() => {
    const result: Item[] = [];
    const space = () => {
      const last = result[result.length - 1];
      return last !== undefined && (last.t === "group" || last.t === "project" || last.t === "newgroup" || last.t === "note" || last.t === "workspace");
    };
    const pinnedOpen = !collapsedSections.has("pinned");
    if (pinned.length > 0) {
      result.push({ t: "section", key: "s:pinned", title: "Pinned", collapsed: !pinnedOpen, onPress: () => toggleIn("collapsedSections", "pinned") });
      if (pinnedOpen) for (const reference of pinned) result.push({ t: "pinned", key: `pin:${reference.key}`, reference });
    }
    if (mode !== "host") result.push({ t: "section", key: "s:workspaces", title: "Workspaces", display: true });
    if (mode === "project") {
      for (const project of visible) result.push({ t: "project", key: `p:${project.id}`, project });
    } else if (mode === "groups") {
      const sections = partitionByGroup(store.layout, visible, true);
      const hasGroups = store.layout.groups.length > 0 || naming?.groupId === null;
      for (const section of sections) {
        if (section.group === null && !hasGroups) {
          for (const project of section.projects) result.push({ t: "project", key: `p:${project.id}`, project });
          continue;
        }
        if (section.group === null && naming?.groupId === null) {
          result.push({ t: "newgroup", key: "g:new", color: nextGroupColor(store.layout.groups), space: space() });
        }
        const collapsed = section.group ? section.group.collapsed : collapsedSections.has("other");
        result.push({ t: "group", key: `g:${section.key}`, group: section.group, collapsed, count: section.projects.length, space: space() });
        if (collapsed) continue;
        for (const project of section.projects) result.push({ t: "project", key: `p:${project.id}`, project });
        if (section.projects.length === 0) result.push({ t: "note", key: `e:${section.key}`, text: "No projects. Use a project's menu to move one here." });
      }
    } else if (mode === "host") {
      let first = true;
      for (const host of hosts) {
        if (display.hostFilter !== null && host.id !== display.hostFilter) continue;
        const own = visible.filter((project) => project.hostId === host.id);
        const collapsed = collapsedHosts.has(host.id);
        result.push({ t: "section", key: `h:${host.id}`, title: host.alias ?? host.label, icon: HOST_ICON_NAME[host.icon] === "Laptop" ? "Laptop" : "Server", collapsed, onPress: () => toggleIn("collapsedHosts", host.id), display: first, host, dim: host.status !== "online" });
        first = false;
        if (collapsed) continue;
        if (own.length === 0 && host.status !== "online") {
          result.push({ t: "note", key: `e:${host.id}`, text: `${host.status === "connecting" ? "Connecting" : "Disconnected"}. Nothing cached yet.` });
          continue;
        }
        for (const project of own) result.push({ t: "project", key: `p:${project.id}`, project });
      }
      if (first) result.push({ t: "section", key: "s:workspaces", title: "Workspaces", display: true });
    } else {
      let any = false;
      for (const status of STATUS_ORDER) {
        const group = byStatus.find((entry) => entry.key === status);
        if (!group || group.items.length === 0) continue;
        any = true;
        const collapsed = collapsedSections.has(`status:${status}`);
        result.push({ t: "status", key: `st:${status}`, status, count: group.items.length, collapsed, space: space() });
        if (!collapsed) for (const reference of group.items) result.push({ t: "workspace", key: `sw:${reference.key}`, reference });
      }
      if (!any) result.push({ t: "note", key: "e:none", text: "No workspaces need attention." });
    }
    if ((mode === "project" || mode === "groups") && !result.some((item) => item.t === "project")) {
      result.push({ t: "note", key: "e:none", text: "No projects yet." });
    }
    const kept = store.local.archiveCounts;
    result.push({ t: "archived", key: "archived", total: Object.keys(store.layout.archivedProjects).length + kept.workspaces + kept.agents });
    return result;
  }, [mode, visible, hosts, pinned, byStatus, store.layout, naming, collapsedHosts, collapsedSections, display.hostFilter, store.local.archiveCounts, toggleIn]);

  // The order projects are listed in, for Shift-click ranges, and the projects Escape and removal reconcile against.
  const projectOrder = useMemo(() => items.flatMap((item) => (item.t === "project" ? [item.project.id] : [])), [items]);
  const projectById = useMemo(() => new Map(allProjects.map((project) => [project.id, project])), [allProjects]);
  useEffect(() => {
    setSelection((current) => reconcile(current, new Set(projectOrder)));
  }, [projectOrder]);

  const openMenuAt = useCallback((next: MenuState) => setMenu(next), []);
  const [renamingWorkspace, setRenamingWorkspace] = useState<string | null>(null);
  const [renamingProject, setRenamingProject] = useState<string | null>(null);
  const menuFor = menu?.kind === "project" ? menu.project.id : menu?.kind === "workspace" ? menu.reference.key : null;
  const paseoApi = usePaseo();

  const rowContext = useMemo<RowCtx>(
    () => ({
      view,
      display,
      badge,
      statuses,
      expanded,
      tree,
      selection,
      pressProject: (project, event) => {
        const next = press(selection, project.id, readModifiers(event), projectOrder);
        if (next) return setSelection(next);
        if (!project.live) return toast.show("This machine is disconnected. Rows are from the last time it was online.", { variant: "info" });
        toggleIn("expandedProjects", project.id);
      },
      selectProject: (project) => setSelection((current) => (current.active ? toggle(current, project.id) : enter(project.id))),
      openProjectMenu: (project, anchor) => openMenuAt({ kind: "project", project, anchor }),
      openNew: (project) => {
        if (project.refs[0]) view.navigation.openProject(project.refs[0]);
      },
      openWorkspaceMenu: (reference, anchor) => openMenuAt({ kind: "workspace", reference, anchor }),
      renamingWorkspace,
      menuFor,
      renamingProject,
      finishProjectRename: (project, name) => {
        setRenamingProject(null);
        // Typing the original name back clears the Shelf name.
        if (name !== null) void run({ type: "renameProject", projectId: project.id, name: name === project.displayName ? null : name });
      },
      finishWorkspaceRename: (reference, title) => {
        setRenamingWorkspace(null);
        if (title === null) return;
        paseoApi.workspaces
          .ref(reference)
          .setTitle(title)
          .catch((error: unknown) => toast.show(`Could not rename: ${error instanceof Error ? error.message : String(error)}`, { variant: "warning", durationMs: 8000 }));
      },
    }),
    [view, display, badge, statuses, expanded, tree, selection, projectOrder, toast, toggleIn, openMenuAt, renamingWorkspace, paseoApi, menuFor, renamingProject, run],
  );

  const menuContext = useMemo<MenuContext>(
    () => ({
      store,
      hosts,
      run: async (op) => {
        const ok = await run(op);
        if (ok && (op.type === "moveProjects" || op.type === "archiveProjects")) setSelection(NO_SELECTION);
        return ok;
      },
      close: () => setMenu(null),
      openDialog: setDialog,
      newGroup: (projectIds) => {
        setMenu(null);
        setSelection(NO_SELECTION);
        setNaming({ groupId: null, projectIds });
        if (mode !== "groups") void run({ type: "setMode", mode: "groups" });
      },
      renameGroup: (group) => setNaming({ groupId: group.id, projectIds: [] }),
      openProject: rowContext.openNew,
      renameWorkspace: (reference) => setRenamingWorkspace(reference.key),
      renameProject: (project) => setRenamingProject(project.id),
    }),
    [store, hosts, run, mode, rowContext.openNew],
  );

  async function nameGroup(name: string) {
    const current = naming;
    setNaming(null);
    if (!current) return;
    if (current.groupId !== null) {
      await run({ type: "renameGroup", id: current.groupId, name });
      return;
    }
    const id = newGroupId();
    if (!(await run({ type: "createGroup", id, name, color: nextGroupColor(store.layout.groups) }))) return;
    if (current.projectIds.length > 0) await run({ type: "moveProjects", projectIds: current.projectIds, groupId: id });
  }

  const archiveSelected = async () => {
    const chosen = [...selection.selected].map((id) => projectById.get(id)).filter((project): project is ShelfProject => Boolean(project));
    if (chosen.length === 0) return;
    const ok = await run({ type: "archiveProjects", at: new Date().toISOString(), projects: chosen.map((project) => ({ projectId: project.id, displayName: project.name })) });
    setSelection(NO_SELECTION);
    if (ok) toast.show(`${chosen.length} project${chosen.length === 1 ? "" : "s"} moved to Archived.`, { variant: "success" });
  };

  const exitSelection = () => setSelection(NO_SELECTION);
  // Escape ends selection, or closes the menu. It reaches here while focus is inside the sidebar.
  const keys = {
    onKeyDown: (event: { key?: string; nativeEvent?: { key?: string } }) => {
      if ((event.key ?? event.nativeEvent?.key) !== "Escape") return;
      if (menu) setMenu(null);
      else if (selection.active) exitSelection();
    },
  };

  const renderItem = ({ item }: { item: Item }) => {
    switch (item.t) {
      case "section":
        return (
          <SectionHeader
            title={item.title}
            icon={item.icon}
            collapsed={item.collapsed}
            onPress={item.onPress}
            dim={item.dim}
            onLongPress={item.host ? () => openMenuAt({ kind: "host", host: item.host as ShelfHost }) : undefined}
            onSecondary={item.host ? (point) => openMenuAt({ kind: "host", host: item.host as ShelfHost, anchor: point }) : undefined}
            trailing={
              item.display ? (
                <IconBtn name="Settings2" label="Display preferences" box={skin.compact ? 36 : 28} alwaysVisible onPress={(anchor) => openMenuAt({ kind: "display", anchor })} />
              ) : item.host ? (
                <IconBtn name="MoreVertical" label={`Actions for ${item.title}`} onPress={(anchor) => openMenuAt({ kind: "host", host: item.host as ShelfHost, anchor })} />
              ) : undefined
            }
          />
        );
      case "pinned":
        return <WorkspaceRow reference={item.reference} depth={0} ctx={rowContext} pinned />;
      case "group": {
        const { group } = item;
        return (
          <GroupRow
            group={group}
            collapsed={item.collapsed}
            count={item.count}
            spaceBefore={item.space}
            editing={Boolean(group && naming?.groupId === group.id)}
            onToggle={() => (group ? void run({ type: "collapseGroup", id: group.id, collapsed: !group.collapsed }) : toggleIn("collapsedSections", "other"))}
            onMenu={group ? (anchor) => openMenuAt({ kind: "group", group, anchor }) : undefined}
            onName={(name) => void nameGroup(name)}
            onCancel={() => setNaming(null)}
          />
        );
      }
      case "newgroup":
        return <NewGroupRow color={item.color} spaceBefore={item.space} onName={(name) => void nameGroup(name)} onCancel={() => setNaming(null)} />;
      case "project":
        return <ProjectRow project={item.project} ctx={rowContext} />;
      case "status":
        return <StatusGroupRow item={item} onToggle={() => toggleIn("collapsedSections", `status:${item.status}`)} />;
      case "workspace":
        return <WorkspaceRow reference={item.reference} depth={0.5} ctx={rowContext} />;
      case "note":
        return <Text style={[skin.small, { paddingHorizontal: 32, paddingVertical: 6 }]}>{item.text}</Text>;
      case "archived":
        return (
          <SectionHeader
            title="Archived"
            label={`Archived, ${item.total} items`}
            onPress={() => setPage("archive")}
            trailing={item.total > 0 ? <Text style={[skin.small, { opacity: 0.75, paddingRight: 8 }]}>{item.total}</Text> : undefined}
          />
        );
    }
  };

  const banner = store.banner;
  const bannerActions =
    banner?.kind === "invalid" && banner.resettable
      ? [{ label: "Start with defaults", onPress: () => void store.resetLayout() }]
      : banner?.kind === "merge"
        ? [
            { label: "Use this device's edits", onPress: () => void store.mergeDeviceEdits() },
            { label: "Keep the shared layout", onPress: () => void store.keepSharedLayout() },
          ]
        : undefined;

  return (
    <RootContext.Provider value={rootRef}>
      <View ref={rootRef as never} style={{ flex: 1 }} {...(keys as object)}>
        {page === "list" ? <ArchiveSync store={store} hosts={hosts} /> : null}
        {banner ? <Banner text={banner.text} actions={bannerActions} /> : null}
        {!store.ready ? (
          <Text style={[skin.small, { padding: 12 }]}>Loading layout</Text>
        ) : page === "archive" ? (
          <ArchivePage
            store={store}
            hosts={hosts}
            onBack={() => setPage("list")}
            openWorkspace={(hostId, workspaceId) => view.navigation.openWorkspace({ kind: "workspace", hostId, id: workspaceId, key: `${hostId}:${workspaceId}` } as WorkspaceRef)}
          />
        ) : (
          <FlatList
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingTop: 2, paddingHorizontal: 8, paddingBottom: selection.active ? 64 : 16 }}
            data={items}
            extraData={rowContext}
            keyExtractor={(item: Item) => item.key}
            renderItem={renderItem}
            initialNumToRender={30}
            windowSize={9}
            removeClippedSubviews
          />
        )}
        {selection.active && page === "list" ? (
          <SelectionToast
            count={selection.selected.size}
            onGroup={(anchor) => openMenuAt({ kind: "pick", projectIds: [...selection.selected], anchor })}
            onArchive={() => void archiveSelected()}
            onExit={exitSelection}
          />
        ) : null}
        <Menus menu={menu} ctx={menuContext} />
        <Dialogs dialog={dialog} ctx={menuContext} />
      </View>
    </RootContext.Provider>
  );
}

import { useState } from "react";
import { usePaseo, useWorkspace, type WorkspaceRef } from "@getpaseo/plugin/client";
import { copyText, useToast } from "@getpaseo/plugin/client/ui";
import { MenuBack, MenuHeading, MenuItem, MenuLayer, MenuSeparator } from "./menu";
import { sortedGroups } from "../shared/identity";
import { DEFAULT_TEXT_SIZE, GROUP_COLORS, HOST_ICONS, OTHER, TEXT_SIZE_MAX, TEXT_SIZE_MIN, type Group, type HostIcon, type Mode, type Sort, type TitleMode } from "../shared/schema";
import type { Op } from "../shared/ops";
import { HOST_ICON_NAME, IDENTITY, type Anchor } from "./kit";
import { hostName, type ShelfHost, type ShelfProject } from "./model";
import type { ShelfStore } from "./store";

export type MenuState =
  | null
  | { kind: "display"; anchor?: Anchor }
  | { kind: "project"; project: ShelfProject; anchor?: Anchor }
  | { kind: "group"; group: Group; anchor?: Anchor }
  | { kind: "host"; host: ShelfHost; anchor?: Anchor }
  | { kind: "pick"; projectIds: string[]; anchor?: Anchor }
  | { kind: "workspace"; reference: WorkspaceRef; anchor?: Anchor };

export type DialogState =
  | null
  | { kind: "archiveProject"; project: ShelfProject }
  | { kind: "rules"; group: Group }
  | { kind: "deleteGroup"; group: Group }
  | { kind: "hostAlias"; host: ShelfHost }
  | { kind: "export" }
  | { kind: "import" };

export interface MenuContext {
  store: ShelfStore;
  hosts: ShelfHost[];
  run(op: Op): Promise<boolean>;
  close(): void;
  openDialog(dialog: DialogState): void;
  /** Start naming a new group in the list; the projects are filed into it once it exists. */
  newGroup(projectIds: string[]): void;
  /** Start renaming a group in the list. */
  renameGroup(group: Group): void;
  openProject(project: ShelfProject): void;
  /** Start renaming a workspace in place. */
  renameWorkspace(reference: WorkspaceRef): void;
  /** Start renaming a project in place (a display name Shelf keeps; Paseo has no project rename). */
  renameProject(project: ShelfProject): void;
}

export const GROUPING_LABEL: Record<Mode, string> = { project: "Project", status: "Status", groups: "Groups", host: "Host" };
const GROUPING_ICON: Record<Mode, string> = { project: "Folder", status: "CircleDashed", groups: "Layers", host: "Server" };
const SORT_LABEL: Record<Sort, string> = { manual: "Manual", created: "Created", lastPrompt: "Last prompt" };
const TITLE_LABEL: Record<TitleMode, string> = { title: "Title", branch: "Branch name" };
const ICON_LABEL: Record<HostIcon, string> = { generic: "Generic", laptop: "Laptop", desktop: "Desktop", server: "Server", cloud: "Cloud", phone: "Phone" };

type Page = string;

/** Match this to Paseo's Settings, Appearance, Interface size; plugins cannot read it. */
const TEXT_SIZES = Array.from({ length: TEXT_SIZE_MAX - TEXT_SIZE_MIN + 1 }, (_, i) => TEXT_SIZE_MIN + i);

/** Paseo's Display menu with Groups and Host added to Grouping. Pages replace each other in place. */
export function DisplayMenu({ ctx, anchor }: { ctx: MenuContext; anchor?: Anchor }) {
  const [page, setPage] = useState<Page>("root");
  const { store, hosts } = ctx;
  const display = store.local.display;
  const mode = store.layout.mode;
  const setDisplay = (patch: Partial<typeof display>) => void store.updateLocal((value) => ({ ...value, display: { ...value.display, ...patch } }));
  const back = (title: string) => <MenuBack title={title} onPress={() => setPage("root")} />;
  const hostById = new Map(hosts.map((host) => [host.id, host]));
  const filtered = display.hostFilter ? hostById.get(display.hostFilter) : undefined;
  const localHost = display.localHostId ? hostById.get(display.localHostId) : undefined;

  let body;
  switch (page) {
    case "grouping":
      body = (
        <>
          {back("Grouping")}
          {(Object.keys(GROUPING_LABEL) as Mode[]).map((value) => (
            <MenuItem
              key={value}
              label={GROUPING_LABEL[value]}
              icon={GROUPING_ICON[value]}
              checked={mode === value}
              onPress={() => {
                void ctx.run({ type: "setMode", mode: value });
                ctx.close();
              }}
            />
          ))}
        </>
      );
      break;
    case "sort":
      body = (
        <>
          {back("Sort")}
          {(Object.keys(SORT_LABEL) as Sort[]).map((value) => (
            <MenuItem key={value} label={SORT_LABEL[value]} checked={display.sort === value} onPress={() => { setDisplay({ sort: value }); ctx.close(); }} />
          ))}
        </>
      );
      break;
    case "title":
      body = (
        <>
          {back("Title")}
          {(Object.keys(TITLE_LABEL) as TitleMode[]).map((value) => (
            <MenuItem key={value} label={TITLE_LABEL[value]} icon={value === "title" ? "Type" : "GitBranch"} checked={display.title === value} onPress={() => { setDisplay({ title: value }); ctx.close(); }} />
          ))}
        </>
      );
      break;
    case "show":
      body = (
        <>
          {back("Show")}
          <MenuItem label="Branch" icon="GitBranch" checked={display.showBranch} onPress={() => setDisplay({ showBranch: !display.showBranch })} />
          <MenuItem label="Host" icon="Server" checked={display.showHost} onPress={() => setDisplay({ showHost: !display.showHost })} />
          <MenuItem label="Last activity" icon="Clock" checked={display.showActivity} onPress={() => setDisplay({ showActivity: !display.showActivity })} />
        </>
      );
      break;
    case "host":
      body = (
        <>
          {back("Host")}
          <MenuItem label="All hosts" checked={display.hostFilter === null} onPress={() => { setDisplay({ hostFilter: null }); ctx.close(); }} />
          {hosts.map((host) => (
            <MenuItem key={host.id} label={hostName(host)} icon={HOST_ICON_NAME[host.icon]} checked={display.hostFilter === host.id} onPress={() => { setDisplay({ hostFilter: host.id }); ctx.close(); }} />
          ))}
        </>
      );
      break;
    case "textSize":
      body = (
        <>
          {back("Text size")}
          {TEXT_SIZES.map((size) => (
            <MenuItem
              key={size}
              label={size === DEFAULT_TEXT_SIZE ? `${size}px (default)` : `${size}px`}
              checked={display.textSize === size}
              onPress={() => { setDisplay({ textSize: size }); ctx.close(); }}
            />
          ))}
        </>
      );
      break;
    case "local":
      body = (
        <>
          {back("This device's host")}
          <MenuItem label="None" checked={display.localHostId === null} onPress={() => { setDisplay({ localHostId: null }); ctx.close(); }} />
          {hosts.map((host) => (
            <MenuItem key={host.id} label={hostName(host)} icon={HOST_ICON_NAME[host.icon]} checked={display.localHostId === host.id} onPress={() => { setDisplay({ localHostId: host.id }); ctx.close(); }} />
          ))}
        </>
      );
      break;
    case "shelf":
      body = (
        <>
          {back("Shelf")}
          <MenuItem label="New group" icon="FolderPlus" onPress={() => ctx.newGroup([])} />
          <MenuItem label="This device's host" icon="Server" chevron value={localHost ? hostName(localHost) : "None"} onPress={() => setPage("local")} />
          <MenuItem label="Text size" icon="Type" chevron value={`${display.textSize}px`} onPress={() => setPage("textSize")} />
          <MenuSeparator />
          <MenuItem label="Keep layout on the home host" icon="Cloud" checked={store.storage === "host"} onPress={() => void store.setStorage("host")} />
          <MenuItem label="Keep layout on this device only" icon="Smartphone" checked={store.storage === "device"} onPress={() => void store.setStorage("device")} />
          <MenuSeparator />
          <MenuItem label="Export layout" icon="Upload" onPress={() => ctx.openDialog({ kind: "export" })} />
          <MenuItem label="Import layout" icon="Download" onPress={() => ctx.openDialog({ kind: "import" })} />
        </>
      );
      break;
    default:
      body = (
        <>
          <MenuItem label="Grouping" chevron value={GROUPING_LABEL[mode]} onPress={() => setPage("grouping")} />
          {mode === "project" ? <MenuItem label="Sort" chevron value={SORT_LABEL[display.sort]} onPress={() => setPage("sort")} /> : null}
          <MenuItem label="Title" chevron value={TITLE_LABEL[display.title]} onPress={() => setPage("title")} />
          <MenuItem label="Show" chevron onPress={() => setPage("show")} />
          {hosts.length > 1 ? (
            <>
              <MenuSeparator />
              <MenuItem label="Host" chevron value={filtered ? hostName(filtered) : undefined} onPress={() => setPage("host")} />
            </>
          ) : null}
          <MenuSeparator />
          <MenuItem label="Shelf" chevron onPress={() => setPage("shelf")} />
        </>
      );
  }
  return (
    <MenuLayer title="Display" width={232} anchor={anchor} onClose={ctx.close}>
      {body}
    </MenuLayer>
  );
}

/** The destinations for a file-into-group action: each group, Other, and a new group named in the list. */
function GroupChoices({ ctx, projectIds, current }: { ctx: MenuContext; projectIds: string[]; current?: string }) {
  const groups = sortedGroups(ctx.store.layout.groups);
  const pick = (groupId: string | null) => {
    ctx.close();
    void ctx.run({ type: "moveProjects", projectIds, groupId });
  };
  return (
    <>
      {groups.map((group) => (
        <MenuItem key={group.id} label={group.name} icon="Folder" tint={IDENTITY[group.color]} checked={current === group.id} onPress={() => pick(group.id)} />
      ))}
      <MenuItem label="Other" icon="Folder" checked={current === OTHER} onPress={() => pick(null)} />
      <MenuSeparator />
      <MenuItem
        label="New group…"
        icon="Plus"
        onPress={() => {
          ctx.close();
          ctx.newGroup(projectIds);
        }}
      />
    </>
  );
}

/** The project's ⋮ and right-click menu. */
export function ProjectMenu({ ctx, project, anchor }: { ctx: MenuContext; project: ShelfProject; anchor?: Anchor }) {
  const toast = useToast();
  const current = ctx.store.layout.placement[project.id];
  const renamed = Boolean(ctx.store.layout.projectNames[project.id]);
  return (
    <MenuLayer title="Project actions" width={240} anchor={anchor} onClose={ctx.close}>
      <MenuItem label="New workspace" icon="Plus" disabled={!project.live} onPress={() => { ctx.close(); ctx.openProject(project); }} />
      <MenuItem label="Rename" icon="Pencil" onPress={() => { ctx.close(); ctx.renameProject(project); }} />
      {renamed ? (
        <MenuItem
          label={`Reset name to ${project.displayName}`}
          icon="RotateCcw"
          onPress={() => { ctx.close(); void ctx.run({ type: "renameProject", projectId: project.id, name: null }); }}
        />
      ) : null}
      <MenuItem
        label="Copy path"
        icon="Copy"
        onPress={() => {
          ctx.close();
          copyText(project.rootPath).then(
            () => toast.show("Path copied.", { variant: "success" }),
            (error: unknown) => toast.show(`Could not copy the path: ${error instanceof Error ? error.message : String(error)}`, { variant: "warning" }),
          );
        }}
      />
      <MenuSeparator />
      {/* Groups are listed here rather than behind a submenu: one click files the project. */}
      <MenuHeading title="Move to group" />
      <GroupChoices ctx={ctx} projectIds={[project.id]} current={current} />
      <MenuSeparator />
      <MenuItem label="Archive project" icon="Archive" onPress={() => { ctx.close(); ctx.openDialog({ kind: "archiveProject", project }); }} />
    </MenuLayer>
  );
}

/**
 * Paseo's workspace menu, with the items a plugin can carry out: copy path, copy branch name, rename, pin and
 * archive. Mark as read, labels, open folder and select need app internals, so they are absent.
 */
export function WorkspaceMenu({ ctx, reference, anchor }: { ctx: MenuContext; reference: WorkspaceRef; anchor?: Anchor }) {
  const workspace = useWorkspace(reference);
  const paseo = usePaseo();
  const toast = useToast();
  if (!workspace) return null;
  const pinned = workspace.pinnedAt !== null;
  const act = (work: () => Promise<unknown>, done: string | null, failed: string) => {
    ctx.close();
    work().then(
      () => (done ? toast.show(done, { variant: "success" }) : undefined),
      (error: unknown) => toast.show(`${failed}: ${error instanceof Error ? error.message : String(error)}`, { variant: "warning", durationMs: 8000 }),
    );
  };
  const handle = () => paseo.workspaces.ref(reference);
  return (
    <MenuLayer title="Workspace actions" width={220} anchor={anchor} onClose={ctx.close}>
      <MenuItem label="Copy path" icon="Copy" onPress={() => act(() => copyText(workspace.directory), "Path copied.", "Could not copy the path")} />
      {workspace.branch ? (
        <MenuItem label="Copy branch name" icon="Copy" onPress={() => act(() => copyText(workspace.branch ?? ""), "Branch name copied.", "Could not copy the branch name")} />
      ) : null}
      <MenuItem label="Rename" icon="Pencil" onPress={() => { ctx.close(); ctx.renameWorkspace(reference); }} />
      <MenuItem label={pinned ? "Unpin" : "Pin"} icon={pinned ? "PinOff" : "Pin"} onPress={() => act(() => handle().setPinned(!pinned), null, pinned ? "Could not unpin" : "Could not pin")} />
      <MenuSeparator />
      <MenuItem label="Archive" icon="Archive" onPress={() => act(() => handle().archive(), `${workspace.title ?? workspace.name} archived.`, "Could not archive")} />
    </MenuLayer>
  );
}

/** The Group button of the selection toast. */
export function PickMenu({ ctx, projectIds, anchor }: { ctx: MenuContext; projectIds: string[]; anchor?: Anchor }) {
  return (
    <MenuLayer title="Group" width={220} anchor={anchor} onClose={ctx.close}>
      <GroupChoices ctx={ctx} projectIds={projectIds} />
    </MenuLayer>
  );
}

/** A group's ⋮ menu: rename, color, rules, order and delete. */
export function GroupMenu({ ctx, group, anchor }: { ctx: MenuContext; group: Group; anchor?: Anchor }) {
  const [page, setPage] = useState<Page>("root");
  const groups = sortedGroups(ctx.store.layout.groups);
  const index = groups.findIndex((item) => item.id === group.id);
  if (page === "color") {
    return (
      <MenuLayer title="Color" width={220} anchor={anchor} onClose={ctx.close}>
        <MenuBack title="Color" onPress={() => setPage("root")} />
        {GROUP_COLORS.map((color) => (
          <MenuItem
            key={color}
            label={color[0].toUpperCase() + color.slice(1)}
            icon="Folder"
            tint={IDENTITY[color]}
            checked={group.color === color}
            onPress={() => { ctx.close(); void ctx.run({ type: "recolorGroup", id: group.id, color }); }}
          />
        ))}
      </MenuLayer>
    );
  }
  return (
    <MenuLayer title="Group actions" width={220} anchor={anchor} onClose={ctx.close}>
      <MenuItem label="Rename" icon="Pencil" onPress={() => { ctx.close(); ctx.renameGroup(group); }} />
      <MenuItem label="Color" icon="Palette" chevron onPress={() => setPage("color")} />
      <MenuItem label="Auto-filing rules" icon="ListFilter" onPress={() => { ctx.close(); ctx.openDialog({ kind: "rules", group }); }} />
      <MenuItem label="Move up" icon="ArrowUp" disabled={index <= 0} onPress={() => void ctx.run({ type: "moveGroup", id: group.id, delta: -1 })} />
      <MenuItem label="Move down" icon="ArrowDown" disabled={index < 0 || index >= groups.length - 1} onPress={() => void ctx.run({ type: "moveGroup", id: group.id, delta: 1 })} />
      <MenuSeparator />
      <MenuItem label="Delete group" icon="Trash2" destructive onPress={() => { ctx.close(); ctx.openDialog({ kind: "deleteGroup", group }); }} />
    </MenuLayer>
  );
}

/** A host section's menu: its name, icon and place in the order. */
export function HostMenu({ ctx, host, anchor }: { ctx: MenuContext; host: ShelfHost; anchor?: Anchor }) {
  const ids = ctx.hosts.map((item) => item.id);
  return (
    <MenuLayer title={hostName(host)} width={220} anchor={anchor} onClose={ctx.close}>
      <MenuItem label="Rename" icon="Pencil" onPress={() => { ctx.close(); ctx.openDialog({ kind: "hostAlias", host }); }} />
      {HOST_ICONS.map((icon) => (
        <MenuItem key={icon} label={ICON_LABEL[icon]} icon={HOST_ICON_NAME[icon]} checked={host.icon === icon} onPress={() => void ctx.run({ type: "setHost", hostId: host.id, icon })} />
      ))}
      <MenuSeparator />
      <MenuItem label="Move up" icon="ArrowUp" onPress={() => void ctx.run({ type: "moveHost", hostId: host.id, delta: -1, hostIds: ids })} />
      <MenuItem label="Move down" icon="ArrowDown" onPress={() => void ctx.run({ type: "moveHost", hostId: host.id, delta: 1, hostIds: ids })} />
    </MenuLayer>
  );
}

export function Menus({ menu, ctx }: { menu: MenuState; ctx: MenuContext }) {
  if (!menu) return null;
  switch (menu.kind) {
    case "display":
      return <DisplayMenu ctx={ctx} anchor={menu.anchor} />;
    case "project":
      return <ProjectMenu ctx={ctx} project={menu.project} anchor={menu.anchor} />;
    case "group":
      return <GroupMenu ctx={ctx} group={menu.group} anchor={menu.anchor} />;
    case "host":
      return <HostMenu ctx={ctx} host={menu.host} anchor={menu.anchor} />;
    case "pick":
      return <PickMenu ctx={ctx} projectIds={menu.projectIds} anchor={menu.anchor} />;
    case "workspace":
      return <WorkspaceMenu ctx={ctx} reference={menu.reference} anchor={menu.anchor} />;
  }
}

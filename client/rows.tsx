import { memo, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useWorkspace, type PluginSidebarViewProps, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import type { Display, Group } from "../shared/schema";
import { Checkbox, HOST_ICON_NAME, type Anchor, HostBadge, IconBtn, IDENTITY, Lead, PressRow, ProjectName, Tile, tint, useHovered, useSkin } from "./kit";
import type { ShelfHost, ShelfProject } from "./model";
import type { Selection } from "./selection";
import { ALERT_SIZE, FILLED_DOT, ringOffset, StatusRing, statusDotColor } from "./status";

export type Status = "failed" | "needs_input" | "attention" | "running";
export const STATUS_ORDER: readonly Status[] = ["needs_input", "failed", "running", "attention"];

/** One project's workspaces: the roots, and each parent's children. Built once for the whole list. */
export interface ProjectTree {
  roots: WorkspaceRef[];
  children: Map<string, WorkspaceRef[]>;
}

export interface RowCtx {
  view: PluginSidebarViewProps;
  display: Display;
  /** The host to badge a row with, or null when the badge is hidden (one host, or this device's own). */
  badge(hostId: string, pinned?: boolean): ShelfHost | null;
  statuses: ReadonlyMap<string, Status>;
  expanded: ReadonlySet<string>;
  tree: ReadonlyMap<string, ProjectTree>;
  selection: Selection;
  pressProject(project: ShelfProject, event: unknown): void;
  selectProject(project: ShelfProject): void;
  openProjectMenu(project: ShelfProject, anchor?: Anchor): void;
  /** The project id or workspace key whose menu is open; its row keeps the hover wash. */
  menuFor: string | null;
  /** The project being renamed in place, if any. */
  renamingProject: string | null;
  finishProjectRename(project: ShelfProject, name: string | null): void;
  openNew(project: ShelfProject): void;
  /** Paseo's workspace menu: ⋮, right-click, or long press by touch. */
  openWorkspaceMenu(reference: WorkspaceRef, anchor?: Anchor): void;
  /** The key of the workspace being renamed in place, if any. */
  renamingWorkspace: string | null;
  finishWorkspaceRename(reference: WorkspaceRef, title: string | null): void;
}

export function statusColor(status: Status | "done" | undefined, theme: ReturnType<typeof useSkin>["theme"]): string | null {
  return statusDotColor(status, theme);
}

// Paseo's project badge (`sidebar/project-leading-visual.tsx`): a 12px shell straddling the tile's corner.
const BADGE_SIZE = 12;
const BADGE_OFFSET = -4;

/** The corner badge on a project tile: the running ring, the needs-input alert, or a coloured dot. */
function StatusBadge({ status }: { status: Status }) {
  const { theme } = useSkin();
  const backdrop = theme.colors.surface2;
  if (status === "running") {
    const at = ringOffset(BADGE_OFFSET, BADGE_SIZE);
    return (
      <View style={{ position: "absolute", right: at, bottom: at }}>
        <StatusRing theme={theme} backdrop={backdrop} />
      </View>
    );
  }
  const color = statusColor(status, theme);
  if (!color) return null;
  return (
    <View
      accessibilityLabel={`status ${status}`}
      style={{ position: "absolute", right: BADGE_OFFSET, bottom: BADGE_OFFSET, width: BADGE_SIZE, height: BADGE_SIZE, borderRadius: BADGE_SIZE / 2, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: backdrop }}
    >
      {status === "needs_input" ? (
        <Icon name="CircleAlert" size={ALERT_SIZE} color={color} />
      ) : (
        <View style={{ width: FILLED_DOT, height: FILLED_DOT, borderRadius: FILLED_DOT / 2, backgroundColor: color }} />
      )}
    </View>
  );
}

/** A workspace's status in the leading slot, as Paseo draws it: idle dot, finished dot, running ring or needs-input alert. */
function WorkspaceStatus({ indicator }: { indicator: string }) {
  const { theme } = useSkin();
  const { colors } = theme;
  if (indicator === "running") return <StatusRing theme={theme} />;
  const color = statusColor(indicator as Status, theme);
  if (indicator === "needs_input" && color) return <Icon name="CircleAlert" size={ALERT_SIZE} color={color} />;
  if (color) return <View style={{ width: FILLED_DOT, height: FILLED_DOT, borderRadius: FILLED_DOT / 2, backgroundColor: color }} />;
  return <View style={{ width: FILLED_DOT, height: FILLED_DOT, borderRadius: FILLED_DOT / 2, backgroundColor: colors.foregroundMuted, opacity: 0.3 }} />;
}

export function relativeTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const minutes = Math.max(0, Math.floor((now - time) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 60 * 24 * 7) return `${Math.floor(minutes / (60 * 24))}d`;
  return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function WorkspaceTitle({ text }: { text: string }) {
  const skin = useSkin();
  const hovered = useHovered();
  return (
    <Text style={[skin.text, { flex: 1, minWidth: 0, opacity: hovered ? 1 : 0.76 }]} numberOfLines={1}>
      {text}
    </Text>
  );
}

/**
 * The end of a workspace's title line: last activity, which gives way to ⋮ while a pointer hovers the row, as in
 * Paseo. Touch clients keep the time and open the menu by long press.
 */
function WorkspaceTrailing({ when, title, onMenu }: { when: string; title: string; onMenu: (anchor: Anchor) => void }) {
  const skin = useSkin();
  const hovered = useHovered();
  if (hovered && !skin.native) {
    return (
      <View style={{ marginRight: -4 }}>
        <IconBtn name="MoreVertical" label={`Actions for ${title}`} box={20} alwaysVisible onPress={onMenu} />
      </View>
    );
  }
  return when ? <Text style={{ color: skin.theme.colors.foregroundMuted, opacity: 0.75, fontSize: skin.size.sm, lineHeight: 20 }}>{when}</Text> : null;
}

/** A workspace row: status, title, last activity, and a meta line with the host and branch. */
export function WorkspaceRow({
  reference,
  depth,
  ctx,
  pinned,
  trailing,
  underProject = false,
}: {
  reference: WorkspaceRef;
  depth: number;
  /** Drawn inside its project, whose row already carries the host badge. */
  underProject?: boolean;
  ctx: RowCtx;
  /** Pinned rows lead with their project's tile, as in Paseo. */
  pinned?: boolean;
  trailing?: ReactNode;
}) {
  const skin = useSkin();
  const workspace = useWorkspace(reference);
  if (!workspace) return null;
  const { display } = ctx;
  const selected = ctx.view.active.workspace?.key === reference.key;
  const title = display.title === "branch" && workspace.branch ? workspace.branch : workspace.title ?? workspace.name;
  const badge = display.showHost && !underProject ? ctx.badge(workspace.hostId, pinned) : null;
  const branch = display.showBranch && workspace.branch && workspace.branch !== title ? workspace.branch : null;
  const when = display.showActivity ? relativeTime(workspace.lastPromptAt ?? workspace.createdAt) : "";
  const { colors } = skin.theme;
  return (
    <PressRow
      label={`Open workspace ${title}`}
      selected={selected}
      onPress={() => ctx.view.navigation.openWorkspace(reference)}
      onSecondary={(point) => ctx.openWorkspaceMenu(reference, point)}
      active={ctx.menuFor === reference.key}
      onLongPress={skin.native ? () => ctx.openWorkspaceMenu(reference) : undefined}
      style={{
        minHeight: skin.rowHeight,
        paddingTop: skin.rowPad,
        paddingBottom: skin.rowPad,
        paddingLeft: 8 + depth * 16,
        paddingRight: 12,
        marginBottom: 2,
        gap: 8,
        alignItems: "flex-start",
      }}
    >
      <Lead>
        {pinned ? (
          <View>
            <Tile name={workspace.projectDisplayName} colorKey={`${workspace.hostId}:${workspace.projectRootPath}`} />
            {workspace.indicator !== "done" ? <StatusBadge status={workspace.indicator as Status} /> : null}
          </View>
        ) : (
          <WorkspaceStatus indicator={workspace.indicator} />
        )}
      </Lead>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
          {ctx.renamingWorkspace === reference.key ? (
            <NameField
              initial={workspace.title ?? workspace.name}
              label="Workspace name"
              placeholder={workspace.name}
              onSubmit={(name) => ctx.finishWorkspaceRename(reference, name)}
              onCancel={() => ctx.finishWorkspaceRename(reference, null)}
            />
          ) : (
            <WorkspaceTitle text={title} />
          )}
          {trailing}
          <WorkspaceTrailing when={when} title={title} onMenu={(anchor) => ctx.openWorkspaceMenu(reference, anchor)} />
        </View>
        {badge || branch ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
            {badge ? <HostBadge icon={badge.icon} name={badge.alias ?? badge.label} /> : null}
            {branch ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 3, minWidth: 0, flexShrink: 1 }}>
                <Icon name="GitBranch" size={12} color={colors.foregroundMuted} />
                <Text style={[skin.small, { flexShrink: 1 }]} numberOfLines={1}>
                  {branch}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </PressRow>
  );
}

function Workspaces({ refs, depth, ctx, byParent }: { refs: readonly WorkspaceRef[]; depth: number; ctx: RowCtx; byParent: ReadonlyMap<string, WorkspaceRef[]> }) {
  return (
    <>
      {refs.map((reference) => (
        <View key={reference.key}>
          <WorkspaceRow reference={reference} depth={depth} ctx={ctx} underProject />
          {depth < 4 && byParent.has(reference.key) ? <Workspaces refs={byParent.get(reference.key) ?? []} depth={depth + 1} ctx={ctx} byParent={byParent} /> : null}
        </View>
      ))}
    </>
  );
}

function ProjectLead({ project, status, selecting, checked, expanded }: { project: ShelfProject; status: Status | undefined; selecting: boolean; checked: boolean; expanded: boolean }) {
  const { theme } = useSkin();
  const hovered = useHovered();
  if (selecting) return <Checkbox checked={checked} />;
  if (hovered) return <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={theme.colors.foregroundMuted} />;
  return (
    <View>
      <Tile name={project.name} colorKey={project.id} />
      {status ? <StatusBadge status={status} /> : null}
    </View>
  );
}

/** A project row: Paseo's own, plus a host badge at the end and a checkbox while selecting. */
export const ProjectRow = memo(function ProjectRow({ project, ctx }: { project: ShelfProject; ctx: RowCtx }) {
  const skin = useSkin();
  const open = ctx.expanded.has(project.id);
  const selecting = ctx.selection.active;
  const checked = ctx.selection.selected.has(project.id);
  const statuses = project.refs.map((ref) => ctx.statuses.get(ref.key)).filter(Boolean) as Status[];
  const status = STATUS_ORDER.find((candidate) => statuses.includes(candidate));
  const badge = ctx.display.showHost ? ctx.badge(project.hostId) : null;
  const dim = !project.live;
  const trees = project.refs.map((ref) => ctx.tree.get(ref.key)).filter(Boolean) as ProjectTree[];
  const roots = trees.flatMap((tree) => tree.roots);
  const children = new Map(trees.flatMap((tree) => [...tree.children]));
  return (
    <View style={{ opacity: dim ? 0.55 : 1, paddingBottom: open ? 12 : 0 }}>
      <PressRow
        label={`${project.name}${dim ? ", host disconnected" : ""}`}
        selected={checked}
        onPress={(event) => ctx.pressProject(project, event)}
        onLongPress={() => ctx.selectProject(project)}
        onSecondary={(point) => ctx.openProjectMenu(project, point)}
        active={ctx.menuFor === project.id}
        style={{ minHeight: skin.rowHeight, paddingVertical: skin.rowPad, paddingHorizontal: 8, marginBottom: 4, gap: 8, justifyContent: "space-between" }}
      >
        <Lead>
          <ProjectLead project={project} status={status} selecting={selecting} checked={checked} expanded={open} />
        </Lead>
        <View style={{ flexShrink: 1, minWidth: 0, flexDirection: "row" }}>
          {ctx.renamingProject === project.id ? (
            <NameField
              initial={project.name}
              label="Project name"
              placeholder={project.displayName}
              onSubmit={(name) => ctx.finishProjectRename(project, name)}
              onCancel={() => ctx.finishProjectRename(project, null)}
            />
          ) : (
            <ProjectName name={project.name} />
          )}
        </View>
        <View style={{ flexGrow: 1 }} />
        {/* Only the host's icon, at the far right before the actions; its name is the accessible label. Workspace
            rows show the name under the title, as Paseo does. */}
        {badge ? (
          <View accessibilityLabel={`Host ${badge.alias ?? badge.label}`} style={{ flexShrink: 0 }}>
            <Icon name={HOST_ICON_NAME[badge.icon]} size={12} color={skin.theme.colors.foregroundMuted} />
          </View>
        ) : null}
        {/* The slot has the same width on every row, whether or not its buttons show, so badges end at one edge. */}
        <View accessibilityLabel="Row actions" style={{ flexDirection: "row", alignItems: "center", gap: 2, marginRight: -6, width: skin.compact ? 66 : 50, flexShrink: 0, justifyContent: "flex-end" }}>
          {selecting ? null : (
            <>
              {project.live ? <IconBtn name="Plus" label={`New workspace in ${project.name}`} size={skin.compact ? 18 : 15} onPress={() => ctx.openNew(project)} /> : null}
              <IconBtn name="MoreVertical" label={`Actions for ${project.name}`} onPress={(anchor) => ctx.openProjectMenu(project, anchor)} />
            </>
          )}
        </View>
      </PressRow>
      {open && project.live ? (
        roots.length === 0 ? (
          <Text style={[skin.small, { paddingLeft: 40, paddingVertical: 4 }]}>No workspaces</Text>
        ) : (
          <Workspaces refs={roots} depth={0} ctx={ctx} byParent={children} />
        )
      ) : null}
    </View>
  );
});

/** A name being created or renamed: Paseo's inline rename field. */
function NameField({
  initial,
  onSubmit,
  onCancel,
  label = "Group name",
  placeholder = "New group",
}: {
  initial: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
  label?: string;
  placeholder?: string;
}) {
  const skin = useSkin();
  const [text, setText] = useState(initial);
  const { colors } = skin.theme;
  // Enter and blur both commit; Escape cancels. A guard keeps a blur after Enter from committing twice.
  const [done, setDone] = useState(false);
  const finish = (commit: boolean) => {
    if (done) return;
    setDone(true);
    if (commit && text.trim() !== "") onSubmit(text.trim().slice(0, 80));
    else onCancel();
  };
  return (
    <TextInput
      accessibilityLabel={label}
      autoFocus
      selectTextOnFocus
      value={text}
      onChangeText={setText}
      onSubmitEditing={() => finish(true)}
      onBlur={() => finish(true)}
      onKeyPress={(event) => {
        if ((event as { nativeEvent?: { key?: string } }).nativeEvent?.key === "Escape") finish(false);
      }}
      placeholder={placeholder}
      placeholderTextColor={colors.foregroundMuted}
      autoCapitalize="none"
      autoCorrect={false}
      style={{ flex: 1, minWidth: 0, padding: 0, fontSize: skin.size.base, lineHeight: 16, color: colors.foreground, borderWidth: 1, borderColor: colors.accent, borderRadius: 2 }}
    />
  );
}

function GroupLead({ group, collapsed }: { group: Group | null; collapsed: boolean }) {
  const { theme } = useSkin();
  const hovered = useHovered();
  if (hovered) return <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={16} color={theme.colors.foregroundMuted} />;
  return <Icon name="Folder" size={16} color={group ? IDENTITY[group.color] : theme.colors.foregroundMuted} />;
}

/**
 * A group, drawn like Paseo's status-group row: a folder in the group's color on a faint wash of
 * it. Projects below keep the position of Paseo's project rows. `group` is null for "Other".
 */
export function GroupRow({
  group,
  collapsed,
  count,
  spaceBefore,
  editing,
  onToggle,
  onMenu,
  onName,
  onCancel,
}: {
  group: Group | null;
  collapsed: boolean;
  count: number;
  /** 16px above, to set this group apart from what precedes it. */
  spaceBefore: boolean;
  editing: boolean;
  onToggle(): void;
  onMenu?(anchor?: Anchor): void;
  onName(name: string): void;
  onCancel(): void;
}) {
  const skin = useSkin();
  const name = group ? group.name : "Other";
  return (
    <View style={{ marginTop: spaceBefore ? 16 : 0 }}>
      <PressRow
        label={`${name} group`}
        wash={group ? tint(group.color, skin.dark) : undefined}
        onPress={editing ? undefined : onToggle}
        onSecondary={group && onMenu ? (point) => onMenu(point) : undefined}
        style={{ minHeight: skin.rowHeight, paddingVertical: skin.rowPad, paddingHorizontal: 8, marginBottom: 8, gap: 8, justifyContent: "space-between" }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
          <Lead>
            <GroupLead group={group} collapsed={collapsed} />
          </Lead>
          {editing ? (
            <NameField initial={group?.name ?? ""} onSubmit={onName} onCancel={onCancel} />
          ) : (
            <Text style={[skin.muted, { flexShrink: 1 }]} numberOfLines={1}>
              {name}
            </Text>
          )}
          {collapsed && !editing ? <Text style={[skin.small, { opacity: 0.75 }]}>{count}</Text> : null}
        </View>
        {group && onMenu && !editing ? (
          <View style={{ marginRight: -6 }}>
            <IconBtn name="MoreVertical" label={`Actions for group ${name}`} onPress={(anchor) => onMenu(anchor)} />
          </View>
        ) : null}
      </PressRow>
    </View>
  );
}

/** A group row that does not exist yet: the inline field for a group being created. */
export function NewGroupRow({ color, onName, onCancel, spaceBefore }: { color: Group["color"]; onName(name: string): void; onCancel(): void; spaceBefore: boolean }) {
  const draft: Group = { id: "", name: "", color, order: 0, collapsed: false, rules: [] };
  return <GroupRow group={draft} collapsed={false} count={0} spaceBefore={spaceBefore} editing onToggle={() => {}} onName={onName} onCancel={onCancel} />;
}

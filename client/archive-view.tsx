import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, FlatList, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { archiveKey } from "../shared/archive";
import { splitProjectId } from "../shared/identity";
import type { ArchiveState } from "./archive";
import { useHostApis } from "./archive";
import { FILL_STYLE, HostBadge, Lead, ProjectName, SectionHeader, Tile, useSkin } from "./kit";
import { hostName, type ShelfHost } from "./model";
import type { ShelfStore } from "./store";

export function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

type Kind = "project" | "workspace" | "agent";

interface Item {
  key: string;
  kind: Kind;
  hostId: string;
  title: string;
  /** The project a workspace or agent belongs to. */
  project: string;
  detail: string;
  at: string;
  action: string;
  restore: () => Promise<void>;
}

type Entry =
  | { t: "header"; key: string; title: string }
  | { t: "item"; key: string; item: Item }
  | { t: "note"; key: string; text: string };

/** Paseo's small text button, as on a project row: 12px muted, a wash on hover. */
function TextAction({ label, accessibilityLabel, disabled, onPress }: { label: string; accessibilityLabel: string; disabled?: boolean; onPress: () => void }) {
  const skin = useSkin();
  const [hovered, setHovered] = useState(false);
  const { colors } = skin.theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={{ paddingVertical: skin.compact ? 8 : 4, paddingHorizontal: 8, marginRight: -6, borderRadius: 6, opacity: disabled ? 0.4 : 1 }}
    >
      {hovered ? <View pointerEvents="none" style={[FILL_STYLE, { borderRadius: 6, backgroundColor: colors.foreground, opacity: 0.07 }]} /> : null}
      <Text style={{ color: hovered ? colors.foreground : colors.foregroundMuted, fontSize: skin.size.sm, lineHeight: 16 }}>{label}</Text>
    </Pressable>
  );
}

export interface ArchiveViewProps {
  store: ShelfStore;
  hosts: ShelfHost[];
  archive: ArchiveState;
  openWorkspace(hostId: string, workspaceId: string): void;
  /** Leaves the list. Absent on the full screen, which has nothing to go back to. */
  onBack?: () => void;
}

/**
 * The archive inside the sidebar: a back row, a search field, then Projects, Workspaces and Agents
 * with a text button to restore each. It reuses Paseo's section headers and rows.
 */
export function ArchiveView({ store, hosts, archive, openWorkspace, onBack }: ArchiveViewProps) {
  const skin = useSkin();
  const toast = useToast();
  const apiFor = useHostApis();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const hostById = useMemo(() => new Map(hosts.map((host) => [host.id, host])), [hosts]);
  const showHosts = hosts.length > 1;

  const items = useMemo(() => {
    const result: Item[] = [];
    const hostIds = hosts.map((host) => host.id);
    for (const [id, entry] of Object.entries(store.layout.archivedProjects)) {
      const parts = splitProjectId(id, hostIds);
      const hostId = parts?.hostId ?? "";
      result.push({
        key: id,
        kind: "project",
        hostId,
        title: entry.displayName,
        project: entry.displayName,
        detail: parts?.rootPath ?? id,
        at: entry.at,
        action: "Restore",
        restore: async () => {
          const ok = await store.dispatch({ type: "unarchiveProject", projectId: id });
          if (ok) toast.show(`${entry.displayName} is back in the list.`, { variant: "success" });
          else toast.error(`Could not restore ${entry.displayName}. Try again.`);
        },
      });
    }
    for (const [hostId, data] of Object.entries(archive.byHost)) {
      for (const workspace of data.workspaces) {
        result.push({
          key: archiveKey(hostId, workspace.id),
          kind: "workspace",
          hostId,
          title: workspace.name || workspace.id,
          project: workspace.projectName,
          detail: [workspace.branch, `${workspace.agentCount} agent${workspace.agentCount === 1 ? "" : "s"}`].filter(Boolean).join(" · "),
          at: workspace.archivedAt,
          action: "Restore",
          restore: async () => {
            const handle = apiFor(hostId)?.workspaces.ref(workspace.id) as unknown as { restore?: () => Promise<unknown> } | undefined;
            if (handle && typeof handle.restore === "function") {
              await handle.restore();
              toast.show(`${workspace.name || "Workspace"} restored.`, { variant: "success" });
            } else {
              // Paseo's own route shows the Restore screen for an archived workspace.
              openWorkspace(hostId, workspace.id);
            }
          },
        });
      }
      for (const agent of data.agents) {
        result.push({
          key: archiveKey(hostId, agent.id),
          kind: "agent",
          hostId,
          title: agent.title || agent.id,
          project: agent.projectName,
          detail: agent.provider,
          at: agent.archivedAt,
          action: "Unarchive",
          restore: async () => {
            const outcome = await archive.restoreAgent(hostId, agent.id);
            if (outcome === "unknown") return void toast.error("Could not confirm the restore. Refresh the archive to check.");
            if (outcome === "still-archived") return void toast.error("The host did not unarchive this agent.");
            toast.show(outcome === "restored" ? "Agent restored." : "Agent restored, but its session did not start.", {
              variant: outcome === "restored" ? "success" : "warning",
            });
            if (agent.workspaceId) openWorkspace(hostId, agent.workspaceId);
          },
        });
      }
    }
    return result.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.layout.archivedProjects, archive.byHost, hosts]);

  const entries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = items.filter((item) => needle === "" || `${item.title} ${item.project} ${item.detail}`.toLowerCase().includes(needle));
    const result: Entry[] = [];
    for (const host of hosts) {
      if (host.status !== "online" && archive.asOf[host.id]) {
        result.push({ t: "note", key: `off:${host.id}`, text: `${hostName(host)} is disconnected. Showing items as of ${formatWhen(archive.asOf[host.id])}. Restore is off.` });
      }
    }
    if (archive.error) result.push({ t: "note", key: "error", text: archive.error });
    for (const [kind, title] of [["project", "Projects"], ["workspace", "Workspaces"], ["agent", "Agents"]] as const) {
      const section = matches.filter((item) => item.kind === kind);
      if (section.length === 0) continue;
      result.push({ t: "header", key: `h:${kind}`, title });
      for (const item of section) result.push({ t: "item", key: item.key, item });
    }
    if (matches.length === 0) result.push({ t: "note", key: "empty", text: items.length === 0 ? "Nothing archived." : "No matches." });
    return result;
  }, [items, query, hosts, archive.asOf, archive.error]);

  const { colors } = skin.theme;
  const run = (item: Item) => {
    setBusy(item.key);
    item
      .restore()
      .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Restore failed."))
      .finally(() => setBusy(null));
  };

  const renderItem = ({ item: entry }: { item: Entry }) => {
    if (entry.t === "header") return <SectionHeader title={entry.title} />;
    if (entry.t === "note") {
      return <Text style={[skin.small, { paddingHorizontal: 8, paddingVertical: 4 }]}>{entry.text}</Text>;
    }
    const { item } = entry;
    const host = hostById.get(item.hostId);
    const online = item.kind === "project" ? true : host?.status === "online";
    const badge = showHosts && host ? <HostBadge icon={host.icon} name={hostName(host)} /> : null;
    const action = (
      <TextAction
        label={busy === item.key ? "Restoring" : item.action}
        accessibilityLabel={`${item.action} ${item.title}`}
        disabled={!online || busy !== null}
        onPress={() => run(item)}
      />
    );
    if (item.kind === "project") {
      return (
        <View style={{ minHeight: skin.rowHeight, paddingVertical: skin.rowPad, paddingHorizontal: 8, marginBottom: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
            <Lead>
              <Tile name={item.title} colorKey={item.key} />
            </Lead>
            <View style={{ flex: 1, minWidth: 0, flexDirection: "row" }}>
              <ProjectName name={item.title} />
            </View>
          </View>
          {badge}
          {action}
        </View>
      );
    }
    return (
      <View style={{ minHeight: skin.rowHeight, paddingVertical: skin.rowPad, paddingLeft: 8, paddingRight: 12, marginBottom: 2, flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
        <Lead>
          <Tile name={item.project || item.title} colorKey={`${item.hostId}:${item.project}`} />
        </Lead>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
            <Text style={[skin.text, { flex: 1, minWidth: 0, opacity: 0.76 }]} numberOfLines={1}>
              {item.title}
            </Text>
            {action}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
            {item.project ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 1, minWidth: 0 }}>
                <Icon name="Folder" size={12} color={colors.foregroundMuted} />
                <Text style={[skin.small, { flexShrink: 1 }]} numberOfLines={1}>
                  {item.project}
                </Text>
              </View>
            ) : null}
            {badge}
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 8 }}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back from Archived"
            onPress={onBack}
            style={{ minHeight: skin.compact ? 44 : 28, marginTop: 4, marginBottom: 2, paddingVertical: 4, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 8 }}
          >
            <Icon name="ChevronLeft" size={skin.compact ? 18 : 14} color={colors.foregroundMuted} />
            <Text style={skin.muted}>Archived</Text>
          </Pressable>
        ) : null}
        <View
          style={{
            minHeight: skin.compact ? 44 : 28,
            marginVertical: 6,
            paddingHorizontal: 8,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface2,
          }}
        >
          <Icon name="Search" size={12} color={colors.foregroundMuted} />
          <TextInput
            accessibilityLabel="Search archived"
            placeholder="Search archived"
            placeholderTextColor={colors.foregroundMuted}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, padding: 0, fontSize: skin.size.sm, color: colors.foreground }}
          />
        </View>
      </View>
      <FlatList
        style={{ flex: 1, paddingHorizontal: 8 }}
        data={entries}
        keyExtractor={(entry: Entry) => entry.key}
        renderItem={renderItem}
        initialNumToRender={30}
        windowSize={7}
      />
    </View>
  );
}

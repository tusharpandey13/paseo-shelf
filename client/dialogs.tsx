import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useWorkspaces, usePaseo, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { formatRules, parseRules } from "../shared/identity";
import { recoverLayout } from "../shared/schema";
import { Dialog, PillButton, useSkin } from "./kit";
import { hostName } from "./model";
import type { DialogState, MenuContext } from "./menus";

function PromptDialog({
  title,
  initial,
  placeholder,
  confirm,
  multiline,
  hint,
  onSubmit,
  onClose,
}: {
  title: string;
  initial: string;
  placeholder?: string;
  confirm: string;
  multiline?: boolean;
  hint?: string;
  onSubmit: (text: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const skin = useSkin();
  const [text, setText] = useState(initial);
  const { colors } = skin.theme;
  return (
    <Dialog title={title} onClose={onClose}>
      <TextInput
        accessibilityLabel={title}
        autoFocus
        value={text}
        onChangeText={setText}
        placeholder={placeholder}
        placeholderTextColor={colors.foregroundMuted}
        multiline={multiline}
        autoCapitalize="none"
        autoCorrect={false}
        style={{
          minHeight: multiline ? 140 : skin.compact ? 44 : 34,
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: 8,
          color: colors.foreground,
          backgroundColor: colors.surface2,
          fontSize: skin.size.base,
          textAlignVertical: multiline ? "top" : "center",
        }}
      />
      {hint ? <Text style={skin.small}>{hint}</Text> : null}
      <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", paddingTop: 8 }}>
        <PillButton label="Cancel" onPress={onClose} />
        <PillButton label={confirm} kind="primary" onPress={() => void onSubmit(text)} />
      </View>
    </Dialog>
  );
}

function ArchiveProjectDialog({ ctx, project, onClose }: { ctx: MenuContext; project: NonNullable<Extract<DialogState, { kind: "archiveProject" }>>["project"]; onClose: () => void }) {
  const skin = useSkin();
  const toast = useToast();
  const paseo = usePaseo();
  const keys = useMemo(() => new Set(project.refs.map((ref) => ref.key)), [project.refs]);
  const active = useWorkspaces({ where: (workspace) => keys.has(workspace.project.key) });
  const [also, setAlso] = useState(false);
  const [busy, setBusy] = useState(false);
  const { colors } = skin.theme;

  async function confirm() {
    setBusy(true);
    const failures: string[] = [];
    if (also) {
      for (const ref of active as readonly WorkspaceRef[]) {
        try {
          await paseo.workspaces.ref(ref).archive();
        } catch (error) {
          failures.push(error instanceof Error ? error.message : String(error));
        }
      }
    }
    // The project is hidden even when some workspaces failed to archive.
    const ok = await ctx.run({ type: "archiveProject", projectId: project.id, at: new Date().toISOString(), displayName: project.name });
    setBusy(false);
    if (failures.length > 0) {
      toast.show(`${failures.length} of ${active.length} workspaces could not be archived: ${failures[0]}`, { variant: "warning", durationMs: 8000 });
    } else if (ok) {
      toast.show(`${project.name} is under Archived.`, { variant: "success" });
    }
    onClose();
  }

  return (
    <Dialog title={`Archive ${project.name}`} onClose={onClose}>
      <Text style={skin.small}>The project stays on its machine. Shelf only hides it, and you can restore it from Archived.</Text>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`Also archive its ${active.length} active workspace${active.length === 1 ? "" : "s"}`}
        accessibilityState={{ checked: also, disabled: active.length === 0 || busy }}
        disabled={active.length === 0 || busy}
        onPress={() => setAlso(!also)}
        style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10, opacity: active.length === 0 ? 0.4 : 1 }}
      >
        <Icon name={also ? "SquareCheck" : "Square"} size={16} color={colors.foregroundMuted} />
        <View style={{ flex: 1 }}>
          <Text style={skin.text}>{`Also archive its ${active.length} active workspace${active.length === 1 ? "" : "s"}`}</Text>
          <Text style={skin.small}>
            Uses Paseo's own archive for each workspace. Worktree checkouts that Paseo created for them are removed, as when you archive a workspace in Paseo.
          </Text>
        </View>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", paddingTop: 8 }}>
        <PillButton label="Cancel" onPress={onClose} />
        <PillButton label={busy ? "Archiving" : "Archive project"} kind="primary" disabled={busy} onPress={() => void confirm()} />
      </View>
    </Dialog>
  );
}

export function Dialogs({ dialog, ctx }: { dialog: DialogState; ctx: MenuContext }) {
  const skin = useSkin();
  const toast = useToast();
  const { store } = ctx;
  if (!dialog) return null;
  const close = () => ctx.openDialog(null);
  switch (dialog.kind) {
    case "archiveProject":
      return <ArchiveProjectDialog ctx={ctx} project={dialog.project} onClose={close} />;
    case "deleteGroup": {
      const { group } = dialog;
      return (
        <Dialog title={`Delete ${group.name}`} onClose={close}>
          <Text style={skin.small}>Its projects move back to Other. No project is deleted.</Text>
          <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", paddingTop: 8 }}>
            <PillButton label="Cancel" onPress={close} />
            <PillButton
              label="Delete group"
              kind="primary"
              onPress={() => {
                close();
                void ctx.run({ type: "deleteGroup", id: group.id });
              }}
            />
          </View>
        </Dialog>
      );
    }
    case "rules": {
      const { group } = dialog;
      return (
        <PromptDialog
          title={`Auto-filing for ${group.name}`}
          initial={formatRules(group.rules ?? [])}
          placeholder={"prefix:/work\nglob:/src/**/api\nname:infra-*"}
          multiline
          confirm="Save rules"
          hint="One rule per line: prefix, glob or name. Add (cs) after the word for case-sensitive. Rules only file projects you never moved by hand."
          onClose={close}
          onSubmit={async (text) => {
            const { rules, invalid } = parseRules(text);
            if (invalid.length > 0) {
              toast.error(`Not a rule: ${invalid[0]}`);
              return;
            }
            close();
            await ctx.run({ type: "setRules", id: group.id, rules });
          }}
        />
      );
    }
    case "hostAlias": {
      const { host } = dialog;
      return (
        <PromptDialog
          title="Machine name"
          initial={host.alias ?? ""}
          placeholder={host.label}
          confirm="Save"
          hint={`Leave empty to use the name Paseo shows (${host.label}). Now shown as ${hostName(host)}.`}
          onClose={close}
          onSubmit={async (text) => {
            close();
            await ctx.run({ type: "setHost", hostId: host.id, alias: text.trim() === "" ? null : text });
          }}
        />
      );
    }
    case "export": {
      const text = JSON.stringify(store.layout, null, 2);
      return (
        <Dialog title="Export layout" onClose={close}>
          <TextInput
            accessibilityLabel="Layout JSON"
            value={text}
            multiline
            editable={false}
            style={{ minHeight: 200, maxHeight: 320, padding: 8, borderRadius: 8, color: skin.theme.colors.foreground, backgroundColor: skin.theme.colors.surface2, fontSize: 11 }}
          />
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingTop: 8 }}>
            <PillButton label="Close" onPress={close} />
            <PillButton
              label="Copy"
              kind="primary"
              onPress={() => {
                copyText(text).then(
                  () => toast.show("Layout copied.", { variant: "success" }),
                  () => toast.error("Copying is not available here. Select the text instead."),
                );
              }}
            />
          </View>
        </Dialog>
      );
    }
    case "import":
      return (
        <PromptDialog
          title="Import layout"
          initial=""
          placeholder="Paste exported layout JSON"
          multiline
          confirm="Import"
          hint="Replaces your groups and placements. Hosts that are not connected yet are kept and show up when they connect."
          onClose={close}
          onSubmit={async (text) => {
            const result = recoverLayout(text);
            if (!result.ok) {
              await store.updateLocal((value) => ({
                ...value,
                backups: [...value.backups, { at: new Date().toISOString(), reason: result.reason, text: result.backup.slice(0, 200_000) }].slice(-3),
              }));
              toast.error(`${result.reason} Nothing was changed.`);
              return;
            }
            close();
            if (await ctx.run({ type: "replace", layout: result.layout })) toast.show("Layout imported.", { variant: "success" });
          }}
        />
      );
  }
}

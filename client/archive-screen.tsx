import { View } from "react-native";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useArchive } from "./archive";
import { ArchiveView } from "./archive-view";
import { SkinProvider } from "./kit";
import { useShelfHosts } from "./model";
import { useShelfStore, useTextSize } from "./store";

/** The archive as a full Paseo screen, reachable from the Command Center. */
export function ArchiveScreen(props: PluginScreenProps) {
  const textSize = useTextSize();
  return (
    <SkinProvider theme={props.theme} compact={props.layout.compact} textSize={textSize}>
      <ArchiveScreenBody {...props} />
    </SkinProvider>
  );
}

function ArchiveScreenBody({ theme, layout, navigation }: PluginScreenProps) {
  const store = useShelfStore();
  const hosts = useShelfHosts(store.layout);
  const archive = useArchive(store, hosts, true);
  return (
    <View style={{ flex: 1, padding: layout.compact ? 16 : 24, backgroundColor: theme.colors.surface0 }}>
      <ArchiveView
        store={store}
        hosts={hosts}
        archive={archive}
        openWorkspace={(hostId, workspaceId) => navigation?.openWorkspace({ workspaceId, serverId: hostId })}
      />
    </View>
  );
}

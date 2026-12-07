import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ArchiveScreen } from "./client/archive-screen";
import { ShelfView } from "./client/view";

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    client.addSidebarView({
      id: "shelf",
      title: "Shelf",
      description: "Paseo's sidebar with host badges, colored groups and an Archived section.",
      Component: ShelfView,
    }),
    client.addScreen({ id: "archive", title: "Shelf archive", Component: ArchiveScreen }),
    client.addCommandCenterItem({
      id: "open-archive",
      title: "Open Shelf archive",
      icon: "Archive",
      keywords: ["archive", "restore", "shelf"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: "archive" });
      },
    }),
  ];
  return () => {
    for (const cleanup of cleanups) void cleanup();
  };
}

import { defineSettings } from "@getpaseo/plugin";
import { archiveCacheSchema, layoutSchema, localSchema, migrateLayout } from "./schema";

/** Shared layout on the host the plugin is installed on. Needs the server entry to register it. */
export const layoutHost = defineSettings({
  id: "layout",
  scope: "host",
  version: 1,
  schema: layoutSchema,
  migrate: migrateLayout,
});

/** The same layout kept on this device only (storage choice "device", or the host cannot be read). */
export const layoutDevice = defineSettings({
  id: "layout-device",
  scope: "device",
  version: 1,
  schema: layoutSchema,
  migrate: migrateLayout,
});

/** Storage choice, host project snapshots, display choices, collapse state and layout backups. */
export const local = defineSettings({
  id: "local",
  scope: "device",
  version: 1,
  schema: localSchema,
});

/** The archived agents and workspaces of every host, as last read. Large, so it has its own document. */
export const archiveCache = defineSettings({
  id: "archive-cache",
  scope: "device",
  version: 1,
  schema: archiveCacheSchema,
});

import type { PluginServerContext } from "@getpaseo/plugin/server";
import { layoutHost } from "./shared/docs";

/**
 * The only daemon-side work: register the shared layout document so every device connected to this
 * host reads the same groups and archive. Shelf runs no other code on the daemon.
 */
export default function contribute(server: PluginServerContext) {
  server.registerSettings(layoutHost);
  return () => {};
}

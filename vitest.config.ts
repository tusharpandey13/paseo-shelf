import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const harness = (file: string) => fileURLToPath(new URL(`./tests/harness/${file}`, import.meta.url));

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: harness("rn.tsx") },
      { find: /^@getpaseo\/plugin\/client\/ui$/, replacement: harness("ui.tsx") },
      { find: /^@getpaseo\/plugin\/client$/, replacement: harness("client.tsx") },
    ],
  },
  test: { include: ["tests/**/*.test.{ts,tsx}"], testTimeout: 30_000 },
});

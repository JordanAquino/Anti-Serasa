import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: { alias: { "@": resolve(__dirname, "src"), "server-only": resolve(__dirname, "tests/empty.ts") } },
  test: { environment: "node", env: { DATABASE_PATH: ":memory:" } },
});

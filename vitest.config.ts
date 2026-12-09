import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["shared/**/*.test.ts", "src/**/*.test.ts", "worker/**/*.test.ts"],
    exclude: ["spikes/**", "node_modules/**"],
    // Off: now and then, runs served entirely from this cache failed in every file ("failed to find the
    // runner" / "reading 'config'"), and a rerun passed. Costs about 0.4 s per full run.
    fsModuleCache: false,
  },
});

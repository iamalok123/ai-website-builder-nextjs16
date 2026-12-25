import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import path from "path";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  process.env = { ...process.env, ...env };

  return {
    test: {
      globals: true,
      environment: "node",
      include: ["tests/**/*.test.ts"],
      exclude: ["tests/integration/**", "node_modules/**"],
      testTimeout: 20000,
      setupFiles: ["./tests/setup.ts"],
    },
    resolve: {
      alias: {
        "server-only": path.resolve(import.meta.dirname, "./tests/stubs/server-only.ts"),
        "@": path.resolve(import.meta.dirname, "./"),
      },
    },
  };
});

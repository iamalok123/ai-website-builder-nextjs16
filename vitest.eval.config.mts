import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import path from "path";

/** Live generation evals: real Gemini + E2B calls. Run with `npm run eval`. */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  process.env = { ...process.env, ...env };
  return {
    test: {
      globals: true,
      environment: "node",
      include: ["evals/**/*.eval.ts"],
      testTimeout: 15 * 60_000,
      hookTimeout: 120_000,
      fileParallelism: false,
      maxConcurrency: 2,
    },
    resolve: {
      alias: {
        "server-only": path.resolve(import.meta.dirname, "./tests/stubs/server-only.ts"),
        "@": path.resolve(import.meta.dirname, "./"),
      },
    },
  };
});

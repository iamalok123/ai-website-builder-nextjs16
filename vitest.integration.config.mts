import { defineConfig } from "vitest/config";
import path from "path";

/**
 * Tests that need a real Postgres. They only ever run against a database on this
 * computer, so a wrong setting can never touch live data.
 */
const url = process.env.TEST_DATABASE_URL ?? "";
const host = url ? new URL(url).hostname : "";
if (!["localhost", "127.0.0.1"].includes(host)) {
    throw new Error("Set TEST_DATABASE_URL to a Postgres database on this computer.");
}

export default defineConfig({
    test: {
        globals: true,
        environment: "node",
        include: ["tests/integration/**/*.test.ts"],
        testTimeout: 30_000,
        // Every file shares one database, so they take turns.
        fileParallelism: false,
        env: { DATABASE_URL: url, DIRECT_URL: url, DB_POOL_MAX: "3" },
    },
    resolve: {
        alias: {
            "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
            "@": path.resolve(import.meta.dirname, "./"),
        },
    },
});

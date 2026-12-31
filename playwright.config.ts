import fs from "fs";
import path from "path";
import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const playwrightTsConfigPath = path.resolve(__dirname, "tsconfig.playwright.json");
if (!fs.existsSync(playwrightTsConfigPath)) {
    fs.writeFileSync(
        playwrightTsConfigPath,
        JSON.stringify({ extends: "./tsconfig.json" }, null, 2) + "\n",
        "utf8"
    );
}

// Ensure local Playwright webServer checks & Chromium bypass any shell HTTP(S)_PROXY
const existingNoProxy = process.env.NO_PROXY || process.env.no_proxy || "";
const localHosts = ["127.0.0.1", "localhost"];
const mergedNoProxy = Array.from(
    new Set([
        ...existingNoProxy.split(",").map((s) => s.trim()).filter(Boolean),
        ...localHosts,
    ])
).join(",");
process.env.NO_PROXY = mergedNoProxy;
process.env.no_proxy = mergedNoProxy;

// Browser tests write accounts and projects, so they only ever run on a database on this computer.
const databaseUrl = process.env.E2E_DATABASE_URL ?? "";
if (!databaseUrl || !["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname)) {
    throw new Error("Set E2E_DATABASE_URL to a migrated Postgres database on this computer.");
}

const PORT = Number(process.env.PLAYWRIGHT_PORT || 3099);
const GEMINI_PORT = Number(process.env.FAKE_GEMINI_PORT || 3098);
const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://localhost:${PORT}`;
const authEnv = {
    BETTER_AUTH_SECRET: "browser-tests-only-0123456789abcdef",
    BETTER_AUTH_URL: baseURL,
    GOOGLE_CLIENT_ID: "e2e",
    GOOGLE_CLIENT_SECRET: "e2e",
};

export default defineConfig({
    testDir: "./tests/e2e",
    outputDir: "test-results/browser",
    fullyParallel: false,
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    workers: 1,
    reporter: [["list"]],
    use: {
        baseURL,
        // Sign-ups are limited per address, and the test database remembers earlier runs.
        extraHTTPHeaders: { "x-forwarded-for": Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 250)).join(".") },
        trace: "on-first-retry",
        screenshot: "only-on-failure",
    },
    webServer: [{
        command: "node tests/e2e/fake-gemini.mjs",
        url: `http://127.0.0.1:${GEMINI_PORT}`,
        reuseExistingServer: !process.env.CI,
        env: { FAKE_GEMINI_PORT: String(GEMINI_PORT) },
    }, {
        // The build that ships, not the development server: faster pages and the real sign-in.
        command: `${process.env.E2E_SKIP_BUILD ? "" : "node ./node_modules/next/dist/bin/next build && "}node ./node_modules/next/dist/bin/next start -p ${PORT}`,
        url: `${baseURL}/api/health`,
        stdout: "pipe",
        stderr: "pipe",
        reuseExistingServer: !process.env.CI,
        timeout: 300_000,
        env: Object.fromEntries(
            Object.entries({
                ...process.env,
                DATABASE_URL: databaseUrl,
                DIRECT_URL: databaseUrl,
                STRIPE_SECRET_KEY: "",
                NODE_ENV: "production",
                ARCJET_KEY: "",
                // Tests never spend a real quota or write to a real dashboard.
                GEMINI_API_KEY: "e2e",
                GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${GEMINI_PORT}`,
                TAVILY_API_KEY: "",
                E2B_API_KEY: "",
                E2B_SANDBOX_API_KEY: "",
                INNGEST_EVENT_KEY: "",
                ...authEnv,
                NEXT_DIST_DIR: ".next-playwright/browser",
                NEXT_TSCONFIG_PATH: "tsconfig.playwright.json",
            }).filter(
                (entry): entry is [string, string] => typeof entry[1] === "string"
            )
        ),
    }],
    projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});

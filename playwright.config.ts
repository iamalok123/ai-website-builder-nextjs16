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

// Clerk by default. E2E_AUTH=better-auth tests the new sign-in instead.
const betterAuth = process.env.E2E_AUTH === "better-auth";
export const ACCOUNTS_INBOX = path.resolve(__dirname, "test-results", "inbox.jsonl");

const PORT = Number(process.env.PLAYWRIGHT_PORT || (betterAuth ? 3098 : 3099));
const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://localhost:${PORT}`;
const betterAuthEnv = {
    BETTER_AUTH_SECRET: "browser-tests-only-0123456789abcdef",
    BETTER_AUTH_URL: baseURL,
    GOOGLE_CLIENT_ID: "e2e",
    GOOGLE_CLIENT_SECRET: "e2e",
    GITHUB_CLIENT_ID: "e2e",
    GITHUB_CLIENT_SECRET: "e2e",
    EMAIL_PROVIDER: "console",
    EMAIL_CONSOLE_FILE: ACCOUNTS_INBOX,
};

export default defineConfig({
    testDir: "./tests/e2e",
    outputDir: betterAuth ? "test-results/accounts" : "test-results/smoke",
    fullyParallel: false,
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    workers: 1,
    reporter: [["list"]],
    use: {
        baseURL,
        trace: "on-first-retry",
        screenshot: "only-on-failure",
    },
    webServer: {
        // The build that ships, not the development server: faster pages and the real sign-in choice.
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
                ...(betterAuth ? betterAuthEnv : { BETTER_AUTH_SECRET: "" }),
                NEXT_DIST_DIR: betterAuth ? ".next-playwright/accounts" : ".next-playwright/smoke",
                NEXT_TSCONFIG_PATH: "tsconfig.playwright.json",
            }).filter(
                (entry): entry is [string, string] => typeof entry[1] === "string"
            )
        ),
    },
    projects: betterAuth
        ? [{ name: "accounts", testMatch: /accounts\.spec\.ts/, use: { ...devices["Desktop Chrome"] } }]
        : [
              { name: "setup", testMatch: /global\.setup\.ts/ },
              {
                  name: "chromium",
                  testMatch: /smoke\.spec\.ts/,
                  dependencies: ["setup"],
                  use: { ...devices["Desktop Chrome"] },
              },
          ],
});

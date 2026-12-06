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

const PORT = Number(process.env.PLAYWRIGHT_PORT || 3099);
const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://localhost:${PORT}`;

export default defineConfig({
    testDir: "./tests/e2e",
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
        command: `node ./node_modules/next/dist/bin/next dev -p ${PORT}`,
        url: `${baseURL}/api/health`,
        stdout: "pipe",
        stderr: "pipe",
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: Object.fromEntries(
            Object.entries({
                ...process.env,
                ARCJET_KEY: "",
                NEXT_DIST_DIR: ".next-playwright",
                NEXT_TSCONFIG_PATH: "tsconfig.playwright.json",
            }).filter(
                (entry): entry is [string, string] => typeof entry[1] === "string"
            )
        ),
    },
    projects: [
        {
            name: "setup",
            testMatch: /global\.setup\.ts/,
        },
        {
            name: "chromium",
            dependencies: ["setup"],
            use: { ...devices["Desktop Chrome"] },
        },
    ],
});

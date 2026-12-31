import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { createE2bSandbox, killE2bSandbox, prewarmSandboxBase, startSandboxApp, writeFilesToSandbox } from "@/lib/e2b-client";

type Files = Record<string, { code: string }>;

/** Starts the app the way the workspace does and opens it in a real browser. */
export async function withRunningApp<T>(
    app: { files: Files; dependencies: Record<string, string>; title: string },
    visit: (page: Page, url: string) => Promise<T>
): Promise<T> {
    const sandbox = await createE2bSandbox(5 * 60_000, "eval");
    const browser = await chromium.launch({ executablePath: process.env.EVAL_BROWSER || undefined });
    try {
        await prewarmSandboxBase(sandbox);
        const { stack, needsNpmInstall } = await writeFilesToSandbox(sandbox, app);
        const { previewUrl } = await startSandboxApp(sandbox, stack, "/home/user/app", { needsNpmInstall });
        return await visit(await browser.newPage({ viewport: { width: 1280, height: 800 } }), previewUrl);
    } finally {
        await browser.close();
        await killE2bSandbox(sandbox.sandboxId).catch(() => false);
    }
}

/** What a visitor would notice: crashes, an empty page, sideways scrolling, missing fonts, dead links. */
export async function findProblems(page: Page, url: string, shot: string): Promise<string[]> {
    const problems = new Set<string>();
    page.on("pageerror", (error) => problems.add(`error: ${error.message.slice(0, 160)}`));
    page.on("response", (res) => {
        if (/fonts\.g(oogleapis|static)\.com/.test(res.url()) && res.status() >= 400) problems.add(`font refused: ${res.url().slice(0, 160)}`);
    });
    fs.mkdirSync(path.dirname(shot), { recursive: true });

    for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
        await page.waitForFunction(() => (document.querySelector("#root")?.textContent ?? "").trim().length > 40, null, { timeout: 20_000 }).catch(() => problems.add(`${width}px: the page stays empty`));
        await page.waitForTimeout(1_200);
        await page.screenshot({ path: `${shot}-${width}.png` });
        const wide = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if ((await wide()) > 1) problems.add(`${width}px: scrolls sideways by ${await wide()}px`);
        const missing = await page.evaluate(async () => {
            await document.fonts.ready;
            const first = (el: Element | null) => (el ? getComputedStyle(el).fontFamily.split(",")[0].replace(/["']/g, "").trim() : "");
            const names = [...new Set([first(document.querySelector("h1, h2")), first(document.body)])];
            const loaded = new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/["']/g, "")));
            return names.filter((name) => name && !/^(system-ui|ui-|-apple|sans-serif|serif)/.test(name) && !loaded.has(name));
        });
        for (const name of missing) problems.add(`${width}px: the font ${name} isn't loaded`);
        if (width > 400) {
            const links = page.locator("header a:visible, nav a:visible, aside a:visible");
            for (let i = 0; i < Math.min(await links.count(), 6); i++) {
                const name = (await links.nth(i).innerText().catch(() => "")).trim();
                await links.nth(i).click({ timeout: 3_000 }).catch(() => problems.add(`the link "${name}" can't be clicked`));
                await page.waitForTimeout(400);
                const text = await page.locator("#root").innerText().catch(() => "");
                if (text.trim().length < 40) problems.add(`"${name}" leads to an empty page`);
                if ((await wide()) > 1) problems.add(`"${name}" scrolls sideways`);
            }
        }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForTimeout(1_200);
    return [...problems];
}

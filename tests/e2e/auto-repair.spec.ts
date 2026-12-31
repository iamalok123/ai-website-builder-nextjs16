import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { signUp } from "./account";
import { query } from "./project";

/** A fresh build that crashes in the preview is repaired once, by itself and for free. */

interface Preview {
    /** What the page in the preview reports when it opens. Null means that it works. */
    error: Record<string, unknown> | null;
    /** How many files were sent to it, so a test can let the repair work. */
    onSync?: () => void;
}

const CRASH = { category: "runtime", crash: true, message: "shop is not defined", file: "src/App.jsx" };

async function withPreview(context: BrowserContext, preview: Preview) {
    await context.route("**/api/sandbox", async (route) => {
        const { action } = route.request().postDataJSON() ?? {};
        if (action === "sync") preview.onSync?.();
        await route.fulfill({ json: { success: true, healthy: true, sandboxId: "sbxtest1", previewUrl: "https://3000-sbxtest1.e2b.app/", isPublic: true } });
    });
    await context.route("https://3000-sbxtest1.e2b.app/**", (route) =>
        route.fulfill({
            contentType: "text/html",
            body: `<h1>preview</h1><script>parent.postMessage(${JSON.stringify(
                preview.error ? { source: "zephyre-preview-error", ...preview.error } : { source: "zephyre-preview-mounted" }
            )}, "*")</script>`,
        })
    );
}

const version = (page: Page, number: number) => page.getByRole("group", { name: `Version ${number}`, exact: true });
const account = async (email: string) =>
    (await query<{ credits: number; runs: string }>(
        `SELECT credits, (SELECT string_agg(action || ':' || status, ' ' ORDER BY "createdAt") FROM "CreditReservation" WHERE "userId" = u.id) AS runs
         FROM "User" u WHERE email = $1`,
        [email]
    ))[0];

async function build(page: Page, prompt: string) {
    const email = await signUp(page);
    await page.goto("/");
    await page.locator("section#hero textarea").first().fill(prompt);
    await page.locator("section#hero").getByRole("button", { name: /^Generate$/i }).click();
    await expect(version(page, 1)).toBeVisible({ timeout: 25_000 });
    return email;
}

test("a crashed build is repaired without a click and without credits", async ({ page, context }) => {
    const preview: Preview = { error: CRASH, onSync: () => (preview.error = null) };
    await withPreview(context, preview);
    const email = await build(page, "A shop NAME=CrashShop");
    await expect(version(page, 2)).toContainText("Fix", { timeout: 25_000 });
    await expect(page.getByText("Fixing a runtime error automatically, for free")).toBeVisible();
    expect(await account(email)).toEqual({ credits: 90, runs: "new_site:captured auto_fix:captured" });
    await expect(page.getByText("shop is not defined")).toHaveCount(1);
});

test("a repair that doesn't help isn't repeated, not even after a reload", async ({ page, context }) => {
    test.setTimeout(60_000);
    await withPreview(context, { error: CRASH });
    const email = await build(page, "A shop NAME=StuckShop");
    await expect(version(page, 2)).toBeVisible({ timeout: 25_000 });
    await page.waitForTimeout(5_000);
    await page.reload();
    await page.waitForTimeout(6_000);
    await expect(version(page, 3)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /fix/i }).first()).toBeVisible();
    expect(await account(email)).toEqual({ credits: 90, runs: "new_site:captured auto_fix:captured" });
});

test("a reload before the repair starts doesn't lose it, and a second tab doesn't double it", async ({ page, context }) => {
    test.setTimeout(60_000);
    await withPreview(context, { error: CRASH });
    const email = await build(page, "A shop NAME=ReloadShop");
    await page.reload();
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(version(page, 2)).toBeVisible({ timeout: 25_000 });
    await page.waitForTimeout(4_000);
    expect((await account(email)).runs).toBe("new_site:captured auto_fix:captured");
});

test("a repair that fails stays quiet and leaves the error to the person", async ({ page, context }) => {
    test.setTimeout(60_000);
    await withPreview(context, { error: { ...CRASH, message: "FAIL is not defined" } });
    const email = await build(page, "A shop NAME=QuietShop");
    await expect.poll(async () => (await account(email)).runs, { timeout: 25_000 }).toBe("new_site:captured auto_fix:released");
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    await expect(page.locator("textarea").first()).toHaveValue("");
    await expect(page.getByRole("button", { name: /fix/i }).first()).toBeVisible();
    await expect(version(page, 2)).toHaveCount(0);
});

test("typing goes on during the repair, and a reload in the middle of it only watches", async ({ page, context }) => {
    test.setTimeout(60_000);
    await withPreview(context, { error: { ...CRASH, message: "shop is not defined PACE=700" } });
    const email = await build(page, "A shop NAME=TypingShop");
    await expect(page.getByText("Fixing a runtime error automatically, for free")).toBeVisible({ timeout: 15_000 });
    await page.locator("textarea").first().fill("my next wish");
    await page.waitForTimeout(1_000);
    await expect(page.locator("textarea").first()).toHaveValue("my next wish");
    await page.reload();
    await expect(version(page, 2)).toBeVisible({ timeout: 25_000 });
    await expect(page.locator("textarea").first()).toHaveValue("");
    await page.waitForTimeout(4_000);
    expect((await account(email)).runs).toBe("new_site:captured auto_fix:captured");
});

test("clicking the button before the repair starts doesn't cost anything either", async ({ page, context }) => {
    await withPreview(context, { error: CRASH });
    const email = await build(page, "A shop NAME=ClickShop");
    await page.getByRole("button", { name: "Fix it" }).click();
    await expect(version(page, 2)).toBeVisible({ timeout: 25_000 });
    expect(await account(email)).toEqual({ credits: 90, runs: "new_site:captured auto_fix:captured" });
});

test("a click that can't be free any more says so, and the next one is an ordinary fix", async ({ page, context }) => {
    await withPreview(context, { error: CRASH });
    await context.route("**/api/gen-ai-code", (route) =>
        route.request().postDataJSON().automatic
            ? route.fulfill({ status: 409, json: { code: "NO_AUTO_FIX", message: "This build was already repaired once. Click Fix it to try again." } })
            : route.continue()
    );
    const email = await build(page, "A shop NAME=UsedShop");
    await page.getByRole("button", { name: "Fix it" }).click();
    await expect(page.getByText("This build was already repaired once")).toBeVisible();
    await page.getByRole("button", { name: "Fix it" }).click();
    await expect(version(page, 2)).toBeVisible({ timeout: 25_000 });
    expect(await account(email)).toEqual({ credits: 88, runs: "new_site:captured fix:captured" });
});

test("an error on a page that works doesn't start anything", async ({ page, context }) => {
    test.setTimeout(60_000);
    await withPreview(context, { error: { category: "runtime", message: "Failed to load asset or script: a.png" } });
    const email = await build(page, "A shop NAME=FineShop");
    await page.waitForTimeout(6_000);
    expect((await account(email)).runs).toBe("new_site:captured");
});

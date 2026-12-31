import { randomUUID } from "crypto";
import { gzipSync } from "zlib";
import { expect, test, type Page } from "@playwright/test";
import { signUp } from "./account";
import { query, stored, type } from "./project";

/** Versions in the chat: looking at one, going back to one, and what happens around that. */

const app = (text: string) => ({ title: "Shop", dependencies: { react: "^19.0.0" }, files: { "/src/App.jsx": { code: `// ${text}\n` } } });

/** A project with one version for each text. */
async function projectWith(page: Page, texts: string[], email?: string) {
    email ??= await signUp(page);
    const id = randomUUID();
    const chat = texts.flatMap((text) => [
        { role: "user", content: `ask ${text}` },
        { role: "assistant", content: `reply ${text}` },
    ]);
    await query(
        `INSERT INTO "Workspace" (id, "userId", title, messages, "messageCount", version, "fileData", "updatedAt")
         SELECT $1, id, 'Shop', $3, $4, $5, $6, now() FROM "User" WHERE email = $2`,
        [id, email, JSON.stringify(chat), chat.length, texts.length, JSON.stringify(app(texts.at(-1)!))]
    );
    for (const [seq, message] of chat.entries()) {
        await query(`INSERT INTO "WorkspaceMessage" (id, "workspaceId", seq, role, content) VALUES ($1, $2, $3, $4, $5)`, [
            randomUUID(), id, seq, message.role, message.content,
        ]);
    }
    for (const [i, text] of texts.entries()) {
        await query(`INSERT INTO "WorkspaceSnapshot" (id, "workspaceId", number, version, "fileDataGzip") VALUES ($1, $2, $3, $3, $4)`, [
            randomUUID(), id, i + 1, gzipSync(JSON.stringify(app(text))),
        ]);
    }
    return id;
}

const row = (page: Page, number: number) => page.getByRole("group", { name: `Version ${number}`, exact: true });
const editor = (page: Page) => page.locator(".cm-content");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const confirm = (page: Page, name: string) => page.getByRole("alertdialog").getByRole("button", { name, exact: true }).click();
const ask = async (page: Page, text: string) => {
    await page.locator("textarea").first().fill(text);
    await page.locator("textarea").first().press("Enter");
};

test.beforeEach(({ page }) => page.context().route("**/api/sandbox", (route) => route.fulfill({ status: 503, json: { error: "off in this test" } })));

test("every build adds a version, a failed one doesn't, and after going back the numbers go on from there", async ({ page }) => {
    test.setTimeout(90_000);
    await signUp(page);
    await page.goto("/");
    await page.locator("section#hero textarea").first().fill("A shop NAME=FirstShop");
    await page.locator("section#hero").getByRole("button", { name: /^Generate$/i }).click();
    await expect(row(page, 1)).toContainText("First version", { timeout: 25_000 });
    await expect(row(page, 1)).toContainText("Current");

    await ask(page, "Change it NAME=SecondShop");
    await expect(row(page, 2)).toContainText("Change", { timeout: 25_000 });
    await expect(row(page, 1)).not.toContainText("Current");

    await ask(page, "FAIL NAME=Broken");
    await expect(page.locator("textarea").first()).toHaveValue(/FAIL/, { timeout: 25_000 });
    await expect(row(page, 3)).toHaveCount(0);

    await button(page, "Go to V1").click();
    await expect(page.getByRole("alertdialog")).toContainText("V2 will be deleted");
    await confirm(page, "Go to V1");
    await expect(row(page, 2)).toHaveCount(0);
    await expect(page.getByText("Built SecondShop.")).toHaveCount(0);
    await expect(row(page, 1)).toContainText("Current");

    await ask(page, "Something else NAME=ThirdShop");
    await expect(row(page, 2)).toContainText("Current", { timeout: 25_000 });
    await page.reload();
    await expect(page.getByText("Built ThirdShop.")).toBeVisible();
    await expect(page.getByText("Built SecondShop.")).toHaveCount(0);
    await expect(row(page, 2)).toContainText("Current");
});

test("an older version can be looked at but not changed, and the project stays as it is", async ({ page }) => {
    const id = await projectWith(page, ["one", "two", "three"]);
    await page.goto(`/workspace?id=${id}`);
    await button(page, "View V1 code").click();
    await expect(editor(page)).toContainText("// one");
    await expect(row(page, 1)).toContainText("Viewing");
    await expect(page.getByText("Viewing V1, read only")).toBeVisible();
    await editor(page).click();
    await page.keyboard.type("typed");
    await expect(editor(page)).not.toContainText("typed");
    await page.waitForTimeout(3500);
    expect(await stored(id)).toEqual({ version: 3, code: "// three\n" });

    await button(page, "View V2 code").click();
    await expect(editor(page)).toContainText("// two");
    await button(page, "Back to V3").click();
    await expect(editor(page)).toContainText("// three");
    await expect(page.getByText("Viewing V")).toHaveCount(0);
    await type(page, "// by hand");
    await expect.poll(async () => (await stored(id)).code).toContain("// by hand");
});

test("a message sent while looking at an old version changes the newest one", async ({ page }) => {
    const id = await projectWith(page, ["one", "two"]);
    await page.goto(`/workspace?id=${id}`);
    await button(page, "View V1 code").click();
    await expect(page.getByText("New changes build on V2.")).toBeVisible();
    await ask(page, "Change it NAME=NextShop PACE=200");
    await expect(page.getByText("Viewing V")).toHaveCount(0);
    await expect(row(page, 3)).toContainText("Current", { timeout: 25_000 });
    // Nothing can be deleted from under a running build, so this was only possible again afterwards.
    await expect(button(page, "Go to V1")).toBeEnabled();
});

test("going back from the old version on screen, also after a reload", async ({ page }) => {
    const id = await projectWith(page, ["one", "two", "three"]);
    await page.goto(`/workspace?id=${id}`);
    await button(page, "View V2 code").click();
    await page.getByRole("status").getByRole("button", { name: "Go to V2" }).click();
    await confirm(page, "Cancel");
    expect((await stored(id)).version).toBe(3);
    await page.getByRole("status").getByRole("button", { name: "Go to V2" }).click();
    await confirm(page, "Go to V2");
    await expect(row(page, 3)).toHaveCount(0);
    await expect(row(page, 2)).toContainText("Current");
    expect(await stored(id)).toEqual({ version: 4, code: "// two\n" });
    await page.reload();
    await expect(row(page, 2)).toContainText("Current");
    await expect(page.getByText("reply three")).toHaveCount(0);
});

test("edits by hand are marked and can be undone", async ({ page }) => {
    const id = await projectWith(page, ["one", "two"]);
    await page.goto(`/workspace?id=${id}`);
    await page.getByRole("tab", { name: /code/i }).click();
    await expect(button(page, "Undo hand edits")).toHaveCount(0);
    await type(page, "// oops");
    await expect(row(page, 2)).toContainText("edited");
    await expect.poll(async () => (await stored(id)).code).toContain("// oops");
    await page.reload();
    await expect(row(page, 2)).toContainText("edited");
    await button(page, "Undo hand edits").click();
    await confirm(page, "Undo edits");
    await expect(row(page, 2)).not.toContainText("edited");
    expect((await stored(id)).code).toBe("// two\n");
});

test("two tabs: one that shows an older state can neither delete nor build", async ({ page, context }) => {
    const id = await projectWith(page, ["one", "two", "three"]);
    await page.goto(`/workspace?id=${id}`);
    const second = await context.newPage();
    await second.goto(`/workspace?id=${id}`);
    await button(page, "Go to V1").click();
    await confirm(page, "Go to V1");
    await expect(row(page, 2)).toHaveCount(0);

    await ask(second, "Change it NAME=Stale");
    await expect(second.getByText(/changed in another tab/).first()).toBeVisible();
    await expect(second.locator("textarea").first()).toHaveValue("Change it NAME=Stale");
    await button(second, "Go to V2").click();
    await confirm(second, "Go to V2");
    await expect(second.getByRole("button", { name: "Reload" }).first()).toBeVisible();
    expect(await stored(id)).toEqual({ version: 4, code: "// one\n" });
    const [{ credits }] = await query<{ credits: number }>(`SELECT credits FROM "User" u JOIN "Workspace" w ON w."userId" = u.id WHERE w.id = $1`, [id]);
    expect(credits).toBe(100);
});

test("the answer gets lost on the way: the page shows what really happened", async ({ page }) => {
    const id = await projectWith(page, ["one", "two"]);
    await page.goto(`/workspace?id=${id}`);
    await page.route("**/workspace?id=*", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.fetch();
        await route.abort();
    });
    await button(page, "Go to V1").click();
    await confirm(page, "Go to V1");
    await expect(page.getByText("This is your project as it is saved now.")).toBeVisible({ timeout: 10_000 });
    await expect(row(page, 2)).toHaveCount(0);
    expect((await stored(id)).code).toBe("// one\n");
});

test("versions the plan no longer keeps say so and offer nothing", async ({ page }) => {
    const id = await projectWith(page, ["1", "2", "3", "4", "5", "6", "7"]);
    await page.goto(`/workspace?id=${id}`);
    await expect(row(page, 2)).toContainText("No longer saved");
    await expect(row(page, 2).getByRole("button")).toHaveCount(0);
    await expect(row(page, 3).getByRole("button")).toHaveCount(3);
});

test("on a phone: look at a version, come back to the chat, go back", async ({ page }) => {
    const id = await projectWith(page, ["one", "two"]);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`/workspace?id=${id}`);
    await button(page, "View V1 code").click();
    await expect(editor(page)).toContainText("// one");
    await expect(page.getByText("Viewing V1, read only")).toBeVisible();
    await button(page, "Back to chat").click();
    await expect(button(page, "Back to V2")).toBeInViewport({ ratio: 1 });
    await row(page, 1).getByRole("button", { name: "Go to V1" }).click();
    await confirm(page, "Go to V1");
    await expect(row(page, 2)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("the time of a running build goes on after a refresh", async ({ page, context }) => {
    test.setTimeout(60_000);
    const id = await projectWith(page, ["one"]);
    await page.goto(`/workspace?id=${id}`);
    const seconds = async (of: Page) =>
        parseInt((await of.locator("[data-slot=live-run] .tabular-nums").first().textContent({ timeout: 10_000 }))!, 10);
    await ask(page, "Change it NAME=SlowShop PACE=1500");
    await expect.poll(() => seconds(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(5);
    await page.reload();
    expect(await seconds(page)).toBeGreaterThanOrEqual(5);
    const second = await context.newPage();
    await second.goto(`/workspace?id=${id}`);
    const [a, b] = await Promise.all([seconds(page), seconds(second)]);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    await expect(row(page, 2)).toContainText("Current", { timeout: 25_000 });
});

test("the preview shows the version that is open, and typing never leaks into another one", async ({ page }) => {
    const id = await projectWith(page, ["one", "two", "three"]);
    // Stands in for the preview computer: it keeps the files it was sent, a little late each time.
    let shown = "";
    await page.route("**/api/sandbox", async (route) => {
        const body = route.request().postDataJSON() as { action?: string; changedFiles?: Record<string, { code: string }>; fileData?: { files: Record<string, { code: string }> } };
        const files = body.changedFiles ?? body.fileData?.files;
        await page.waitForTimeout(150);
        shown = files?.["/src/App.jsx"]?.code ?? shown;
        await route.fulfill({ json: { success: true, sandboxId: "versionbox1", previewUrl: "/api/sandbox/proxy/versionbox1/", restarted: false, healthy: true } });
    });
    await page.route("**/api/sandbox/proxy/versionbox1/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>App</h1>" }));
    await page.goto(`/workspace?id=${id}`);
    await expect.poll(() => shown).toBe("// three\n");
    await button(page, "Preview V1").click();
    await expect.poll(() => shown).toBe("// one\n");
    await button(page, "Preview V2").click();
    await expect.poll(() => shown).toBe("// two\n");
    await button(page, "Back to V3").click();
    await expect.poll(() => shown).toBe("// three\n");

    await page.getByRole("tab", { name: /code/i }).click();
    await type(page, "// by hand");
    await button(page, "Preview V1").click();
    await expect.poll(() => shown).toBe("// one\n");
    await page.waitForTimeout(2500);
    expect(shown).toBe("// one\n");
    await button(page, "Back to V3").click();
    await expect.poll(() => shown).toContain("// by hand");
    expect((await stored(id)).code).toContain("// by hand");
});

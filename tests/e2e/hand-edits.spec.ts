import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { signUp } from "./account";
import { APP, newProject, openCode, query, stored, type } from "./project";

test("typed code is saved, also when the person leaves at once", async ({ page }) => {
    const id = await newProject(page);
    await openCode(page, id);
    await type(page, "// first");
    await expect.poll(async () => (await stored(id)).code, { timeout: 10_000 }).toContain("// first");

    await type(page, "// leaving now");
    await page.getByRole("button", { name: "Hand", exact: true }).click();
    await page.getByRole("menuitem", { name: "Your projects" }).click();
    await expect(page).toHaveURL(/\/projects$/);
    await expect.poll(async () => (await stored(id)).code, { timeout: 10_000 }).toContain("// leaving now");
});

test("closing the tab with unsaved code asks first, and saves", async ({ page }) => {
    const id = await newProject(page);
    await openCode(page, id);
    const asked: string[] = [];
    page.on("dialog", (dialog) => {
        asked.push(dialog.type());
        return dialog.dismiss();
    });
    await type(page, "// closing");
    await page.close({ runBeforeUnload: true });
    await expect.poll(() => asked).toEqual(["beforeunload"]);
    await expect.poll(async () => (await stored(id)).code, { timeout: 10_000 }).toContain("// closing");
});

test("offline: the person is told, and the edit is saved when the connection is back", async ({ page }) => {
    const id = await newProject(page);
    await openCode(page, id);
    let offline = true;
    await page.route("**/workspace?id=*", (route) => (offline && route.request().method() === "POST" ? route.abort() : route.fallback()));
    await type(page, "// written offline");
    await expect(page.getByText("Your last edit isn't saved yet.")).toBeVisible({ timeout: 10_000 });
    expect((await stored(id)).code).toBe(APP);

    // A build now would work on the old code and still cost credits.
    let builds = 0;
    await page.route("**/api/gen-ai-code", (route) => (builds++, route.abort()));
    const box = page.locator("textarea").first();
    await box.fill("Make it blue");
    await box.press("Enter");
    await page.waitForTimeout(1500);
    expect(builds).toBe(0);

    offline = false;
    await expect.poll(async () => (await stored(id)).code, { timeout: 25_000 }).toContain("// written offline");
    await expect(page.getByText("Your last edit isn't saved yet.")).toBeHidden();
});

test("two tabs: the older one is told and never overwrites the newer code", async ({ page, context }) => {
    const id = await newProject(page);
    await openCode(page, id);
    const second = await context.newPage();
    await openCode(second, id);

    await type(page, "// from tab one");
    await expect.poll(async () => (await stored(id)).code, { timeout: 10_000 }).toContain("// from tab one");
    await type(second, "// from tab two");
    await expect(second.getByText("This project was changed in another tab")).toBeVisible({ timeout: 10_000 });
    expect((await stored(id)).code).not.toContain("// from tab two");

    second.on("dialog", (dialog) => dialog.accept());
    await second.getByRole("button", { name: "Reload" }).click();
    await second.getByRole("tab", { name: /code/i }).click();
    await expect(second.locator(".cm-content")).toContainText("// from tab one");
});

test("someone else's project can't be opened, read or built on", async ({ page, browser }) => {
    const id = await newProject(page);
    const other = await browser.newPage({ extraHTTPHeaders: { "x-forwarded-for": "10.200.1.7" } });
    const stranger = await signUp(other);
    await other.goto(`/workspace?id=${id}`);
    await expect(other).toHaveURL(/\/projects$/);

    const post = (path: string, data: object) => other.request.post(path, { data });
    expect((await other.request.get(`/api/workspace/${id}`)).status()).toBe(404);
    expect((await post("/api/gen-ai-code", { workspaceId: id, requestId: randomUUID(), message: { role: "user", content: "hi" } })).status()).toBe(404);
    for (const [path, data] of [
        ["/api/improve", { workspaceId: id, requestId: randomUUID(), userRequest: "improve" }],
        ["/api/sandbox", { action: "start", workspaceId: id, fileData: { files: { "/src/App.jsx": { code: APP } }, dependencies: {} } }],
        ["/api/visual-audit", { workspaceId: id, sandboxId: "made-up" }],
        ["/api/research", { workspaceId: id, topic: "anything" }],
    ] as const) {
        const status = (await post(path, data)).status();
        expect([400, 403, 404], `${path} answered ${status}`).toContain(status);
    }
    expect((await other.request.get(`/api/workspace/${id}/versions/1`)).status()).toBe(404);
    expect(await stored(id)).toEqual({ version: 1, code: APP });
    const accounts = await query<{ credits: number }>(
        `SELECT credits FROM "User" WHERE email = $1 OR id = (SELECT "userId" FROM "Workspace" WHERE id = $2)`,
        [stranger, id]
    );
    expect(accounts).toEqual([{ credits: 100 }, { credits: 100 }]);
    await other.close();
});

test("a new project: saving an edit doesn't throw away the message being typed", async ({ page }) => {
    test.setTimeout(60_000);
    await page.context().route("**/api/sandbox", (route) => route.fulfill({ status: 503, json: { error: "off in this test" } }));
    await signUp(page);
    await page.goto("/");
    await page.locator("section#hero textarea").first().fill("A shop NAME=TypingShop");
    await page.locator("section#hero").getByRole("button", { name: /^Generate$/i }).click();
    await expect(page.getByText("Built TypingShop.")).toBeVisible({ timeout: 25_000 });
    await page.getByRole("tab", { name: /code/i }).click();
    // The editor first replays the new code, and can be typed in after that.
    await expect(async () => {
        await type(page, "// by hand");
        await expect(page.getByRole("group", { name: "Version 1" })).toContainText("edited", { timeout: 500 });
    }).toPass({ timeout: 20_000 });
    await page.locator("textarea").first().fill("Now add a");
    const id = new URL(page.url()).searchParams.get("id")!;
    await expect.poll(async () => (await stored(id)).code, { timeout: 10_000 }).toContain("// by hand");
    await page.waitForTimeout(1000);
    await expect(page.locator("textarea").first()).toHaveValue("Now add a");
    await expect(page.locator(".cm-content")).toContainText("// by hand");

    // Another project from here does start with an empty page.
    await page.goto("/workspace");
    await expect(page.getByText("What should we build?")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(id));
    await expect(page.getByText("Built TypingShop.")).toBeVisible();
});

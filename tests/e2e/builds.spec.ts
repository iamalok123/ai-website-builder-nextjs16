import { randomUUID } from "crypto";
import { expect, test, type Page } from "@playwright/test";
import { signUp } from "./account";
import { openCable } from "./cable";
import { newProject, query } from "./project";

/** Real builds on the real server. Only the model is a stand-in (see fake-gemini.mjs). */

const FAKE_GEMINI = `http://127.0.0.1:${process.env.FAKE_GEMINI_PORT || 3098}`;
const newName = () => `App${randomUUID().slice(0, 8)}`;
const timesBuilt = async (name: string) => ((await (await fetch(FAKE_GEMINI)).json()) as Record<string, number>)[name] ?? 0;

const account = async (email: string) => {
    const [row] = await query<{ credits: number; projects: number }>(
        `SELECT credits, (SELECT count(*)::int FROM "Workspace" w WHERE w."userId" = u.id) AS projects FROM "User" u WHERE email = $1`,
        [email]
    );
    return row;
};

test.setTimeout(60_000);
test.beforeEach(({ page }) => noPreview(page));
const noPreview = (page: Page) =>
    page.context().route("**/api/sandbox", (route) => route.fulfill({ status: 503, json: { error: "off in this test" } }));

async function startFromHome(page: Page, prompt: string) {
    await page.goto("/");
    await page.locator("section#hero textarea").first().fill(prompt);
    await page.locator("section#hero").getByRole("button", { name: /^Generate$/i }).click();
}

async function ask(page: Page, text: string) {
    const box = page.locator("textarea").first();
    await box.fill(text);
    await box.press("Enter");
}

const midBuild = (page: Page) => expect(page.getByText(/Part1\.jsx/).first()).toBeAttached({ timeout: 25_000 });
const finished = (page: Page, name: string) => expect(page.getByText(`Built ${name}.`)).toBeVisible({ timeout: 30_000 });

test("refreshing during a first build: it goes on, is saved once and paid once", async ({ page }) => {
    const email = await signUp(page);
    const name = newName();
    await startFromHome(page, `A shop NAME=${name} PACE=700`);
    await midBuild(page);
    await page.reload();
    await expect(page.getByText(`NAME=${name}`).first()).toBeVisible();
    await midBuild(page);
    await page.reload();
    await finished(page, name);
    expect(await timesBuilt(name)).toBe(1);
    expect(await account(email)).toEqual({ credits: 90, projects: 1 });
});

test("refreshing right after pressing Generate does not start a second build", async ({ page }) => {
    const email = await signUp(page);
    const name = newName();
    const sent = page.waitForRequest("**/api/gen-ai-code");
    await startFromHome(page, `A shop NAME=${name} PACE=300`);
    await sent;
    await page.reload();
    await finished(page, name);
    expect(await timesBuilt(name)).toBe(1);
    expect(await account(email)).toEqual({ credits: 90, projects: 1 });
});

test("closing the tab during a change: the result is there on return", async ({ page, context }) => {
    const email = await signUp(page);
    const id = await newProject(page, email);
    const name = newName();
    await page.goto(`/workspace?id=${id}`);
    await ask(page, `Change it NAME=${name} PACE=400`);
    await midBuild(page);
    await page.close();
    await expect.poll(async () => (await account(email)).credits, { timeout: 20_000 }).toBe(96);

    const later = await context.newPage();
    await later.goto(`/workspace?id=${id}`);
    await finished(later, name);
});

test("refreshing during a change shows the message again and the build going on", async ({ page }) => {
    const email = await signUp(page);
    const id = await newProject(page, email);
    const name = newName();
    await page.goto(`/workspace?id=${id}`);
    await ask(page, `Change it NAME=${name} PACE=600`);
    await midBuild(page);
    await page.reload();
    await expect(page.getByText(`Change it NAME=${name}`)).toBeVisible({ timeout: 5_000 });
    await midBuild(page);
    await finished(page, name);
    await expect(page.getByText(`Change it NAME=${name}`)).toHaveCount(1);
    expect((await account(email)).credits).toBe(96);
});

test("the connection drops again and again during a first build", async ({ browser, baseURL }) => {
    const cable = await openCable();
    const context = await browser.newContext({ baseURL, proxy: cable.proxy, extraHTTPHeaders: { "x-forwarded-for": "10.200.1.11" } });
    const page = await context.newPage();
    try {
        await noPreview(page);
        const email = await signUp(page);
        const name = newName();
        await startFromHome(page, `A shop NAME=${name} PACE=1500`);
        await midBuild(page);
        for (let i = 0; i < 2; i++) {
            cable.cut();
            await expect(page.getByText(/Connection lost/).first()).toBeAttached({ timeout: 5_000 });
            await page.waitForTimeout(1_500);
            cable.mend();
            await expect(page.getByText(/Connected again/)).toHaveCount(i + 1, { timeout: 15_000 });
        }
        await finished(page, name);
        expect(await timesBuilt(name)).toBe(1);
        expect(await account(email)).toEqual({ credits: 90, projects: 1 });
    } finally {
        await context.close();
        cable.close();
    }
});

test("offline until long after the build has finished: the saved result appears", async ({ browser, baseURL }) => {
    const cable = await openCable();
    const context = await browser.newContext({ baseURL, proxy: cable.proxy, extraHTTPHeaders: { "x-forwarded-for": "10.200.1.12" } });
    const page = await context.newPage();
    try {
        await noPreview(page);
        const email = await signUp(page);
        const name = newName();
        await startFromHome(page, `A shop NAME=${name} PACE=400`);
        await midBuild(page);
        cable.cut();
        await expect.poll(async () => (await query<{ n: number }>(`SELECT count(*)::int AS n FROM "Workspace" w JOIN "User" u ON u.id = w."userId" WHERE u.email = $1 AND w."fileData" IS NOT NULL`, [email]))[0].n, { timeout: 15_000 }).toBe(1);
        cable.mend();
        await finished(page, name);
        expect(await account(email)).toEqual({ credits: 90, projects: 1 });
    } finally {
        await context.close();
        cable.close();
    }
});

test("the request never arrives: it is sent again, once", async ({ page }) => {
    const email = await signUp(page);
    const name = newName();
    let failures = 2;
    await page.route("**/api/gen-ai-code", (route) => (failures-- > 0 ? route.abort("connectionreset") : route.fallback()));
    await startFromHome(page, `A shop NAME=${name}`);
    await finished(page, name);
    expect(await timesBuilt(name)).toBe(1);
    expect(await account(email)).toEqual({ credits: 90, projects: 1 });
});

test("Stop ends the build on the server and returns the credits", async ({ page }) => {
    const email = await signUp(page);
    const id = await newProject(page, email);
    const name = newName();
    await page.goto(`/workspace?id=${id}`);
    await ask(page, `Change it NAME=${name} PACE=800`);
    await midBuild(page);
    await page.reload();
    await midBuild(page);
    await page.getByRole("button", { name: /stop/i }).first().click();
    await expect.poll(async () => (await account(email)).credits, { timeout: 8_000 }).toBe(100);
    await page.reload();
    await expect(page.getByText(`Built ${name}.`)).toBeHidden();
    const [row] = await query<{ activeRequestId: string | null }>(`SELECT "activeRequestId" FROM "Workspace" WHERE id = $1`, [id]);
    expect(row.activeRequestId).toBeNull();
});

test("two tabs show the same build", async ({ page, context }) => {
    const email = await signUp(page);
    const name = newName();
    await startFromHome(page, `A shop NAME=${name} PACE=800`);
    await midBuild(page);
    await expect(page).toHaveURL(/\/workspace\?id=/);
    const second = await context.newPage();
    await second.goto(page.url());
    await Promise.all([finished(page, name), finished(second, name)]);
    expect(await account(email)).toEqual({ credits: 90, projects: 1 });
});

test("a build that fails after a refresh gives the message and the credits back", async ({ page }) => {
    const email = await signUp(page);
    const id = await newProject(page, email);
    const name = newName();
    await page.goto(`/workspace?id=${id}`);
    await ask(page, `Change it NAME=${name} PACE=2000 FAIL`);
    await expect.poll(() => timesBuilt(name)).toBe(1);
    await page.reload();
    await expect(page.getByText(`Change it NAME=${name}`).first()).toBeVisible();
    await expect(page.locator("textarea").first()).toHaveValue(new RegExp(name), { timeout: 40_000 });
    await expect.poll(async () => (await account(email)).credits).toBe(100);
});

test("refreshing during Polish keeps it going", async ({ page }) => {
    const email = await signUp(page);
    await query(`UPDATE "User" SET plan = 'pro' WHERE email = $1`, [email]);
    const id = await newProject(page, email);
    const name = newName();
    await page.goto(`/workspace?id=${id}`);
    await page.evaluate(
        ([workspaceId, userRequest, requestId]) => {
            void fetch("/api/improve", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ workspaceId, userRequest, requestId }),
            });
        },
        [id, `Polish it NAME=${name} PACE=700`, randomUUID()]
    );
    await expect
        .poll(async () => (await query<{ a: string }>(`SELECT "activeRequestId" AS a FROM "Workspace" WHERE id = $1`, [id]))[0].a)
        .toMatch(/^pending:/);
    await page.reload();
    await expect(page.getByText(`Polished ${name}.`)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(`Polish it NAME=${name}`)).toHaveCount(1);
});

test("a build can't be watched or stopped by someone else", async ({ page, browser }) => {
    const email = await signUp(page);
    const id = await newProject(page, email);
    const requestId = randomUUID();
    const name = newName();
    await page.evaluate(
        ([workspaceId, content, runId]) => {
            void fetch("/api/gen-ai-code", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ workspaceId, requestId: runId, message: { role: "user", content } }),
            });
        },
        [id, `Change it NAME=${name} PACE=500`, requestId]
    );
    await expect.poll(() => timesBuilt(name)).toBe(1);

    const other = await browser.newPage({ extraHTTPHeaders: { "x-forwarded-for": "10.200.1.9" } });
    expect((await other.request.get(`/api/runs/${requestId}`)).status()).toBe(401);
    await signUp(other);
    expect((await other.request.get(`/api/runs/${requestId}`)).status()).toBe(404);
    await other.request.delete(`/api/runs/${requestId}`);
    await other.close();
    await page.goto(`/workspace?id=${id}`);
    await finished(page, name);
});

test("a stopped build doesn't leave its attachments in the database", async ({ page }) => {
    const email = await signUp(page);
    // Pictures need a paid plan.
    await query(`UPDATE "User" SET plan = 'pro' WHERE email = $1`, [email]);
    const image = "A".repeat(3_000_000);
    const answer = await page.request.post("/api/gen-ai-code", {
        data: {
            workspaceId: null,
            requestId: newName(),
            messages: [{ role: "user", content: "A shop PACE=5 FAIL", attachedFiles: [{ name: "a.png", type: "image/png", size: 2_200_000, base64: image }] }],
        },
    });
    expect(answer.status()).toBe(200);
    const [kept] = await query<{ size: number }>(
        `SELECT coalesce(max(length(w.messages::text)), 0)::int AS size FROM "Workspace" w JOIN "User" u ON u.id = w."userId" WHERE u.email = $1`,
        [email]
    );
    expect(kept.size).toBeGreaterThan(50);
    expect(kept.size).toBeLessThan(10_000);
});

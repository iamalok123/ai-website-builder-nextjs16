import { randomUUID } from "crypto";
import { gzipSync } from "zlib";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { signUp } from "./account";

const APP = "export default function App() {\n  return <h1>Start</h1>;\n}\n";

/** Straight to the test database, to create a finished project and to see what was really stored. */
async function query<T>(sql: string, values: unknown[]): Promise<T[]> {
    const client = new Client({ connectionString: process.env.E2E_DATABASE_URL });
    await client.connect();
    try {
        return (await client.query(sql, values)).rows as T[];
    } finally {
        await client.end();
    }
}

async function newProject(page: Page): Promise<string> {
    const email = await signUp(page);
    const id = randomUUID();
    const fileData = { title: "Hand", dependencies: { react: "^19.0.0" }, files: { "/src/App.jsx": { code: APP } } };
    await query(
        `INSERT INTO "Workspace" (id, "userId", title, messages, "fileData", "updatedAt")
         SELECT $1, id, 'Hand', '[{"role":"user","content":"hello"},{"role":"assistant","content":"done"}]', $3, now() FROM "User" WHERE email = $2`,
        [id, email, JSON.stringify(fileData)]
    );
    return id;
}

const stored = async (id: string) => {
    const [row] = await query<{ version: number; code: string }>(
        `SELECT version, "fileData"->'files'->'/src/App.jsx'->>'code' AS code FROM "Workspace" WHERE id = $1`,
        [id]
    );
    return row;
};

async function openCode(page: Page, id: string) {
    // No sandbox: these tests are about the code, not the preview.
    await page.route("**/api/sandbox", (route) => route.fulfill({ status: 503, json: { error: "off in this test" } }));
    await page.goto(`/workspace?id=${id}`);
    await page.getByRole("tab", { name: /code/i }).click();
    await expect(page.locator(".cm-content")).toContainText("Start");
}

async function type(page: Page, text: string) {
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(text);
}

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

test("restoring an old version from the menu keeps the code just typed", async ({ page }) => {
    const id = await newProject(page);
    const first = { title: "Hand", dependencies: { react: "^19.0.0" }, files: { "/src/App.jsx": { code: APP } } };
    await query(
        `INSERT INTO "WorkspaceSnapshot" (id, "workspaceId", version, source, summary, "fileDataGzip") VALUES ($1, $2, 1, 'generate', 'First build', $3)`,
        [randomUUID(), id, gzipSync(JSON.stringify(first))]
    );
    await openCode(page, id);
    await type(page, "// typed by hand");

    // At once, before the automatic save.
    const restore = async (label: string) => {
        await page.getByRole("button", { name: "History" }).click();
        await page.getByRole("menuitem").filter({ hasText: label }).click();
    };
    await restore("First build");
    await expect.poll(() => stored(id)).toEqual({ version: 3, code: APP });
    await expect(page.locator(".cm-content")).not.toContainText("typed by hand");

    await restore("Your project before the next change");
    await expect.poll(async () => (await stored(id)).version).toBe(4);
    expect((await stored(id)).code).toContain("// typed by hand");
    await expect(page.locator(".cm-content")).toContainText("// typed by hand");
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
    expect(await stored(id)).toEqual({ version: 1, code: APP });
    const accounts = await query<{ credits: number }>(
        `SELECT credits FROM "User" WHERE email = $1 OR id = (SELECT "userId" FROM "Workspace" WHERE id = $2)`,
        [stranger, id]
    );
    expect(accounts).toEqual([{ credits: 100 }, { credits: 100 }]);
    await other.close();
});

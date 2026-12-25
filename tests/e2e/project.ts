import { randomUUID } from "crypto";
import { expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { signUp } from "./account";

export const APP = "export default function App() {\n  return <h1>Start</h1>;\n}\n";

/** Straight to the test database, to create a finished project and to see what was really stored. */
export async function query<T>(sql: string, values: unknown[]): Promise<T[]> {
    const client = new Client({ connectionString: process.env.E2E_DATABASE_URL });
    await client.connect();
    try {
        return (await client.query(sql, values)).rows as T[];
    } finally {
        await client.end();
    }
}

export async function newProject(page: Page, email?: string): Promise<string> {
    email ??= await signUp(page);
    const id = randomUUID();
    const fileData = { title: "Hand", dependencies: { react: "^19.0.0" }, files: { "/src/App.jsx": { code: APP } } };
    await query(
        `INSERT INTO "Workspace" (id, "userId", title, messages, "fileData", "updatedAt")
         SELECT $1, id, 'Hand', '[{"role":"user","content":"hello"},{"role":"assistant","content":"done"}]', $3, now() FROM "User" WHERE email = $2`,
        [id, email, JSON.stringify(fileData)]
    );
    return id;
}

export const stored = async (id: string) => {
    const [row] = await query<{ version: number; code: string }>(
        `SELECT version, "fileData"->'files'->'/src/App.jsx'->>'code' AS code FROM "Workspace" WHERE id = $1`,
        [id]
    );
    return row;
};

export async function openCode(page: Page, id: string) {
    // No sandbox: these tests are about the code, not the preview.
    await page.route("**/api/sandbox", (route) => route.fulfill({ status: 503, json: { error: "off in this test" } }));
    await page.goto(`/workspace?id=${id}`);
    await page.getByRole("tab", { name: /code/i }).click();
    await expect(page.locator(".cm-content")).toContainText("Start");
}

export async function type(page: Page, text: string) {
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(text);
}

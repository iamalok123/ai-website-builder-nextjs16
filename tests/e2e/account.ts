import fs from "node:fs";
import { expect, type Page } from "@playwright/test";
import { ACCOUNTS_INBOX } from "../../playwright.config";

export const PASSWORD = "a long test password";

/** Email goes to a local file, and nothing reaches Google or Stripe. */
async function confirmLink(email: string): Promise<string> {
    let url = "";
    await expect
        .poll(() => {
            const lines = fs.existsSync(ACCOUNTS_INBOX) ? fs.readFileSync(ACCOUNTS_INBOX, "utf8").trim().split("\n") : [];
            url = lines.filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.to === email)?.url ?? "";
            return url;
        })
        .not.toBe("");
    return url;
}

/** Creates an account through the real sign-up window and confirms its email. Ends signed in. */
export async function signUp(page: Page): Promise<string> {
    const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
    await page.goto("/");
    await page.getByRole("button", { name: "Start free" }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await dialog.getByLabel("Name").fill("E2E Person");
    await dialog.getByLabel("Email").fill(email);
    await dialog.getByLabel("Password").fill(PASSWORD);
    await dialog.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Check your email")).toBeVisible();
    await page.goto(await confirmLink(email));
    await expect(page.getByText("100 / 100 credits").first()).toBeVisible();
    return email;
}

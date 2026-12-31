import { expect, type Page } from "@playwright/test";

export const PASSWORD = "a long test password";

/** Creates an account through the real sign-up window. Ends signed in. */
export async function signUp(page: Page): Promise<string> {
    const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
    // Sign-ups are limited per address, and there are more tests than one address may have accounts.
    const address = Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 250)).join(".");
    await page.context().setExtraHTTPHeaders({ "x-forwarded-for": address });
    await page.goto("/");
    await page.getByRole("button", { name: "Start free" }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await dialog.getByLabel("Name").fill("E2E Person");
    await dialog.getByLabel("Email").fill(email);
    await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await dialog.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("100 / 100 credits").first()).toBeVisible();
    return email;
}

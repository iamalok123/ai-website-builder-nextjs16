import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { ACCOUNTS_INBOX } from "../../playwright.config";

/** Runs only with E2E_AUTH=better-auth. Email goes to a local file, and nothing reaches Google or Stripe. */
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

test("sign up, confirm, see the plan, meet the gates, sign out and back in", async ({ page }) => {
    test.setTimeout(120_000);
    const email = `e2e-${Date.now()}@example.test`;
    const password = "a long test password";

    await page.goto("/projects");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fprojects/);

    await page.goto("/");
    await page.getByRole("button", { name: "Start free" }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
    await dialog.getByLabel("Name").fill("E2E Person");
    await dialog.getByLabel("Email").fill(email);
    await dialog.getByLabel("Password").fill(password);
    await dialog.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Check your email")).toBeVisible();

    await page.goto(await confirmLink(email));
    await expect(page.getByText("100 / 100 credits").first()).toBeVisible();

    await page.getByLabel("Open account menu").first().click();
    await page.getByText("Plans and credits").click();
    await expect(page.getByRole("dialog").getByText("You're on Free with 100 credits.")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: /Buy 80 credits/ }).click();
    await expect(page.getByText(/Payments are being set up/)).toBeVisible();
    await page.keyboard.press("Escape");

    await page.locator("#hero").getByLabel("Add attachments").click();
    await page.getByText("Photos, mockups and PDFs").click();
    await expect(page.getByText(/come with Standard/)).toBeVisible();
    await page.keyboard.press("Escape");

    for (const [path, body] of [
        ["/api/uploads", { type: "image/png", size: 10 }],
        ["/api/improve", { workspaceId: "any", userRequest: "Improve it" }],
    ] as const) {
        const answer = await page.request.post(path, { data: body });
        expect(answer.status()).toBe(403);
        expect((await answer.json()).code).toBe("UPGRADE_REQUIRED");
    }

    await page.getByLabel("Open account menu").first().click();
    await page.getByText("Sign out").click();
    await expect(page.getByRole("button", { name: "Log in" }).first()).toBeVisible();
    await page.goto("/projects");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("main").getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page).toHaveURL(/\/projects$/);
});

import { expect, test } from "@playwright/test";
import { PASSWORD, signUp } from "./account";

test("sign up, confirm, see the plan, meet the gates, sign out and back in", async ({ page }) => {
    test.setTimeout(120_000);

    await page.goto("/projects");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fprojects/);

    const email = await signUp(page);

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
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("main").getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page).toHaveURL(/\/projects$/);
});

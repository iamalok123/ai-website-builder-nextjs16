import { expect, test } from "@playwright/test";
import { PASSWORD, signUp } from "./account";

test("sign up, see the plan, meet the gates, sign out and back in", async ({ page }) => {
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
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("main").getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page).toHaveURL(/\/projects$/);
});

test("an email that is taken, a forgotten password and a changed one", async ({ page }) => {
    test.setTimeout(90_000);
    const email = await signUp(page);

    await page.getByLabel("Open account menu").first().click();
    await page.getByRole("menuitem", { name: "Password" }).click();
    await expect(page.getByRole("heading", { name: "Change your password" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Confirm with Google instead" })).toHaveAttribute("href", "/forgot-password");
    await page.getByLabel("Current password").fill("not the right one");
    await page.getByLabel("New password").fill("a different password");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText("The current password isn't right.")).toBeVisible();
    await page.getByLabel("Current password").fill(PASSWORD);
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();

    await page.context().clearCookies();
    await page.goto("/password");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fpassword/);

    const main = page.getByRole("main");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await main.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page.getByText(/That email and password don't match/)).toBeVisible();

    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(page.getByText(/Use the Google account with the same email/)).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Create one for free" })).toHaveAttribute("href", "https://accounts.google.com/signup");
    // It asks Google to confirm the person, and never to open a new account.
    const [asked] = await Promise.all([
        page.waitForRequest((request) => request.url().endsWith("/api/auth/sign-in/social")),
        page.route("https://accounts.google.com/**", (route) => route.fulfill({ body: "Google" })),
        main.getByRole("button", { name: "Continue with Google" }).click(),
    ]);
    expect(asked.postDataJSON()).toMatchObject({ requestSignUp: false, callbackURL: expect.stringMatching(/\/password$/) });
    await page.waitForURL(/accounts\.google\.com/);
    for (const [code, text] of [["signup_disabled", /No Zephyre account uses that Google account/], ["access_denied", /Sign-in was cancelled/]] as const) {
        await page.goto(`/forgot-password?error=${code}`);
        await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
        await expect(page.getByText(text)).toBeVisible();
    }
    await page.getByRole("button", { name: "Back to log in" }).click();

    await page.getByRole("button", { name: "Create an account" }).click();
    await page.getByLabel("Name").fill("Someone Else");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await main.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText(/This email already has an account/)).toBeVisible();

    await page.getByRole("button", { name: "Log in", exact: true }).last().click();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("a different password");
    await main.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page.getByLabel("Open account menu").first()).toBeVisible();
});

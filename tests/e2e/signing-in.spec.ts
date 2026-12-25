import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, signUp } from "./account";
import { newProject, openCode, query, stored, type } from "./project";

const MENU = "Open account menu";
const LINKEDIN = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.29";

/** Ends the session behind the page's back, as signing out in another tab does. */
async function signOutElsewhere(page: Page) {
    const origin = new URL(page.url()).origin;
    expect((await page.request.post("/api/auth/sign-out", { data: {}, headers: { origin } })).ok()).toBe(true);
}

/** What a browser tells a page when someone comes back to its tab. */
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

async function logIn(page: Page, email: string) {
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Email").fill(email);
    await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await dialog.getByRole("button", { name: "Log in", exact: true }).click();
}

for (const address of ["/#features", "/#pricing"]) {
    test(`logging in from ${address} finishes`, async ({ page }) => {
        const email = await signUp(page);
        await signOutElsewhere(page);
        await page.goto("about:blank");
        await page.goto(address);
        await page.getByRole("button", { name: "Log in" }).first().click();
        await logIn(page, email);
        await expect(page.getByLabel(MENU).first()).toBeVisible();
        await expect(page.getByRole("dialog")).toBeHidden();
        expect(page.url()).toContain(address);
    });
}

test("going to Google and pressing Back leaves a form that works", async ({ page }) => {
    await page.route("https://accounts.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "Google" }));
    await page.goto("/sign-in");
    const google = page.getByRole("main").getByRole("button", { name: "Continue with Google" });
    await google.click();
    await page.waitForURL(/accounts\.google\.com/);
    await page.goBack();
    await expect(google).toBeEnabled();
    // The browser says this when it brings a page back exactly as it was left.
    await page.route("**/api/auth/sign-in/social", (route) => route.fulfill({ json: { url: null, redirect: false } }));
    await google.click();
    await expect(google).toBeDisabled();
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(google).toBeEnabled();
});

test("a browser that refuses cookies is explained", async ({ page }) => {
    await page.route("**/api/auth/sign-in/email", (route) => route.fulfill({ json: { redirect: false, token: "x", user: { id: "x" } } }));
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill("someone@example.test");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("main").getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page.getByText(/Allow cookies for this site/)).toBeVisible();
});

test("a short server problem doesn't make someone look signed out", async ({ page }) => {
    await signUp(page);
    let refused = 0;
    await page.route("**/api/auth/get-session*", (route) => (refused < 2 ? (refused++, route.fulfill({ status: 503, body: "" })) : route.fallback()));
    await page.reload();
    await expect.poll(() => refused).toBeGreaterThan(0);
    await expect(page.getByRole("button", { name: "Log in" })).toHaveCount(0);
    await expect(page.getByLabel(MENU).first()).toBeVisible({ timeout: 15_000 });
    expect(refused).toBe(2);
});

test("signed out while writing code: nothing is lost, and logging in saves it", async ({ page }) => {
    test.setTimeout(90_000);
    const email = await signUp(page);
    const id = await newProject(page, email);
    await openCode(page, id);
    await page.evaluate(() => Object.assign(window, { samePage: true }));

    await signOutElsewhere(page);
    await type(page, "// written while signed out");
    await expect(page.getByText("You're signed out.")).toBeVisible({ timeout: 10_000 });
    expect((await stored(id)).code).not.toContain("written while signed out");

    // A build is refused too, and what was typed comes back.
    const box = page.locator("textarea").first();
    await box.fill("Make it blue");
    await box.press("Enter");
    await expect(box).toHaveValue("Make it blue");

    await page.getByRole("button", { name: "Log in" }).click();
    await logIn(page, email);
    await expect.poll(async () => (await stored(id)).code, { timeout: 20_000 }).toContain("// written while signed out");
    await expect(page.getByText("You're signed out.")).toBeHidden();
    await expect(page.locator(".cm-content")).toContainText("// written while signed out");
    await expect(box).toHaveValue("Make it blue");
    expect(await page.evaluate(() => "samePage" in window)).toBe(true);
});

test("a refused build gives the prompt back and offers the login", async ({ page }) => {
    const id = await newProject(page);
    await openCode(page, id);
    let answer = { status: 401, json: { message: "Please sign in to continue." } };
    await page.route("**/api/gen-ai-code", (route) => route.fulfill(answer));
    const box = page.locator("textarea").first();
    await box.fill("Add a contact page");
    await box.press("Enter");
    await expect(page.getByText("You're signed out.")).toBeVisible();
    await expect(box).toHaveValue("Add a contact page");

    answer = { status: 429, json: { message: "Slow down a little." } };
    await box.press("Enter");
    await expect(page.getByText("Slow down a little.")).toBeVisible();
    await expect(box).toHaveValue("Add a contact page");
});

test("private pages close when the person signs out or changes in another tab", async ({ page, context }) => {
    test.setTimeout(90_000);
    const first = await signUp(page);
    const id = await newProject(page, first);
    await page.goto("/projects");
    await expect(page.getByText("Hand").first()).toBeVisible();
    await expect(page.getByLabel(MENU).first()).toBeVisible();
    const work = await context.newPage();
    await openCode(work, id);

    await signOutElsewhere(page);
    await comeBack(page);
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fprojects/);
    await expect(page.getByText("Hand")).toHaveCount(0);

    await signUp(page);
    await comeBack(work);
    await expect(work).toHaveURL(/\/projects$/);
    await expect(work.getByText("Hand")).toHaveCount(0);
});

test("an unfinished prompt is not built for the next person on this computer", async ({ page }) => {
    await signUp(page);
    await page.evaluate(() => sessionStorage.setItem("zephyre_pending_project", JSON.stringify({ prompt: "Somebody's secret idea" })));
    await page.getByLabel(MENU).first().click();
    await page.getByText("Sign out").click();
    await expect(page.getByRole("button", { name: "Log in" }).first()).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("zephyre_pending_project"))).toBeNull();
});

test("a session that ended on another device leads to the form, not in circles", async ({ page }) => {
    const email = await signUp(page);
    // The cookie of this browser stays readable for a minute.
    await query(`DELETE FROM "AuthSession" WHERE "userId" = (SELECT id FROM "User" WHERE email = $1)`, [email]);
    await page.goto("/password");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fpassword/);
    await expect(page.getByRole("main").getByLabel("Email")).toBeVisible();
});

test("a shared link keeps its settings through the login", async ({ page }) => {
    await page.goto("/workspace?prompt=A%20bakery%20%26%20cafe&webSearch=1");
    await expect(page).toHaveURL(/\/sign-in/);
    const next = new URL(new URL(page.url()).searchParams.get("next")!, page.url());
    expect(Object.fromEntries(next.searchParams)).toEqual({ prompt: "A bakery & cafe", webSearch: "1" });
});

test.describe("inside the LinkedIn app", () => {
    test.use({ userAgent: LINKEDIN, viewport: { width: 375, height: 740 } });

    test("the form says how to get out, and email still works", async ({ page }) => {
        await page.goto("/sign-up?next=/projects");
        const main = page.getByRole("main");
        await expect(main.getByText(/You're inside the LinkedIn app/)).toBeVisible();
        await expect(main.getByRole("button", { name: "Copy link" })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await main.getByLabel("Name").fill("Link Person");
        await main.getByLabel("Email").fill(`app-${Date.now()}@example.test`);
        await main.getByLabel("Password", { exact: true }).fill(PASSWORD);
        await main.getByRole("button", { name: "Create account" }).click();
        await expect(page).toHaveURL(/\/projects$/);
    });
});

test("a typed password can be shown and hidden again", async ({ page }) => {
    for (const address of ["/sign-in", "/sign-up"]) {
        await page.goto(address);
        const password = page.getByRole("main").getByLabel("Password", { exact: true });
        await password.fill("my secret words");
        await expect(password).toHaveAttribute("type", "password");
        await page.getByRole("button", { name: "Show password" }).click();
        await expect(password).toHaveAttribute("type", "text");
        await expect(password).toHaveValue("my secret words");
        await page.getByRole("button", { name: "Hide password" }).click();
        await expect(password).toHaveAttribute("type", "password");
    }
    await signUp(page);
    await page.goto("/password");
    await page.getByLabel("New password").fill("another secret");
    // Each box has its own button, so showing one leaves the other hidden.
    await page.getByRole("button", { name: "Show password" }).last().click();
    await expect(page.getByLabel("New password")).toHaveAttribute("type", "text");
    await expect(page.getByLabel("Current password")).toHaveAttribute("type", "password");
});

test("a normal browser doesn't see the app notice", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.getByRole("main").getByLabel("Email")).toBeVisible();
    await expect(page.getByText("Open this page in your browser.")).toHaveCount(0);
});

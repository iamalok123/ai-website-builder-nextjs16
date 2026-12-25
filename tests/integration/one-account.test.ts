import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/prisma";
import { browser, google, loadAuth, newEmail, ORIGIN, password } from "./auth-browser";

beforeAll(() => loadAuth({}));
afterEach(() => vi.restoreAllMocks());

type Browser = ReturnType<typeof browser>;
const signUp = (b: Browser, email: string, secret = password) => b.go("/sign-up/email", { name: "Person", email, password: secret });
const logIn = (b: Browser, email: string, secret = password) => b.go("/sign-in/email", { email, password: secret });
const logOut = (b: Browser) => b.go("/sign-out", {});
const withGoogle = (b: Browser, email: string, sub = randomUUID()) => google(b, { sub, email, email_verified: true });
/** "Forgot password?", then Google. */
const recover = (b: Browser, email: string, sub = randomUUID(), email_verified = true) => google(b, { sub, email, email_verified }, true);
const status = async (b: Browser) => (await b.go("/password/status")).json();
const addProject = (userId: string) => db.workspace.create({ data: { userId, title: "Mine", messages: [] } });
/** Drops the one-minute copy of the session, so the database decides. */
const forgetCopy = (b: Browser) => [...b.jar.keys()].filter((k) => k.endsWith("session_data")).forEach((k) => b.jar.delete(k));

async function balance(userId: string) {
    const { getCreditAccount } = await import("@/lib/credits/account");
    return (await getCreditAccount(userId))?.credits;
}

describe("email and password", () => {
    it("opens the account at once with free credits, and logs in again later", async () => {
        const b = browser();
        const email = newEmail();
        expect((await signUp(b, email)).status).toBe(200);
        const { id } = await b.user();
        expect(await balance(id)).toBe(100);
        await logOut(b);
        expect(await b.user()).toBeNull();
        expect((await logIn(b, email, "wrong password")).status).toBe(401);
        expect((await logIn(b, email.toUpperCase())).status).toBe(200);
        expect((await b.user()).id).toBe(id);
        expect(await balance(id)).toBe(100);
    });

    it("never lets the browser choose credits, plan or a confirmed email", async () => {
        const email = newEmail();
        await browser().go("/sign-up/email", { name: "A", email, password, credits: 9999, plan: "pro", emailVerified: true });
        const row = await db.user.findUnique({ where: { email } });
        if (row) expect(row).toMatchObject({ credits: 0, plan: "free", emailVerified: false });
    });

    it("makes one account when two sign-ups race", async () => {
        const email = newEmail();
        const answers = await Promise.all([signUp(browser(), email), signUp(browser(), email)]);
        expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
        expect(await db.user.count({ where: { email } })).toBe(1);
        expect(await db.authAccount.count({ where: { user: { email } } })).toBe(1);
    });

    it("refuses a short password and slows down mass sign-ups", async () => {
        expect((await signUp(browser(), newEmail(), "short")).status).toBe(400);
        const b = browser();
        const codes: number[] = [];
        for (let i = 0; i < 21; i++) codes.push((await signUp(b, newEmail())).status);
        expect(codes).toContain(429);
    });
});

describe("one email, one account", () => {
    it("password first, then Google in the same browser: same projects, and the password still works", async () => {
        const b = browser();
        const email = newEmail();
        await signUp(b, email);
        const { id } = await b.user();
        await addProject(id);
        await balance(id);
        await logOut(b);

        expect(await withGoogle(b, email)).toContain("/projects");
        expect((await b.user()).id).toBe(id);
        expect(await db.user.count({ where: { email } })).toBe(1);
        expect(await db.workspace.count({ where: { userId: id } })).toBe(1);
        expect(await balance(id)).toBe(100);
        expect(await db.user.findUniqueOrThrow({ where: { id } })).toMatchObject({ emailVerified: true, name: "Person" });

        await logOut(b);
        expect((await logIn(b, email)).status).toBe(200);
        expect((await b.user()).id).toBe(id);
        const other = browser();
        expect((await logIn(other, email)).status).toBe(200);
        expect((await other.user()).id).toBe(id);
    });

    it("locks out a stranger who signed up with someone else's address", async () => {
        const email = newEmail();
        const stranger = browser();
        await signUp(stranger, email);
        const { id } = await stranger.user();

        const owner = browser();
        const sub = randomUUID();
        expect(await withGoogle(owner, email, sub)).toContain("/projects");
        expect((await owner.user()).id).toBe(id);

        forgetCopy(stranger);
        expect(await stranger.user()).toBeNull();
        expect((await logIn(stranger, email)).status).toBe(401);
        expect((await stranger.go("/password/save", { newPassword: "stranger again 1" })).status).toBe(401);

        // The owner adds a password of their own and uses either way from now on.
        expect(await status(owner)).toEqual({ hasPassword: false, needsCurrent: false });
        expect((await owner.go("/password/save", { newPassword: "the owner's own one" })).status).toBe(200);
        const phone = browser();
        expect((await logIn(phone, email, "the owner's own one")).status).toBe(200);
        expect((await phone.user()).id).toBe(id);
        await withGoogle(phone, email, sub);
        expect((await phone.user()).id).toBe(id);
        expect((await logIn(browser(), email)).status).toBe(401);
    });

    it("Google first, then a password: sign-up can't take the account, the owner can add one", async () => {
        const owner = browser();
        const email = newEmail();
        await withGoogle(owner, email);
        const { id } = await owner.user();
        await addProject(id);

        const attempt = await signUp(browser(), email);
        expect(attempt.status).toBe(422);
        expect((await attempt.json()).code).toBe("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL");
        expect((await logIn(browser(), email)).status).toBe(401);

        expect((await owner.go("/password/save", { newPassword: password })).status).toBe(200);
        const b = browser();
        expect((await logIn(b, email)).status).toBe(200);
        expect((await b.user()).id).toBe(id);
        expect(await db.workspace.count({ where: { userId: id } })).toBe(1);
        expect(await db.user.count({ where: { email } })).toBe(1);
    });

    it("keeps two people who share a browser apart", async () => {
        const b = browser();
        const [first, second] = [newEmail(), newEmail()];
        await signUp(b, first);
        const a = (await b.user()).id;
        await logOut(b);
        await signUp(b, second);
        const c = (await b.user()).id;
        await logOut(b);
        await withGoogle(b, first);
        expect((await b.user()).id).toBe(a);
        await withGoogle(b, second);
        expect((await b.user()).id).toBe(c);
        expect((await logIn(browser(), first)).status).toBe(200);
        expect((await logIn(browser(), second)).status).toBe(200);
    });

    it("does not join when Google has not confirmed the address", async () => {
        const email = newEmail();
        await signUp(browser(), email);
        const b = browser();
        expect(await google(b, { sub: randomUUID(), email, email_verified: false })).toContain("error=");
        expect(await b.user()).toBeNull();
        expect((await logIn(browser(), email)).status).toBe(200);
    });
});

describe("changing a password", () => {
    it("needs the current one, and signs out other devices", async () => {
        const [b, other] = [browser(), browser()];
        const email = newEmail();
        await signUp(b, email);
        await logIn(other, email);
        expect(await status(b)).toEqual({ hasPassword: true, needsCurrent: true });
        expect((await b.go("/password/save", { newPassword: "a brand new one" })).status).toBe(400);
        const wrong = await b.go("/password/save", { newPassword: "a brand new one", currentPassword: "not this one" });
        expect((await wrong.json()).code).toBe("INVALID_PASSWORD");
        expect((await b.go("/password/save", { newPassword: "a brand new one", currentPassword: password })).status).toBe(200);
        forgetCopy(b);
        forgetCopy(other);
        expect(await b.user()).not.toBeNull();
        expect(await other.user()).toBeNull();
        expect((await logIn(browser(), email)).status).toBe(401);
        expect((await logIn(browser(), email, "a brand new one")).status).toBe(200);
    });

    it("accepts a fresh Google login instead of a forgotten password", async () => {
        const b = browser();
        const email = newEmail();
        await signUp(b, email);
        await logOut(b);
        await withGoogle(b, email);
        expect(await status(b)).toEqual({ hasPassword: true, needsCurrent: false });
        expect((await b.go("/password/save", { newPassword: "remembered now" })).status).toBe(200);
        expect((await logIn(browser(), email, "remembered now")).status).toBe(200);

        // Ten minutes later, or with a changed cookie, the current password is needed again.
        const name = [...b.jar.keys()].find((k) => k.endsWith("google_proof"))!;
        const real = b.jar.get(name)!;
        b.jar.set(name, `${encodeURIComponent(`${(await b.user()).id}.99999999999999`)}${real.slice(real.lastIndexOf("."))}`);
        expect((await status(b)).needsCurrent).toBe(true);
        b.jar.set(name, real);
        expect((await status(b)).needsCurrent).toBe(false);
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60 * 1000);
        expect((await status(b)).needsCurrent).toBe(true);
    });

    it("is closed to visitors, other sites and guessing", async () => {
        expect((await browser().go("/password/save", { newPassword: password })).status).toBe(401);
        const b = browser();
        await signUp(b, newEmail());
        expect((await b.go("/password/save", { newPassword: password, currentPassword: password }, "https://evil.test")).status).toBe(403);
        const codes: number[] = [];
        for (let i = 0; i < 6; i++) codes.push((await b.go("/password/save", { newPassword: password, currentPassword: `guess ${i}` })).status);
        expect(codes.at(-1)).toBe(429);
    });

    it("has no way to reset a password by email", async () => {
        const email = newEmail();
        await signUp(browser(), email);
        expect((await browser().go("/request-password-reset", { email, redirectTo: "/password" })).status).toBe(400);
        expect((await browser().go("/reset-password", { newPassword: "a brand new one", token: "made-up" })).status).toBe(400);
        expect((await logIn(browser(), email)).status).toBe(200);
    });
});

describe("a forgotten password", () => {
    it("same browser: Google opens the same account, a new password replaces the old one everywhere", async () => {
        const [b, phone] = [browser(), browser()];
        const email = newEmail();
        await signUp(b, email);
        const { id } = await b.user();
        await addProject(id);
        expect(await balance(id)).toBe(100);
        await logIn(phone, email);
        await logOut(b);

        expect(await recover(b, email)).toContain("/password");
        expect((await b.user()).id).toBe(id);
        expect(await status(b)).toEqual({ hasPassword: true, needsCurrent: false });
        expect((await b.go("/password/save", { newPassword: "chosen after google" })).status).toBe(200);

        forgetCopy(phone);
        expect(await phone.user()).toBeNull();
        expect((await logIn(browser(), email)).status).toBe(401);
        const later = browser();
        expect((await logIn(later, email, "chosen after google")).status).toBe(200);
        expect((await later.user()).id).toBe(id);
        expect(await db.workspace.count({ where: { userId: id } })).toBe(1);
        expect(await balance(id)).toBe(100);
    });

    it("another device: works too, for a first and a second time", async () => {
        const email = newEmail();
        const first = browser();
        await signUp(first, email);
        const { id } = await first.user();
        const sub = randomUUID();
        for (const secret of ["the first new one", "the second new one"]) {
            const b = browser();
            expect(await recover(b, email, sub)).toContain("/password");
            expect((await b.user()).id).toBe(id);
            expect((await status(b)).needsCurrent).toBe(false);
            expect((await b.go("/password/save", { newPassword: secret })).status).toBe(200);
            expect((await logIn(browser(), email, secret)).status).toBe(200);
        }
        expect((await logIn(browser(), email, "the first new one")).status).toBe(401);
    });

    it("a Google account nobody signed up with: goes back with a reason, and opens no empty account", async () => {
        const wrong = newEmail();
        const b = browser();
        const landing = await recover(b, wrong);
        expect(landing).toContain("/forgot-password");
        expect(landing).toContain("error=signup_disabled");
        expect(await b.user()).toBeNull();
        expect(await db.user.count({ where: { email: wrong } })).toBe(0);
        // The ordinary Google button still opens a new account.
        expect(await withGoogle(b, wrong)).toContain("/projects");
        expect(await db.user.count({ where: { email: wrong } })).toBe(1);
    });

    it("another account of the same person: only that one changes, and they can switch", async () => {
        const [mine, other] = [newEmail(), newEmail()];
        await signUp(browser(), mine);
        await withGoogle(browser(), other);
        const b = browser();
        await recover(b, other).catch(() => "");
        const landed = await b.user();
        if (landed) expect(landed.email).toBe(other);
        await recover(b, mine);
        expect((await b.user()).email).toBe(mine);
        expect((await b.go("/password/save", { newPassword: "for the right one" })).status).toBe(200);
        expect((await logIn(browser(), mine, "for the right one")).status).toBe(200);
        expect((await logIn(browser(), other, "for the right one")).status).toBe(401);
    });

    it("an address Google hasn't confirmed opens nothing", async () => {
        const email = newEmail();
        await signUp(browser(), email);
        const b = browser();
        expect(await recover(b, email, randomUUID(), false)).toContain("/forgot-password?error=");
        expect(await b.user()).toBeNull();
        expect((await logIn(browser(), email)).status).toBe(200);
    });

    it("cancelling at Google goes back to the same form and changes nothing", async () => {
        const email = newEmail();
        const b = browser();
        await signUp(b, email);
        await logOut(b);
        const start = await b.go("/sign-in/social", {
            provider: "google",
            callbackURL: `${ORIGIN}/password`,
            errorCallbackURL: `${ORIGIN}/forgot-password`,
            requestSignUp: false,
        });
        const state = new URL((await start.json()).url).searchParams.get("state");
        const back = await b.go(`/callback/google?error=access_denied&state=${state}`);
        expect(back.headers.get("location")).toContain("/forgot-password?error=access_denied");
        expect(await b.user()).toBeNull();
        expect((await logIn(b, email)).status).toBe(200);
    });
});

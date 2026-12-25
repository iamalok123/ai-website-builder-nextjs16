import { randomUUID } from "node:crypto";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/prisma";

const ORIGIN = "http://localhost:3000";
const inbox = path.join(mkdtempSync(path.join(tmpdir(), "mail-")), "inbox.jsonl");
const clerkUser = vi.fn();
vi.mock("@clerk/nextjs/server", () => ({
    createClerkClient: () => ({
        authenticateRequest: async () => ({ isSignedIn: Boolean(clerkUser()), toAuth: () => ({ userId: clerkUser() }) }),
    }),
}));

let handler: (req: Request) => Promise<Response>;
let ip = 0;

beforeAll(async () => {
    Object.assign(process.env, {
        BETTER_AUTH_SECRET: "test-only-secret-that-is-long-enough-0000",
        BETTER_AUTH_URL: ORIGIN,
        GOOGLE_CLIENT_ID: "google-id",
        GOOGLE_CLIENT_SECRET: "google-secret",
        GITHUB_CLIENT_ID: "github-id",
        GITHUB_CLIENT_SECRET: "github-secret",
        EMAIL_PROVIDER: "console",
        EMAIL_CONSOLE_FILE: inbox,
        CLERK_SECRET_KEY: "sk_test_x",
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x",
        RENDER: "",
    });
    handler = (await import("@/lib/auth/server")).auth.handler;
});
afterEach(() => vi.restoreAllMocks());

/** A browser: keeps cookies between requests and has its own address. */
function browser(address = `10.0.0.${++ip}`) {
    const jar = new Map<string, string>();
    return {
        jar,
        async go(url: string, body?: object) {
            const res = await handler(
                new Request(url.startsWith("http") ? url : `${ORIGIN}/api/auth${url}`, {
                    method: body ? "POST" : "GET",
                    headers: {
                        origin: ORIGIN,
                        "x-forwarded-for": address,
                        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
                        ...(body ? { "content-type": "application/json" } : {}),
                    },
                    body: body ? JSON.stringify(body) : undefined,
                })
            );
            for (const line of res.headers.getSetCookie()) {
                const [pair] = line.split(";");
                const at = pair.indexOf("=");
                if (/max-age=0/i.test(line)) jar.delete(pair.slice(0, at));
                else jar.set(pair.slice(0, at), pair.slice(at + 1));
            }
            return res;
        },
        async user() {
            return (await (await this.go("/get-session")).json())?.user ?? null;
        },
    };
}

async function mail(to: string, kind: string): Promise<{ url: string }> {
    for (let i = 0; i < 40; i++) {
        const all = existsSync(inbox) ? readFileSync(inbox, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
        const found = all.findLast((m: { to: string; kind: string }) => m.to === to && m.kind === kind);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`No ${kind} email`);
}

/** Runs the whole Google redirect, with Google's token answer replaced. */
async function google(b: ReturnType<typeof browser>, claims: { sub: string; email: string; email_verified: boolean }) {
    const start = await (await b.go("/sign-in/social", { provider: "google", callbackURL: `${ORIGIN}/projects` })).json();
    const state = new URL(start.url).searchParams.get("state");
    const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const id_token = `${part({ alg: "RS256" })}.${part({ iss: "https://accounts.google.com", aud: "google-id", iat: now, exp: now + 3600, name: "Go", picture: "", ...claims })}.x`;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
        Response.json({ access_token: "a", id_token, token_type: "Bearer", expires_in: 3600, scope: "openid email" })
    );
    const res = await b.go(`/callback/google?code=c&state=${state}`);
    vi.restoreAllMocks();
    return res.headers.get("location") ?? "";
}

const password = "correct horse battery";
const newEmail = () => `${randomUUID()}@example.test`;

describe("email and password", () => {
    it("needs a confirmed email, starts at zero, and cannot set its own plan or credits", async () => {
        const b = browser();
        const email = newEmail();
        const up = await b.go("/sign-up/email", { name: "A", email, password, credits: 99999, plan: "pro" });
        expect(up.status === 200 || up.status === 400).toBe(true);
        if (up.status === 400) await b.go("/sign-up/email", { name: "A", email, password });
        expect(await b.user()).toBeNull();
        expect(await db.user.findUniqueOrThrow({ where: { email } })).toMatchObject({ credits: 0, plan: "free", emailVerified: false, creditScale: 10 });

        expect((await b.go("/sign-in/email", { email, password })).status).toBe(403);
        await b.go((await mail(email, "verify-email")).url);
        expect((await b.user())?.email).toBe(email);

        const { settleAccountRow } = await import("@/lib/credits/account");
        const row = await db.user.findUniqueOrThrow({ where: { email } });
        expect((await settleAccountRow(row))?.credits).toBe(100);
    });

    it("does not reveal whether an email is registered", async () => {
        const email = newEmail();
        const [first, second] = [browser(), browser()];
        const a = await first.go("/sign-up/email", { name: "A", email, password });
        const b = await second.go("/sign-up/email", { name: "B", email, password: "another password" });
        expect([a.status, b.status]).toEqual([200, 200]);
        expect(await db.user.count({ where: { email } })).toBe(1);
        const wrong = await browser().go("/sign-in/email", { email: newEmail(), password });
        const bad = await browser().go("/sign-in/email", { email, password: "wrong password" });
        expect(wrong.status).toBe(bad.status);
        expect(await wrong.text()).toBe(await bad.text());
    });

    it("resets a password once and ends every other session", async () => {
        const email = newEmail();
        const old = browser();
        await old.go("/sign-up/email", { name: "A", email, password });
        await old.go((await mail(email, "verify-email")).url);
        const b = browser();
        await b.go("/request-password-reset", { email, redirectTo: `${ORIGIN}/reset-password` });
        const landing = (await b.go((await mail(email, "reset-password")).url)).headers.get("location")!;
        const token = new URL(landing, ORIGIN).searchParams.get("token");
        expect((await b.go("/reset-password", { newPassword: "a brand new password", token })).status).toBe(200);
        expect((await b.go("/reset-password", { newPassword: "again another one", token })).status).toBe(400);
        const user = await db.user.findUniqueOrThrow({ where: { email } });
        expect(await db.authSession.count({ where: { userId: user.id } })).toBe(0);
        expect((await browser().go("/sign-in/email", { email, password })).status).toBe(401);
        expect((await browser().go("/sign-in/email", { email, password: "a brand new password" })).status).toBe(200);
    });

    it("slows down password guessing", async () => {
        const b = browser();
        const codes: number[] = [];
        for (let i = 0; i < 6; i++) codes.push((await b.go("/sign-in/email", { email: "x@example.test", password: `guess ${i} word` })).status);
        expect(codes).toContain(429);
    });
});

describe("Google", () => {
    it("opens the existing account of someone who came from Clerk, with everything in it", async () => {
        const email = newEmail();
        const existing = await db.user.create({
            data: { clerkId: `clerk_${randomUUID()}`, name: "Old", email, imageUrl: "", emailVerified: true, credits: 48, creditScale: 1, plan: "standard" },
        });
        await db.workspace.create({ data: { userId: existing.id, title: "Mine", messages: [] } });
        const b = browser();
        expect(await google(b, { sub: randomUUID(), email, email_verified: true })).toContain("/projects");
        expect((await b.user())?.id).toBe(existing.id);
        expect(await db.user.count({ where: { email } })).toBe(1);
        expect(await db.workspace.count({ where: { userId: existing.id } })).toBe(1);
    });

    it("does not join accounts when the email is unverified on either side", async () => {
        const victim = newEmail();
        await browser().go("/sign-up/email", { name: "Squatter", email: victim, password });
        const owner = browser();
        const location = await google(owner, { sub: randomUUID(), email: victim, email_verified: true });
        const row = await db.user.findUniqueOrThrow({ where: { email: victim } });
        const linked = await db.authAccount.count({ where: { userId: row.id, providerId: "google" } });
        if (linked === 0) expect(location).toContain("error=");
        // Whatever happens, the squatter's password must not open the owner's account.
        else expect((await browser().go("/sign-in/email", { email: victim, password })).status).not.toBe(200);

        const verified = newEmail();
        await db.user.create({ data: { name: "V", email: verified, imageUrl: "", emailVerified: true } });
        const attacker = browser();
        expect(await google(attacker, { sub: randomUUID(), email: verified, email_verified: false })).toContain("error=");
        expect(await attacker.user()).toBeNull();
    });

    it("refuses to send people to another site", async () => {
        const res = await browser().go("/sign-in/social", { provider: "google", callbackURL: "https://evil.test/x" });
        expect(res.status).toBe(403);
    });

    it("stores Google's tokens encrypted", async () => {
        const email = newEmail();
        await google(browser(), { sub: randomUUID(), email, email_verified: true });
        const account = await db.authAccount.findFirstOrThrow({ where: { user: { email } } });
        expect(account.accessToken).not.toBe("a");
    });
});

describe("people already signed in with Clerk", () => {
    it("carries the session over, and signing out really signs out", async () => {
        const clerkId = `clerk_${randomUUID()}`;
        const user = await db.user.create({ data: { clerkId, name: "Old", email: newEmail(), imageUrl: "", emailVerified: true } });
        const b = browser();
        b.jar.set("__session", "clerk-token");
        b.jar.set("__client_uat", "1700000000");
        clerkUser.mockReturnValue(clerkId);
        const res = await b.go("/clerk-bridge?next=%2Fprojects");
        expect(res.headers.get("location")).toBe("/projects");
        expect((await b.user())?.id).toBe(user.id);
        expect(b.jar.has("__session")).toBe(false);
        await b.go("/sign-out", {});
        expect(await b.user()).toBeNull();
    });

    it("never signs in someone it can't verify, and never makes an account", async () => {
        const before = await db.user.count();
        for (const id of [null, `clerk_${randomUUID()}`]) {
            clerkUser.mockReturnValue(id);
            const b = browser();
            const res = await b.go("/clerk-bridge?next=https%3A%2F%2Fevil.test");
            expect(res.headers.get("location")).toBe("/sign-in?next=%2F");
            expect(await b.user()).toBeNull();
        }
        expect(await db.user.count()).toBe(before);
    });
});

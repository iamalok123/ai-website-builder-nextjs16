import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/prisma";
import { browser, google, loadAuth, newEmail, password } from "./auth-browser";

beforeAll(() => loadAuth({}));
afterEach(() => vi.restoreAllMocks());

describe("email and password", () => {
    it("does not reveal at log in whether an email is registered", async () => {
        const email = newEmail();
        await browser().go("/sign-up/email", { name: "A", email, password });
        const wrong = await browser().go("/sign-in/email", { email: newEmail(), password });
        const bad = await browser().go("/sign-in/email", { email, password: "wrong password" });
        expect([wrong.status, bad.status]).toEqual([401, 401]);
        expect(await wrong.text()).toBe(await bad.text());
    });

    it("slows down password guessing", async () => {
        const b = browser();
        const codes: number[] = [];
        for (let i = 0; i < 21; i++) codes.push((await b.go("/sign-in/email", { email: "x@example.test", password: `guess ${i} word` })).status);
        // People who share a network each get their tries. Someone guessing still runs out.
        expect(codes.slice(0, 20)).not.toContain(429);
        expect(codes[20]).toBe(429);
    }, 60_000);
});

describe("Google", () => {
    it("opens the existing account of someone from before the move, with everything in it", async () => {
        const email = newEmail();
        const existing = await db.user.create({
            data: { clerkId: `old_${randomUUID()}`, name: "Old", email, imageUrl: "", emailVerified: true, credits: 48, creditScale: 1, plan: "standard" },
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

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/lib/prisma";
import { balance, createUser } from "./helpers";

const verify = vi.fn();
vi.mock("@clerk/nextjs/webhooks", () => ({ verifyWebhook: () => verify() }));
const { POST } = await import("@/app/api/webhooks/clerk/route");
const { reconcileStaleRuns } = await import("@/lib/run-reconcile");

const DAY = 86_400_000;
const send = async (type: string, data: object) => {
    verify.mockResolvedValueOnce({ type, data });
    const res = await POST(new NextRequest("http://localhost/x", { method: "POST", headers: { "svix-id": randomUUID() }, body: "{}" }));
    expect(res.status).toBe(200);
};
const paid = (clerkId: string, start: number) => ({
    id: randomUUID(),
    status: "paid",
    payer: { user_id: clerkId },
    subscription_items: [{ id: "si_1", period_start: start, period_end: start + 30 * DAY, plan: { slug: "standard" } }],
});

describe("months still paid through Clerk", () => {
    it("refill once per month, whichever message arrives first, and end when they should", async () => {
        const clerkId = `clerk_${randomUUID()}`;
        const user = await createUser({ clerkId, credits: 30 });
        const start = Date.now();
        await send("paymentAttempt.updated", paid(clerkId, start));
        await send("subscriptionItem.active", { ...paid(clerkId, start).subscription_items[0], payer: { user_id: clerkId } });
        expect((await balance(user.id)).credits).toBe(500);
        await db.user.update({ where: { id: user.id }, data: { credits: 40 } });
        await send("paymentAttempt.updated", paid(clerkId, start));
        expect((await balance(user.id)).credits).toBe(40);
        await send("paymentAttempt.updated", paid(clerkId, start + 30 * DAY));
        expect((await balance(user.id)).credits).toBe(500);

        const end = start + 20 * DAY;
        await send("subscriptionItem.canceled", { id: "si_1", payer: { user_id: clerkId }, period_end: end });
        const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
        expect(row.plan).toBe("standard");
        expect(row.legacyPlanUntil?.getTime()).toBe(end);
    });

    it("leaves a plan paid through Stripe alone", async () => {
        const clerkId = `clerk_${randomUUID()}`;
        const user = await createUser({ clerkId, plan: "pro", credits: 900 });
        await db.subscription.create({
            data: {
                userId: user.id,
                stripeId: `sub_${randomUUID()}`,
                plan: "pro",
                status: "active",
                stripePriceId: "price_1",
                currentPeriodStart: new Date(),
                currentPeriodEnd: new Date(Date.now() + 30 * DAY),
            },
        });
        await send("paymentAttempt.updated", paid(clerkId, Date.now()));
        expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ plan: "pro", credits: 900 });
    });
});

it("returns the credit of a run that the previous version left unfinished, once", async () => {
    const user = await createUser({ credits: 50 });
    const old = new Date(Date.now() - 3_600_000);
    const ws = await db.workspace.create({
        data: { userId: user.id, title: "t", messages: [], activeRequestId: `pending:${randomUUID()}` },
    });
    await db.$executeRaw`UPDATE "Workspace" SET "updatedAt" = ${old} WHERE id = ${ws.id}`;
    await Promise.all([reconcileStaleRuns(), reconcileStaleRuns()]);
    await reconcileStaleRuns();
    expect((await balance(user.id)).credits).toBe(60);
});

import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/prisma";
import { applyCreditChange, CREDIT_TX_OPTIONS, getCreditAccount, lockAccount } from "@/lib/credits/account";
import {
    captureReservation,
    releaseReservation,
    releaseStaleReservations,
    reserveCredits,
} from "@/lib/credits/reservations";
import { clawBackPackCredits, grantPackCredits, grantPlanCredits } from "@/lib/credits/grants";
import { recordTokens } from "@/lib/credits/token-recorder";
import { claimDailyRun, withUsageTracking } from "@/lib/credits/usage";
import { ACTION_COST, type CreditAction } from "@/lib/plans/catalog";
import { reconcileStaleRuns, settleUnsavedRun } from "@/lib/run-reconcile";
import { balance, createUser, historySum, dropLeftovers } from "./helpers";

beforeAll(dropLeftovers);

const reserve = (userId: string, action: CreditAction = "new_site", extra: { workspaceId?: string; requestId?: string } = {}) =>
    reserveCredits({ userId, action, requestId: extra.requestId ?? randomUUID(), workspaceId: extra.workspaceId ?? null });
const age = (id: string, minutes: number) =>
    db.creditReservation.update({ where: { id }, data: { createdAt: new Date(Date.now() - minutes * 60_000) } });
const capture = (id: string) => db.$transaction((tx) => captureReservation(tx, id));

describe("reserving credits", () => {
    it("never overspends when many requests arrive at once", async () => {
        const user = await createUser({ credits: 20, plan: "pro" });
        const results = await Promise.all(Array.from({ length: 12 }, () => reserve(user.id)));
        expect(results.filter((r) => r.ok)).toHaveLength(2);
        expect(await balance(user.id)).toEqual({ credits: 0, purchased: 0 });
    });

    it.each([["free", 1], ["standard", 2], ["pro", 3]])("lets %s run %i at once", async (plan, limit) => {
        const user = await createUser({ credits: 500, plan });
        const results = await Promise.all(Array.from({ length: 6 }, () => reserve(user.id, "fix")));
        expect(results.filter((r) => r.ok)).toHaveLength(limit);
        expect(results.filter((r) => !r.ok && r.reason === "too_many_builds")).toHaveLength(6 - limit);
    });

    it("charges a repeated request once", async () => {
        const user = await createUser({ credits: 100, plan: "pro" });
        const requestId = randomUUID();
        const results = await Promise.all([1, 2, 3].map(() => reserve(user.id, "change", { requestId })));
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect((await balance(user.id)).credits).toBe(96);
    });

    it("refuses a second run on the same project", async () => {
        const user = await createUser({ credits: 100, plan: "pro" });
        const workspaceId = randomUUID();
        expect((await reserve(user.id, "change", { workspaceId })).ok).toBe(true);
        expect(await reserve(user.id, "change", { workspaceId })).toMatchObject({ ok: false, reason: "project_busy" });
    });

    it("allows each price only when affordable", async () => {
        for (const action of Object.keys(ACTION_COST) as CreditAction[]) {
            const cost = ACTION_COST[action];
            const [enough, short] = await Promise.all([createUser({ credits: cost }), createUser({ credits: cost - 1 })]);
            expect((await reserve(enough.id, action)).ok).toBe(true);
            expect(await reserve(short.id, action)).toEqual({ ok: false, reason: "insufficient", needed: cost, available: cost - 1 });
            expect((await balance(short.id)).credits).toBe(cost - 1);
        }
    });
});

describe("settling runs", () => {
    it("spends monthly credits first and gives both kinds back", async () => {
        const user = await createUser({ credits: 56, purchasedCredits: 50 });
        const run = await reserve(user.id);
        expect(await balance(user.id)).toEqual({ credits: 46, purchased: 46 });
        if (run.ok) await releaseReservation(run.reservation.id, "failed");
        expect(await balance(user.id)).toEqual({ credits: 56, purchased: 50 });
    });

    it("refunds once when the route and the clean-up race", async () => {
        const user = await createUser({ credits: 10 });
        const run = await reserve(user.id);
        if (!run.ok) throw new Error("not reserved");
        const wins = await Promise.all([1, 2, 3, 4].map(() => releaseReservation(run.reservation.id, "failed")));
        expect(wins.filter(Boolean)).toHaveLength(1);
        expect((await balance(user.id)).credits).toBe(10);
    });

    it("never refunds a saved run", async () => {
        const user = await createUser({ credits: 10 });
        const run = await reserve(user.id);
        if (!run.ok) throw new Error("not reserved");
        expect(await capture(run.reservation.id)).toBe(true);
        expect(await releaseReservation(run.reservation.id, "failed")).toBe(false);
        expect((await balance(user.id)).credits).toBe(0);
    });

    it("keeps the reservation when the save rolls back", async () => {
        const user = await createUser({ credits: 10 });
        const run = await reserve(user.id);
        if (!run.ok) throw new Error("not reserved");
        await expect(
            db.$transaction(async (tx) => {
                await captureReservation(tx, run.reservation.id);
                throw new Error("save failed");
            })
        ).rejects.toThrow("save failed");
        expect(await releaseReservation(run.reservation.id, "failed")).toBe(true);
        expect((await balance(user.id)).credits).toBe(10);
    });

    it("refunds runs whose server died, and only those", async () => {
        const user = await createUser({ credits: 40, plan: "standard" });
        const dead = await reserve(user.id);
        const alive = await reserve(user.id);
        if (!dead.ok || !alive.ok) throw new Error("not reserved");
        await age(dead.reservation.id, 16);
        await Promise.all([releaseStaleReservations(), releaseStaleReservations()]);
        expect((await balance(user.id)).credits).toBe(30);
    });

    it("does not lock a free user out behind a dead run", async () => {
        const user = await createUser({ credits: 20 });
        const dead = await reserve(user.id);
        if (!dead.ok) throw new Error("not reserved");
        await age(dead.reservation.id, 11);
        expect((await reserve(user.id)).ok).toBe(true);
        expect((await balance(user.id)).credits).toBe(10);
    });
});

describe("stopping a run after its code was shown", () => {
    const run = async (userId: string, workspaceId: string | null = null) => {
        const requestId = randomUUID();
        const r = await reserve(userId, "new_site", { requestId });
        if (!r.ok) throw new Error(r.reason);
        return { reservationId: r.reservation.id, userId, workspaceId, requestId, contextLabel: "test" };
    };
    const newWorkspace = (userId: string) =>
        db.workspace.create({ data: { userId, title: "T", messages: [] }, select: { id: true } });

    it("is free three times a day, then charged, and free again the next day", async () => {
        const user = await createUser({ credits: 100 });
        const spent = [];
        for (let i = 0; i < 5; i++) {
            await settleUnsavedRun({ ...(await run(user.id)), reason: "stopped", codeShown: true });
            spent.push(100 - (await balance(user.id)).credits);
        }
        expect(spent).toEqual([0, 0, 0, 10, 20]);
        await db.creditReservation.updateMany({
            where: { userId: user.id },
            data: { settledAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
        });
        await settleUnsavedRun({ ...(await run(user.id)), reason: "stopped", codeShown: true });
        expect((await balance(user.id)).credits).toBe(80);
        expect(await historySum(user.id)).toEqual({ credits: -20, purchased: 0 });
    });

    it("can't be raced past the limit", async () => {
        const user = await createUser({ credits: 200, plan: "pro" });
        for (let i = 0; i < 2; i++) await settleUnsavedRun({ ...(await run(user.id)), reason: "stopped", codeShown: true });
        const runs = [await run(user.id), await run(user.id), await run(user.id)];
        await Promise.all(runs.map((r) => settleUnsavedRun({ ...r, reason: "stopped", codeShown: true })));
        expect((await balance(user.id)).credits).toBe(180);
    });

    it("never charges for early stops or for our own failures", async () => {
        const user = await createUser({ credits: 100 });
        const ws = await newWorkspace(user.id);
        for (let i = 0; i < 5; i++) {
            await settleUnsavedRun({ ...(await run(user.id)), reason: "stopped", codeShown: false });
            await settleUnsavedRun({ ...(await run(user.id, ws.id)), reason: "failed", codeShown: true });
        }
        expect((await balance(user.id)).credits).toBe(100);
    });

    it("pauses new builds after ten failures that showed code, without charging", async () => {
        const user = await createUser({ credits: 100 });
        for (let i = 0; i < 10; i++) await settleUnsavedRun({ ...(await run(user.id)), reason: "failed", codeShown: true });
        expect(await reserve(user.id)).toEqual({ ok: false, reason: "too_many_failures" });
        expect((await balance(user.id)).credits).toBe(100);
        await db.creditReservation.updateMany({ where: { userId: user.id }, data: { settledAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
        expect((await reserve(user.id)).ok).toBe(true);
    });

    it("counts deleting the project during the build as a stop", async () => {
        const user = await createUser({ credits: 100 });
        for (let i = 0; i < 4; i++) {
            const ws = await newWorkspace(user.id);
            const r = await run(user.id, ws.id);
            await db.workspace.delete({ where: { id: ws.id } });
            await settleUnsavedRun({ ...r, reason: "failed", codeShown: true });
        }
        expect((await balance(user.id)).credits).toBe(90);
    });
});

describe("the error-fix price", () => {
    it("holds for three in a row, also across projects, then a change is charged and it starts over", async () => {
        const user = await createUser({ credits: 100 });
        const costs = [];
        for (let i = 0; i < 5; i++) {
            const r = await reserve(user.id, "fix", { workspaceId: randomUUID() });
            if (!r.ok) throw new Error(r.reason);
            costs.push(r.reservation.cost);
            await capture(r.reservation.id);
        }
        expect(costs).toEqual([2, 2, 2, 4, 2]);
    });

    it("doesn't count fixes that failed", async () => {
        const user = await createUser({ credits: 100 });
        const workspaceId = randomUUID();
        for (let i = 0; i < 5; i++) {
            const r = await reserve(user.id, "fix", { workspaceId });
            if (!r.ok) throw new Error(r.reason);
            expect(r.reservation.cost).toBe(2);
            await releaseReservation(r.reservation.id, "failed");
        }
    });
});

describe("the automatic repair of a crashed preview", () => {
    const autoFix = (userId: string, workspaceId: string) => reserveCredits({ userId, action: "auto_fix", requestId: randomUUID(), workspaceId });
    async function built(userId: string, workspaceId: string, action: CreditAction = "new_site") {
        const run = await reserve(userId, action, { workspaceId });
        if (!run.ok) throw new Error(run.reason);
        await capture(run.reservation.id);
        return run.reservation.id;
    }

    it("is free and works without any credits left", async () => {
        const user = await createUser({ credits: 10 });
        const project = randomUUID();
        await built(user.id, project);
        expect(await autoFix(user.id, project)).toMatchObject({ ok: true, reservation: { cost: 0 } });
        expect((await balance(user.id)).credits).toBe(0);
    });

    it("happens once per build, however it ends and however often it is asked for", async () => {
        const user = await createUser({ credits: 100, plan: "pro" });
        const project = randomUUID();
        await built(user.id, project);
        const answers = await Promise.all(Array.from({ length: 6 }, () => autoFix(user.id, project)));
        const [first] = answers.filter((a) => a.ok);
        expect(answers.filter((a) => a.ok)).toHaveLength(1);
        if (first.ok) await releaseReservation(first.reservation.id, "failed");
        expect(await autoFix(user.id, project)).toEqual({ ok: false, reason: "no_auto_fix" });
        await built(user.id, project, "change");
        expect((await autoFix(user.id, project)).ok).toBe(true);
    });

    it("needs a build of their own that was saved within the last ten minutes", async () => {
        const [user, stranger] = await Promise.all([createUser({ credits: 100, plan: "pro" }), createUser({ credits: 100, plan: "pro" })]);
        const project = randomUUID();
        expect(await autoFix(user.id, project)).toEqual({ ok: false, reason: "no_auto_fix" });
        const failed = await reserve(user.id, "new_site", { workspaceId: project });
        if (failed.ok) await releaseReservation(failed.reservation.id, "failed");
        expect((await autoFix(user.id, project)).ok).toBe(false);
        const id = await built(user.id, project);
        expect((await autoFix(stranger.id, project)).ok).toBe(false);
        await db.creditReservation.update({ where: { id }, data: { settledAt: new Date(Date.now() - 11 * 60_000) } });
        expect((await autoFix(user.id, project)).ok).toBe(false);
    });

    it("leaves the free stops, the fix price and the history alone", async () => {
        const user = await createUser({ credits: 200, plan: "pro" });
        const before = await db.creditTransaction.count({ where: { userId: user.id } });
        for (let i = 0; i < 4; i++) {
            const project = randomUUID();
            await built(user.id, project, "fix");
            const run = await autoFix(user.id, project);
            if (run.ok) expect(await releaseReservation(run.reservation.id, "stopped_with_code")).toBe(true);
        }
        // Three fixes at 2 credits, then the fourth in a row at the price of a change, as without repairs.
        expect((await balance(user.id)).credits).toBe(200 - 3 * 2 - 4);
        expect(await db.creditTransaction.count({ where: { userId: user.id } })).toBe(before + 4);
        const own = await reserve(user.id, "new_site");
        if (own.ok) expect(await releaseReservation(own.reservation.id, "stopped_with_code")).toBe(true);
    });

    it("does not take the only build slot of a free account", async () => {
        const user = await createUser({ credits: 100 });
        const project = randomUUID();
        await built(user.id, project);
        expect((await autoFix(user.id, project)).ok).toBe(true);
        expect((await reserve(user.id)).ok).toBe(true);
    });

    it("stops at ten a day", async () => {
        const user = await createUser({ credits: 500, plan: "pro" });
        const answers = [];
        for (let i = 0; i < 11; i++) {
            const project = randomUUID();
            await built(user.id, project, "fix");
            const run = await autoFix(user.id, project);
            answers.push(run.ok);
            if (run.ok) await capture(run.reservation.id);
        }
        expect(answers.filter(Boolean)).toHaveLength(10);
    });
});

describe("refills and the new scale", () => {
    it("moves an old balance to the new scale once and tops it up", async () => {
        const user = await createUser({ credits: 8, creditScale: 1, lastCreditGrantKey: null });
        await Promise.all([1, 2, 3, 4].map(() => getCreditAccount(user.id)));
        expect((await balance(user.id)).credits).toBe(100);
        const rows = await db.creditTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
        expect(rows.map((r) => [r.type, r.amount])).toEqual([["opening_balance", 8], ["rescale", 72], ["monthly_refill", 20]]);
    });

    it("keeps a paid plan's higher balance", async () => {
        const user = await createUser({ credits: 62, creditScale: 1, plan: "standard", legacyPlanUntil: new Date(Date.now() + 1e9), lastCreditGrantKey: "billing:x" });
        expect(await getCreditAccount(user.id)).toMatchObject({ credits: 620, plan: "standard" });
    });

    it("refills monthly credits without touching bought ones", async () => {
        const user = await createUser({ credits: 640, purchasedCredits: 640, lastCreditGrantKey: null });
        expect(await getCreditAccount(user.id)).toMatchObject({ credits: 740, purchased: 640 });
    });

    it("gives the free credits once, also before Google has confirmed the email", async () => {
        const user = await createUser({ emailVerified: false, lastCreditGrantKey: null });
        expect((await getCreditAccount(user.id))?.credits).toBe(100);
        expect((await getCreditAccount(user.id))?.credits).toBe(100);
    });

    it("moves to Free when the old paid month ends, and refills at most once a month", async () => {
        const user = await createUser({ credits: 30, plan: "standard", legacyPlanUntil: new Date(Date.now() - 1000), lastCreditGrantKey: "billing:x" });
        expect(await getCreditAccount(user.id)).toMatchObject({ plan: "free", credits: 100 });
        await reserve(user.id);
        await db.user.update({ where: { id: user.id }, data: { lastCreditGrantKey: "plan:other" } });
        expect((await getCreditAccount(user.id))?.credits).toBe(90);
        const next = new Date();
        next.setUTCMonth(next.getUTCMonth() + 1, 2);
        expect((await getCreditAccount(user.id, next))?.credits).toBe(100);
    });
});

describe("paid credits", () => {
    const inTx = <T>(userId: string, work: (tx: Parameters<typeof lockAccount>[0], a: NonNullable<Awaited<ReturnType<typeof lockAccount>>>) => Promise<T>) =>
        db.$transaction(async (tx) => work(tx, (await lockAccount(tx, userId))!), CREDIT_TX_OPTIONS);

    it("grants a pack once and claws back only what is left", async () => {
        const user = await createUser();
        const sid = randomUUID();
        const grant = () => inTx(user.id, (tx, a) => grantPackCredits(tx, a, { credits: 80, checkoutSessionId: sid, paymentId: "p", note: "pack_3" }));
        const applied = await Promise.all([grant(), grant(), grant()]);
        expect(applied.filter(Boolean)).toHaveLength(1);
        await reserve(user.id);
        await inTx(user.id, (tx, a) => clawBackPackCredits(tx, a, { credits: 80, key: `refund:${sid}`, paymentId: "p" }));
        expect(await balance(user.id)).toEqual({ credits: 0, purchased: 0 });
    });

    it("tops a plan up once per period", async () => {
        const user = await createUser({ credits: 90, purchasedCredits: 80, plan: "standard" });
        const key = `plan:${randomUUID()}`;
        await inTx(user.id, (tx, a) => grantPlanCredits(tx, a, { plan: "standard", key }));
        await inTx(user.id, (tx, a) => grantPlanCredits(tx, a, { plan: "standard", key }));
        expect(await balance(user.id)).toEqual({ credits: 580, purchased: 80 });
    });
});

describe("history", () => {
    it("always adds up to the balance after many random actions", async () => {
        const user = await createUser({ plan: "pro" });
        await db.$transaction(async (tx) => {
            await applyCreditChange(tx, (await lockAccount(tx, user.id))!, { type: "adjustment", amount: 300, purchasedAmount: 100, idempotencyKey: randomUUID() });
        });
        for (let i = 0; i < 60; i++) {
            const runs = await Promise.all([reserve(user.id, "change"), reserve(user.id, "fix"), reserve(user.id, "polish")]);
            await Promise.all(runs.map((r, n) => (r.ok ? ((i + n) % 3 === 0 ? capture(r.reservation.id) : releaseReservation(r.reservation.id, "failed")) : null)));
        }
        expect(await historySum(user.id)).toEqual(await balance(user.id));
    });

    it("cannot be edited or removed", async () => {
        const user = await createUser({ credits: 10 });
        await reserve(user.id);
        await expect(db.creditTransaction.deleteMany({ where: { userId: user.id } })).rejects.toThrow();
        await expect(db.creditTransaction.updateMany({ where: { userId: user.id }, data: { amount: 1 } })).rejects.toThrow();
    });
});

describe("token use and daily limits", () => {
    it("records each call", async () => {
        const user = await createUser();
        await withUsageTracking({ userId: user.id, requestId: "r1" }, async () => {
            await Promise.resolve();
            recordTokens("generate", "m", { promptTokenCount: 5, candidatesTokenCount: 7 });
        });
        expect(await db.aiUsage.findFirst({ where: { userId: user.id } })).toMatchObject({ inputTokens: 5, outputTokens: 7 });
    });

    it("stops at ten a day even when requests arrive together, and gives failures back", async () => {
        const user = await createUser({ plan: "pro" });
        const claims = await Promise.all(Array.from({ length: 14 }, () => claimDailyRun(user.id, "research")));
        const won = claims.filter((c) => c.ok);
        expect(won).toHaveLength(10);
        expect(claims.find((c) => !c.ok)).toMatchObject({ response: { status: 429 } });
        await won[0].giveBack();
        expect((await claimDailyRun(user.id, "research")).ok).toBe(true);
    });
});

describe("database security", () => {
    it("has row-level security on every public table", async () => {
        const open = await db.$queryRaw<unknown[]>`
            SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE nspname = 'public' AND relkind = 'r' AND NOT relrowsecurity AND relname LIKE ANY (ARRAY['Auth%','Credit%','AiUsage','Subscription','Payment','StripeEvent'])`;
        expect(open).toEqual([]);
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

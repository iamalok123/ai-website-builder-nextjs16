import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/prisma";
import setupEvents from "@/scripts/stripe-events.json";
import { balance, createUser, historySum, dropLeftovers } from "./helpers";

beforeAll(dropLeftovers);

/** A small stand-in for Stripe that keeps its own state, like the real one. */
const state = {
    sessions: new Map<string, Record<string, unknown>>(),
    subs: new Map<string, Record<string, unknown>>(),
    invoices: new Map<string, Record<string, unknown>>(),
    charges: new Map<string, Record<string, unknown>>(),
    created: [] as Array<Record<string, unknown>>,
    portals: [] as Array<Record<string, unknown>>,
    down: false,
};
const PRICES: Record<string, { id: string; lookup_key: string; unit_amount: number; currency: string; product: string }> = {};
const get = (map: Map<string, Record<string, unknown>>) => async (id: string) => {
    if (state.down) throw new Error("Stripe is unreachable");
    const value = map.get(id);
    if (!value) throw new Error(`No such object ${id}`);
    return structuredClone(value);
};
const idem = new Map<string, { id: string; url?: string }>();
const fake = {
    prices: {
        list: async () => ({ data: Object.values(PRICES) }),
        create: async (p: { lookup_key: string; unit_amount: number }) =>
            (PRICES[`price_${p.lookup_key}`] = { id: `price_${p.lookup_key}`, currency: "usd", product: `prod_${p.lookup_key}`, ...p }),
        retrieve: async (id: string) => PRICES[id],
    },
    customers: {
        create: async (_p: unknown, o: { idempotencyKey: string }) => {
            if (!idem.has(o.idempotencyKey)) idem.set(o.idempotencyKey, { id: `cus_${randomUUID()}` });
            return idem.get(o.idempotencyKey);
        },
        retrieve: async (id: string) => ({ id }),
    },
    checkout: {
        sessions: {
            list: async () => ({ data: [] }),
            retrieve: get(state.sessions),
            create: async (p: Record<string, unknown>, o: { idempotencyKey: string }) => {
                const known = idem.get(o.idempotencyKey);
                if (known) return known;
                const session = { id: `cs_${randomUUID()}`, url: "https://checkout.stripe.test/x", livemode: false, status: "open", payment_status: "unpaid", ...p };
                state.created.push(session);
                state.sessions.set(session.id, session);
                idem.set(o.idempotencyKey, session);
                return session;
            },
        },
    },
    billingPortal: {
        configurations: { list: async () => ({ data: [] }), create: async () => ({ id: "bpc_1" }) },
        sessions: { create: async (p: Record<string, unknown>) => (state.portals.push(p), { url: "https://portal.stripe.test/x" }) },
    },
    subscriptions: { retrieve: get(state.subs) },
    invoices: { retrieve: get(state.invoices) },
    charges: { retrieve: get(state.charges) },
};
vi.mock("@/lib/billing/stripe", async (original) => ({
    ...(await original<object>()),
    getStripe: () => fake,
    isBillingConfigured: () => true,
}));

const { startCheckout, fulfilCheckout } = await import("@/lib/billing/checkout");
const { HANDLED_EVENTS, processStripeEvent } = await import("@/lib/billing/webhook");
const { getPrice } = await import("@/lib/billing/catalog");
const { reconcileBilling } = await import("@/lib/billing/reconcile");

const event = (type: string, object: unknown, id = `evt_${randomUUID()}`) =>
    ({ id, type, livemode: false, data: { object } }) as unknown as Stripe.Event;
const customer = () => createUser({ stripeCustomerId: `cus_${randomUUID()}` });
const now = () => Math.floor(Date.now() / 1000);

async function buyPack(userId: string, product: "pack_3" | "pack_5" | "pack_10" | "pack_20") {
    await startCheckout({ userId, product, returnTo: "/" });
    const session = state.created.at(-1)! as { id: string };
    const paid = { ...session, status: "complete", payment_status: "paid", payment_intent: `pi_${session.id}` };
    state.sessions.set(session.id, paid);
    return paid;
}

async function subscription(user: { stripeCustomerId: string | null }, plan: "standard" | "pro", status = "active") {
    const price = await getPrice(plan);
    const id = `sub_${randomUUID()}`;
    const set = (patch: { plan?: "standard" | "pro"; status?: string } = {}) => {
        const p = patch.plan ? PRICES[`price_zephyre_${patch.plan}_monthly_v1`] : price;
        state.subs.set(id, {
            id,
            customer: user.stripeCustomerId,
            status: patch.status ?? status,
            cancel_at_period_end: false,
            cancel_at: null,
            canceled_at: null,
            items: { data: [{ price: p, current_period_start: now(), current_period_end: now() + 2_592_000 }] },
        });
    };
    set();
    return { id, set };
}

async function invoice(user: { stripeCustomerId: string | null }, sub: string, plan: "standard" | "pro", extra: { reason?: string; amount?: number } = {}) {
    const price = await getPrice(plan);
    const id = `in_${randomUUID()}`;
    state.invoices.set(id, {
        id,
        customer: user.stripeCustomerId,
        status: "paid",
        billing_reason: extra.reason ?? "subscription_create",
        amount_paid: extra.amount ?? price.unit_amount,
        currency: "usd",
        parent: { subscription_details: { subscription: sub } },
        payments: { data: [{ payment: { payment_intent: `pi_${id}` } }] },
        lines: { data: [{ amount: extra.amount ?? price.unit_amount, pricing: { price_details: { price: price.id } } }] },
    });
    return id;
}

beforeEach(() => {
    state.created.length = 0;
    state.portals.length = 0;
    state.down = false;
});

describe("credit packs", () => {
    it("charges the price on our site, and asks for the details an Indian account needs", async () => {
        const user = await customer();
        for (const product of ["pack_5", "standard"] as const) {
            await startCheckout({ userId: user.id, product, returnTo: "/" });
            expect(state.created.at(-1)).toMatchObject({
                adaptive_pricing: { enabled: false },
                billing_address_collection: "required",
                customer_update: { name: "auto", address: "auto" },
            });
        }
        expect(state.created.at(-2)).toMatchObject({ payment_intent_data: { description: "140 Zephyre credits" } });
    });

    it.each([["pack_3", 80], ["pack_5", 140], ["pack_10", 300], ["pack_20", 640]] as const)("%s delivers %i bought credits", async (pack, credits) => {
        const user = await customer();
        const session = await buyPack(user.id, pack);
        await fulfilCheckout(session.id);
        expect(await balance(user.id)).toEqual({ credits, purchased: credits });
    });

    it("delivers once when the webhook and the return page arrive together", async () => {
        const user = await customer();
        const session = await buyPack(user.id, "pack_3");
        await Promise.all([
            fulfilCheckout(session.id, user.id),
            fulfilCheckout(session.id, user.id),
            processStripeEvent(event("checkout.session.completed", { id: session.id })),
            processStripeEvent(event("checkout.session.completed", { id: session.id })),
        ]);
        for (let i = 0; i < 5; i++) await fulfilCheckout(session.id, user.id);
        expect((await balance(user.id)).credits).toBe(80);
    });

    it("gives nothing before payment, and nothing to someone else", async () => {
        const [user, other] = [await customer(), await customer()];
        await startCheckout({ userId: user.id, product: "pack_3", returnTo: "/" });
        const open = state.created[0] as { id: string };
        expect((await fulfilCheckout(open.id)).status).toBe("unpaid");
        const session = await buyPack(user.id, "pack_5");
        expect((await fulfilCheckout(session.id, other.id)).status).toBe("unknown");
        expect((await balance(other.id)).credits).toBe(0);
    });

    it("shares one Stripe page and one customer between two clicks", async () => {
        const user = await createUser();
        await Promise.all([1, 2].map(() => startCheckout({ userId: user.id, product: "pack_3", returnTo: "/" })));
        expect(new Set(state.created.map((s) => s.customer)).size).toBe(1);
        expect(await db.payment.count({ where: { userId: user.id } })).toBeLessThanOrEqual(2);
    });

    it("removes refunded credits once, and never below what is left", async () => {
        const user = await customer();
        const session = await buyPack(user.id, "pack_10");
        await fulfilCheckout(session.id);
        const charge = { id: `ch_${randomUUID()}`, payment_intent: session.payment_intent, amount_refunded: 500 };
        state.charges.set(charge.id, charge);
        await Promise.all([1, 2].map(() => processStripeEvent(event("charge.refunded", { id: charge.id }))));
        expect((await balance(user.id)).credits).toBe(150);
        state.charges.set(charge.id, { ...charge, amount_refunded: 1000 });
        await db.user.update({ where: { id: user.id }, data: { credits: 20, purchasedCredits: 20 } });
        await processStripeEvent(event("charge.refunded", { id: charge.id }));
        expect(await balance(user.id)).toEqual({ credits: 0, purchased: 0 });
        expect((await db.payment.findFirstOrThrow({ where: { userId: user.id } })).status).toBe("refunded");
    });
});

describe("plans", () => {
    it("turns the plan on and refills once, whatever order events arrive in", async () => {
        const user = await customer();
        const sub = await subscription(user, "standard");
        const inv = await invoice(user, sub.id, "standard");
        await processStripeEvent(event("invoice.paid", { id: inv }));
        await processStripeEvent(event("customer.subscription.created", { id: sub.id }));
        await processStripeEvent(event("invoice.paid", { id: inv }));
        expect(await balance(user.id)).toEqual({ credits: 500, purchased: 0 });
        expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).plan).toBe("standard");
    });

    it("refills on renewal and keeps bought credits", async () => {
        const user = await createUser({ stripeCustomerId: `cus_${randomUUID()}`, credits: 100, purchasedCredits: 80 });
        const sub = await subscription(user, "standard");
        await processStripeEvent(event("invoice.paid", { id: await invoice(user, sub.id, "standard", { reason: "subscription_cycle" }) }));
        expect(await balance(user.id)).toEqual({ credits: 580, purchased: 80 });
    });

    it("upgrades to Pro for a full month, but gives nothing for part of one", async () => {
        const user = await customer();
        const sub = await subscription(user, "standard");
        await processStripeEvent(event("invoice.paid", { id: await invoice(user, sub.id, "standard") }));
        sub.set({ plan: "pro" });
        await processStripeEvent(event("invoice.paid", { id: await invoice(user, sub.id, "pro", { reason: "subscription_update", amount: 90 }) }));
        expect((await balance(user.id)).credits).toBe(500);
        await processStripeEvent(event("invoice.paid", { id: await invoice(user, sub.id, "pro", { reason: "subscription_update" }) }));
        expect((await balance(user.id)).credits).toBe(1500);
    });

    it("keeps the plan while a card is retried, then moves to Free with credits kept", async () => {
        const user = await createUser({ stripeCustomerId: `cus_${randomUUID()}`, credits: 300, purchasedCredits: 80 });
        const sub = await subscription(user, "pro", "past_due");
        await processStripeEvent(event("customer.subscription.updated", { id: sub.id }));
        expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).plan).toBe("pro");
        sub.set({ status: "canceled" });
        await processStripeEvent(event("customer.subscription.deleted", { id: sub.id }));
        expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ plan: "free", credits: 300 });
    });

    it("does not end a month that was paid before the move", async () => {
        const user = await createUser({ stripeCustomerId: `cus_${randomUUID()}`, plan: "standard", legacyPlanUntil: new Date(Date.now() + 1e9) });
        const sub = await subscription(user, "pro", "incomplete");
        await processStripeEvent(event("customer.subscription.created", { id: sub.id }));
        expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).plan).toBe("standard");
    });

    it("opens the portal instead of selling a second plan", async () => {
        const user = await customer();
        const sub = await subscription(user, "standard");
        await processStripeEvent(event("customer.subscription.created", { id: sub.id }));
        expect(await startCheckout({ userId: user.id, product: "pro", returnTo: "/" })).toContain("portal");
        expect(state.created).toHaveLength(0);
    });
});

describe("webhook records", () => {
    it("handles exactly the events the setup script asks Stripe for", () => {
        expect([...HANDLED_EVENTS].sort()).toEqual([...setupEvents].sort());
    });

    it("asks for a retry when something fails, then finishes", async () => {
        const user = await customer();
        const session = await buyPack(user.id, "pack_3");
        const evt = event("checkout.session.completed", { id: session.id });
        state.down = true;
        await expect(processStripeEvent(evt)).rejects.toThrow();
        state.down = false;
        expect(await processStripeEvent(evt)).toBe("processed");
        expect(await processStripeEvent(evt)).toBe("duplicate");
        expect((await balance(user.id)).credits).toBe(80);
    });

    it("records unknown events and unknown customers without failing", async () => {
        expect(await processStripeEvent(event("product.created", { id: "prod_1" }))).toBe("ignored");
        const sub = await subscription({ stripeCustomerId: "cus_nobody" }, "pro");
        expect(await processStripeEvent(event("customer.subscription.created", { id: sub.id }))).toBe("processed");
    });

    it("delivers a payment whose message never arrived", async () => {
        const user = await customer();
        const session = await buyPack(user.id, "pack_5");
        await db.payment.updateMany({ where: { checkoutSessionId: session.id }, data: { createdAt: new Date(Date.now() - 7_200_000) } });
        await reconcileBilling();
        expect(await balance(user.id)).toEqual(await historySum(user.id));
        expect((await balance(user.id)).credits).toBe(140);
    });
});

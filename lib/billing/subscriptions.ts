import "server-only";
import type Stripe from "stripe";
import { db } from "@/lib/prisma";
import { lockAccount, type Tx } from "@/lib/credits/account";
import { grantPlanCredits } from "@/lib/credits/grants";
import { planFromLookupKey } from "@/lib/billing/catalog";
import { ENTITLING_STATUSES, isEntitling } from "@/lib/billing/status";
import { getStripe, idOf } from "@/lib/billing/stripe";
import { toPlan, type PaidPlan, type Plan } from "@/lib/plans/catalog";
import { comparePlans } from "@/lib/plans/entitlements";

/** Stripe is asked while the user's row is locked, so an older answer can never overwrite a newer one. */
const SYNC_TX_OPTIONS = { maxWait: 10_000, timeout: 45_000 } as const;

function planItem(subscription: Stripe.Subscription): { item: Stripe.SubscriptionItem; plan: PaidPlan } | null {
    for (const item of subscription.items.data) {
        const plan = planFromLookupKey(item.price.lookup_key);
        if (plan) return { item, plan };
    }
    return null;
}

/** Finds our user from the Stripe customer, never from data a browser could influence. */
export async function userIdForCustomer(customer: string | { id: string } | null | undefined): Promise<string | null> {
    const id = idOf(customer);
    if (!id) return null;
    const user = await db.user.findUnique({ where: { stripeCustomerId: id }, select: { id: true } });
    return user?.id ?? null;
}

/** The best plan any live subscription gives, or what is left of a month paid before the move to Stripe. */
async function currentPlan(tx: Tx, userId: string, now = new Date()): Promise<{ plan: Plan; fromStripe: boolean }> {
    const live = await tx.subscription.findMany({
        where: { userId, status: { in: [...ENTITLING_STATUSES] } },
        select: { plan: true },
    });
    if (live.length > 0) {
        const best = live.map((s) => toPlan(s.plan)).reduce((a, b) => (comparePlans(b, a) > 0 ? b : a));
        return { plan: best, fromStripe: true };
    }
    const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { plan: true, legacyPlanUntil: true },
    });
    const legacy = user.legacyPlanUntil !== null && user.legacyPlanUntil > now;
    return { plan: legacy ? toPlan(user.plan) : "free", fromStripe: false };
}

/** Copies a subscription from Stripe and updates the user's plan. Safe to repeat, in any order. */
export async function syncSubscription(subscriptionId: string): Promise<Plan | null> {
    const stripe = getStripe();
    const first = await stripe.subscriptions.retrieve(subscriptionId);
    const userId = await userIdForCustomer(first.customer);
    if (!userId || !planItem(first)) return null;

    return db.$transaction(async (tx) => {
        const account = await lockAccount(tx, userId);
        if (!account) return null;
        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        const match = planItem(subscription);
        if (!match) return null;
        const { item, plan } = match;
        const data = {
            plan,
            status: subscription.status,
            stripePriceId: item.price.id,
            // Stripe keeps billing dates on the item, not on the subscription.
            currentPeriodStart: new Date(item.current_period_start * 1000),
            currentPeriodEnd: new Date(item.current_period_end * 1000),
            cancelAtPeriodEnd: subscription.cancel_at_period_end || subscription.cancel_at !== null,
            canceledAt: subscription.canceled_at ? new Date(subscription.canceled_at * 1000) : null,
        };
        await tx.subscription.upsert({
            where: { stripeId: subscription.id },
            create: { userId, stripeId: subscription.id, ...data },
            update: data,
        });
        const current = await currentPlan(tx, userId);
        await tx.user.update({
            where: { id: userId },
            data: { plan: current.plan, ...(current.fromStripe ? { legacyPlanUntil: null } : {}) },
            select: { id: true },
        });
        // Runs the Free refill when a plan just ended.
        await lockAccount(tx, userId);
        return current.plan;
    }, SYNC_TX_OPTIONS);
}

const REFILL_REASONS = new Set(["subscription_create", "subscription_cycle", "subscription_update"]);

/** Refills monthly credits for a paid invoice, once. */
export async function applyPaidInvoice(invoiceId: string): Promise<void> {
    const invoice = await getStripe().invoices.retrieve(invoiceId, { expand: ["payments"] });
    const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
    if (invoice.status !== "paid" || !subscriptionId) return;

    // Copy the plan first, so a renewal that arrives before its subscription still works.
    await syncSubscription(subscriptionId);
    if (!REFILL_REASONS.has(invoice.billing_reason ?? "")) return;
    const userId = await userIdForCustomer(invoice.customer);
    if (!userId) return;

    const plan = await fullMonthPlan(invoice);
    const paymentIntent = invoice.payments?.data.map((p) => idOf(p.payment.payment_intent)).find(Boolean) ?? null;
    await db.$transaction(async (tx) => {
        const account = await lockAccount(tx, userId);
        if (!account) return;
        const payment = await tx.payment.upsert({
            where: { stripeInvoiceId: invoice.id! },
            create: {
                userId,
                kind: "plan",
                status: "paid",
                productKey: plan ?? account.plan,
                amountCents: invoice.amount_paid,
                currency: invoice.currency,
                stripeInvoiceId: invoice.id,
                stripePaymentIntentId: paymentIntent,
                paidAt: new Date(),
            },
            update: {},
            select: { id: true },
        });
        if (plan) await grantPlanCredits(tx, account, { plan, key: `invoice:${invoice.id}`, paymentId: payment.id });
    }, SYNC_TX_OPTIONS);
}

/**
 * The plan whose full month is on this invoice. A line for only part of a month gives no
 * refill, so switching plans back and forth can never earn cheap credits.
 */
async function fullMonthPlan(invoice: Stripe.Invoice): Promise<PaidPlan | null> {
    for (const line of invoice.lines.data) {
        const priceId = idOf(line.pricing?.price_details?.price);
        if (!priceId || line.amount <= 0) continue;
        const price = await getStripe().prices.retrieve(priceId);
        const plan = planFromLookupKey(price.lookup_key);
        if (plan && price.unit_amount !== null && line.amount >= price.unit_amount) return plan;
    }
    return null;
}

export async function findLiveSubscription(userId: string) {
    const rows = await db.subscription.findMany({
        where: { userId, status: { in: [...ENTITLING_STATUSES] } },
        orderBy: { createdAt: "desc" },
        take: 1,
    });
    return rows.find((row) => isEntitling(row.status)) ?? null;
}

import "server-only";
import type Stripe from "stripe";
import { db } from "@/lib/prisma";
import { appUrlFrom } from "@/lib/auth/mode";
import { safeReturnPath } from "@/lib/auth/return-path";
import { amountCents, getPrice } from "@/lib/billing/catalog";
import { getOrCreateCustomer } from "@/lib/billing/customer";
import { createPortalUrl } from "@/lib/billing/portal";
import { getStripe, idOf } from "@/lib/billing/stripe";
import { applyPaidInvoice, findLiveSubscription, syncSubscription, userIdForCustomer } from "@/lib/billing/subscriptions";
import { CREDIT_TX_OPTIONS, lockAccount } from "@/lib/credits/account";
import { grantPackCredits } from "@/lib/credits/grants";
import { CREDIT_PACKS, isPackKey, type ProductKey } from "@/lib/plans/catalog";

/** Clicks inside the same few seconds share one Stripe page. */
const DOUBLE_CLICK_MS = 10_000;
const SESSION_LIFETIME_S = 60 * 60;

export function siteUrl(): string {
    return appUrlFrom(process.env) ?? "http://localhost:3000";
}

/** Returns the Stripe page to send the user to. The browser only names the product; prices stay here. */
export async function startCheckout(input: { userId: string; product: ProductKey; returnTo: string }): Promise<string> {
    const { userId, product } = input;
    const returnPath = safeReturnPath(input.returnTo, "/");

    if (!isPackKey(product)) {
        const live = await findLiveSubscription(userId);
        // A second subscription would be billed twice, so plan changes go through the portal.
        if (live) return createPortalUrl({ userId, returnUrl: siteUrl() + returnPath, changePlanOf: live.stripeId });
    }

    const stripe = getStripe();
    const [customer, price] = await Promise.all([getOrCreateCustomer(userId), getPrice(product)]);
    const click = Math.floor(Date.now() / DOUBLE_CLICK_MS);

    if (!isPackKey(product)) {
        // Only one open plan checkout at a time, so two tabs can't both subscribe.
        const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 20 });
        await Promise.all(
            open.data
                .filter((s) => s.mode === "subscription" && s.metadata?.click !== String(click))
                .map((s) => stripe.checkout.sessions.expire(s.id).catch(() => undefined))
        );
    }

    const back = new URL("/billing/return", siteUrl());
    back.searchParams.set("next", returnPath);
    const metadata = { userId, product, click: String(click) };
    const session = await stripe.checkout.sessions.create(
        {
            mode: isPackKey(product) ? "payment" : "subscription",
            customer,
            client_reference_id: userId,
            line_items: [{ price: price.id, quantity: 1 }],
            metadata,
            // Stripe accounts in India can only charge cards from other countries with a name,
            // an address and a description. Saved on the customer, so renewals have them too.
            billing_address_collection: "required",
            // Otherwise Stripe shows a converted price with a fee on top, not the price on our site.
            adaptive_pricing: { enabled: false },
            customer_update: { name: "auto", address: "auto" },
            ...(isPackKey(product)
                ? { payment_intent_data: { metadata, description: `${CREDIT_PACKS[product].credits} Zephyre credits` } }
                : { subscription_data: { metadata } }),
            // Stripe replaces this placeholder, so it must not be URL-encoded.
            success_url: `${back.toString()}&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: siteUrl() + returnPath,
            expires_at: Math.floor((click * DOUBLE_CLICK_MS) / 1000) + SESSION_LIFETIME_S,
        },
        { idempotencyKey: `checkout:${userId}:${product}:${click}` }
    );
    if (!session.url) throw new Error("Stripe returned no checkout page");

    if (isPackKey(product)) {
        // Saved now, so changing a pack later never affects a purchase that is under way.
        await db.payment.createMany({
            data: [packPayment(session, userId, product, "pending")],
            skipDuplicates: true,
        });
    }
    return session.url;
}

function packPayment(session: Stripe.Checkout.Session, userId: string, product: keyof typeof CREDIT_PACKS, status: string) {
    return {
        userId,
        kind: "pack",
        status,
        productKey: product,
        creditsGranted: CREDIT_PACKS[product].credits,
        amountCents: session.amount_total ?? amountCents(product),
        checkoutSessionId: session.id,
    };
}

export type FulfilResult =
    | { status: "paid"; kind: "pack"; credits: number }
    | { status: "paid"; kind: "plan" }
    | { status: "processing" | "unpaid" | "unknown" };

/**
 * Delivers what was paid for. The webhook and the return page both call this, in any
 * order and any number of times. The credits arrive once.
 */
export async function fulfilCheckout(sessionId: string, expectedUserId?: string): Promise<FulfilResult> {
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    if (session.livemode) return { status: "unknown" };
    const userId = await userIdForCustomer(session.customer);
    if (!userId || (expectedUserId && userId !== expectedUserId)) return { status: "unknown" };

    if (session.status === "expired") {
        await markPayment(session.id, "expired");
        return { status: "unpaid" };
    }
    if (session.payment_status === "unpaid") {
        return { status: session.status === "complete" ? "processing" : "unpaid" };
    }

    if (session.mode === "subscription") {
        const subscriptionId = idOf(session.subscription);
        if (!subscriptionId) return { status: "processing" };
        await syncSubscription(subscriptionId);
        const invoiceId = idOf(session.invoice);
        if (invoiceId) await applyPaidInvoice(invoiceId);
        return { status: "paid", kind: "plan" };
    }

    const product = session.metadata?.product ?? "";
    if (session.mode !== "payment" || !isPackKey(product)) return { status: "unknown" };
    const credits = await db.$transaction(async (tx) => {
        const account = await lockAccount(tx, userId);
        if (!account) throw new Error("Paid checkout for a missing account");
        const payment = await tx.payment.upsert({
            where: { checkoutSessionId: session.id },
            create: packPayment(session, userId, product, "pending"),
            update: {},
        });
        if (payment.status === "pending" || payment.status === "expired" || payment.status === "failed") {
            await tx.payment.update({
                where: { id: payment.id },
                data: { status: "paid", paidAt: new Date(), stripePaymentIntentId: idOf(session.payment_intent) },
                select: { id: true },
            });
        }
        await grantPackCredits(tx, account, {
            credits: payment.creditsGranted,
            checkoutSessionId: session.id,
            paymentId: payment.id,
            note: payment.productKey,
        });
        return payment.creditsGranted;
    }, CREDIT_TX_OPTIONS);
    return { status: "paid", kind: "pack", credits };
}

export async function markPayment(checkoutSessionId: string, status: "expired" | "failed"): Promise<void> {
    await db.payment.updateMany({ where: { checkoutSessionId, status: "pending" }, data: { status } });
}

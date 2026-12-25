import "server-only";
import type Stripe from "stripe";
import { db } from "@/lib/prisma";
import { fulfilCheckout, markPayment } from "@/lib/billing/checkout";
import { applyRefund } from "@/lib/billing/refunds";
import { idOf } from "@/lib/billing/stripe";
import { applyPaidInvoice, syncSubscription } from "@/lib/billing/subscriptions";

type Handler = (id: string, event: Stripe.Event) => Promise<unknown>;

/**
 * Stripe does not promise order, so every handler takes only the ID from the event and
 * asks Stripe for the current state. Each one can run twice without doing anything twice.
 */
const HANDLERS: Partial<Record<Stripe.Event["type"], Handler>> = {
    "checkout.session.completed": (id) => fulfilCheckout(id),
    "checkout.session.async_payment_succeeded": (id) => fulfilCheckout(id),
    "checkout.session.async_payment_failed": (id) => markPayment(id, "failed"),
    "checkout.session.expired": (id) => markPayment(id, "expired"),
    "invoice.paid": (id) => applyPaidInvoice(id),
    "invoice.payment_failed": async (_id, event) => {
        const invoice = event.data.object as Stripe.Invoice;
        const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
        if (subscriptionId) await syncSubscription(subscriptionId);
    },
    "customer.subscription.created": (id) => syncSubscription(id),
    "customer.subscription.updated": (id) => syncSubscription(id),
    "customer.subscription.deleted": (id) => syncSubscription(id),
    "charge.refunded": (id) => applyRefund(id),
    "charge.dispute.created": async (_id, event) => {
        const chargeId = idOf((event.data.object as Stripe.Dispute).charge);
        if (chargeId) await applyRefund(chargeId, { disputed: true });
    },
};

export const HANDLED_EVENTS = Object.keys(HANDLERS);

/** Handles one verified event. Throws when it should be sent again. */
export async function processStripeEvent(event: Stripe.Event): Promise<"processed" | "duplicate" | "ignored"> {
    const seen = await db.stripeEvent.findUnique({ where: { id: event.id }, select: { status: true } });
    if (seen && seen.status !== "failed") return "duplicate";

    const objectId = (event.data.object as { id?: string }).id ?? "";
    const handler = HANDLERS[event.type];
    const record = async (status: "processed" | "ignored" | "failed", error: string | null) => {
        const outcome = { status, error, processedAt: new Date() };
        // Two copies of one event can finish together, so a taken ID is not an error.
        const created = await db.stripeEvent.createMany({
            data: [{ id: event.id, type: event.type, objectId, ...outcome }],
            skipDuplicates: true,
        });
        if (created.count === 1) return;
        await db.stripeEvent.updateMany({
            where: { id: event.id, status: "failed" },
            data: { ...outcome, attempts: { increment: 1 } },
        });
    };

    if (!handler) {
        await record("ignored", null);
        return "ignored";
    }
    try {
        await handler(objectId, event);
    } catch (err) {
        const message = err instanceof Error ? err.message.slice(0, 300) : "unknown error";
        await record("failed", message).catch(() => undefined);
        throw err;
    }
    await record("processed", null);
    return "processed";
}

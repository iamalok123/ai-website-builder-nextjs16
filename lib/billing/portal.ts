import "server-only";
import { getPrice } from "@/lib/billing/catalog";
import { getOrCreateCustomer } from "@/lib/billing/customer";
import { getStripe, idOf } from "@/lib/billing/stripe";

const CONFIG_TAG = "zephyre-v1";
let configurationId: Promise<string> | undefined;

/**
 * Stripe's own page for cards, invoices, plan changes and cancelling.
 *
 * Upgrades start a new month and are paid at once. Without that, someone could upgrade on
 * the last day for a few cents and still receive a full month of credits. Downgrades and
 * cancellations wait for the end of the paid month.
 */
async function portalConfiguration(): Promise<string> {
    const stripe = getStripe();
    const existing = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
    const ours = existing.data.find((c) => c.metadata?.app === CONFIG_TAG);
    if (ours) return ours.id;

    const [standard, pro] = await Promise.all([getPrice("standard"), getPrice("pro")]);
    const created = await stripe.billingPortal.configurations.create(
        {
            metadata: { app: CONFIG_TAG },
            features: {
                customer_update: { enabled: true, allowed_updates: ["email", "name", "address"] },
                invoice_history: { enabled: true },
                payment_method_update: { enabled: true },
                subscription_cancel: { enabled: true, mode: "at_period_end" },
                subscription_update: {
                    enabled: true,
                    default_allowed_updates: ["price"],
                    billing_cycle_anchor: "now",
                    proration_behavior: "always_invoice",
                    schedule_at_period_end: { conditions: [{ type: "decreasing_item_amount" }] },
                    products: [standard, pro].map((price) => ({ product: idOf(price.product)!, prices: [price.id] })),
                },
            },
        },
        { idempotencyKey: `portal-config:${CONFIG_TAG}:${standard.id}:${pro.id}` }
    );
    return created.id;
}

export async function createPortalUrl(input: {
    userId: string;
    returnUrl: string;
    /** Opens the plan picker for this subscription straight away. */
    changePlanOf?: string;
}): Promise<string> {
    configurationId ??= portalConfiguration().catch((err) => {
        configurationId = undefined;
        throw err;
    });
    const [customer, configuration] = await Promise.all([getOrCreateCustomer(input.userId), configurationId]);
    const session = await getStripe().billingPortal.sessions.create({
        customer,
        configuration,
        return_url: input.returnUrl,
        ...(input.changePlanOf
            ? { flow_data: { type: "subscription_update", subscription_update: { subscription: input.changePlanOf } } }
            : {}),
    });
    return session.url;
}

import "server-only";
import Stripe from "stripe";

/**
 * Payments run in Stripe's test mode only. A live key is refused here and live events are
 * refused in the webhook, so taking real money is always a deliberate code change.
 */
export class BillingUnavailableError extends Error {
    constructor(message = "Payments aren't available right now. Please try again later.") {
        super(message);
        this.name = "BillingUnavailableError";
    }
}

let client: Stripe | undefined;

/** `rkcs_test_` is the key of a sandbox made without a Stripe account. */
export function isBillingConfigured(): boolean {
    return /^(sk|rk|rkcs)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "");
}

export function getStripe(): Stripe {
    if (client) return client;
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new BillingUnavailableError("Payments are being set up. Please check back soon.");
    if (!isBillingConfigured()) {
        console.error("[billing] STRIPE_SECRET_KEY is not a test key. Only test keys are accepted, such as sk_test_.");
        throw new BillingUnavailableError();
    }
    client = new Stripe(key, {
        apiVersion: "2026-12-16.endive",
        maxNetworkRetries: 2,
        timeout: 12_000,
        telemetry: false,
        appInfo: { name: "ai-website-builder" },
    });
    return client;
}

export function idOf(value: string | { id: string } | null | undefined): string | null {
    return typeof value === "string" ? value : (value?.id ?? null);
}

export function isMissing(err: unknown): boolean {
    return err instanceof Stripe.errors.StripeInvalidRequestError && err.code === "resource_missing";
}

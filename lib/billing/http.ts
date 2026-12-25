import "server-only";
import { BillingUnavailableError } from "@/lib/billing/stripe";
import { siteUrl } from "@/lib/billing/checkout";

/** Opening the payment page many times in a row is never a person. Counted per account. */
export const BILLING_LIMIT = [{ max: 20, windowMs: 10 * 60 * 1000 }];

/** Payment routes only accept requests made by our own pages. */
export function isSameOrigin(req: Request): boolean {
    const origin = req.headers.get("origin");
    if (!origin) return false;
    try {
        const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
        return origin === new URL(siteUrl()).origin || new URL(origin).host === host;
    } catch {
        return false;
    }
}

export function billingError(err: unknown, context: string): Response {
    if (err instanceof BillingUnavailableError) {
        return Response.json({ code: "BILLING_UNAVAILABLE", message: err.message }, { status: 503 });
    }
    console.error(`[billing] ${context} failed:`, err instanceof Error ? err.message : err);
    return Response.json({ message: "Couldn't reach the payment page. Please try again." }, { status: 502 });
}

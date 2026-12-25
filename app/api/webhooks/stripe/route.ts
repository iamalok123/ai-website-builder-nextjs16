import type Stripe from "stripe";
import { getStripe, isBillingConfigured } from "@/lib/billing/stripe";
import { processStripeEvent } from "@/lib/billing/webhook";
import { readBodyText } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1024 * 1024;

export async function POST(req: Request) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret || !isBillingConfigured()) return new Response("Payments are not set up", { status: 503 });

    // The signature covers the exact bytes, so the body must not be parsed first.
    const signature = req.headers.get("stripe-signature");
    const payload = signature ? await readBodyText(req, MAX_BODY_BYTES) : null;
    if (!signature || payload === null) return new Response("Bad request", { status: 400 });

    let event: Stripe.Event;
    try {
        event = getStripe().webhooks.constructEvent(payload, signature, secret);
    } catch {
        return new Response("Invalid signature", { status: 400 });
    }
    if (event.livemode) return new Response("Live events are not accepted", { status: 400 });

    try {
        return Response.json({ received: true, result: await processStripeEvent(event) });
    } catch (err) {
        console.error(`[billing] ${event.type} failed:`, err instanceof Error ? err.message : err);
        // Stripe sends the event again.
        return new Response("Please retry", { status: 500 });
    }
}

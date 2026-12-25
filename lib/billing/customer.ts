import "server-only";
import { db } from "@/lib/prisma";
import { getStripe, isMissing } from "@/lib/billing/stripe";

/** Finds or creates the Stripe customer. Two clicks at once still give one customer. */
export async function getOrCreateCustomer(userId: string): Promise<string> {
    const stripe = getStripe();
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { stripeCustomerId: true } });
    let attemptKey = `customer:${userId}`;
    if (user.stripeCustomerId) {
        try {
            const existing = await stripe.customers.retrieve(user.stripeCustomerId);
            if (!existing.deleted) return existing.id;
        } catch (err) {
            // Happens after switching to another Stripe sandbox.
            if (!isMissing(err)) throw err;
        }
        attemptKey += `:after:${user.stripeCustomerId}`;
    }
    // Only our own ID goes to Stripe. The person types their email on Stripe's page.
    const customer = await stripe.customers.create({ metadata: { userId } }, { idempotencyKey: attemptKey });
    await db.user.update({ where: { id: userId }, data: { stripeCustomerId: customer.id }, select: { id: true } });
    return customer.id;
}

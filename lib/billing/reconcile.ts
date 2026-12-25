import "server-only";
import { db } from "@/lib/prisma";
import { fulfilCheckout, markPayment } from "@/lib/billing/checkout";
import { ENTITLING_STATUSES } from "@/lib/billing/status";
import { isBillingConfigured, isMissing } from "@/lib/billing/stripe";
import { syncSubscription } from "@/lib/billing/subscriptions";

const HOUR_MS = 60 * 60 * 1000;
const BATCH = 50;

/**
 * Daily safety net for messages that never arrived: finishes old payments, re-checks plans
 * past their end date and compares every balance with its history.
 */
export async function reconcileBilling(now = Date.now()) {
    const result = { payments: 0, subscriptions: 0, balanceMismatches: 0, errors: 0 };

    if (isBillingConfigured()) {
        const pending = await db.payment.findMany({
            where: { status: "pending", checkoutSessionId: { not: null }, createdAt: { lt: new Date(now - HOUR_MS) } },
            select: { checkoutSessionId: true },
            orderBy: { createdAt: "asc" },
            take: BATCH,
        });
        for (const { checkoutSessionId } of pending) {
            try {
                await fulfilCheckout(checkoutSessionId!);
                result.payments++;
            } catch (err) {
                // A session from another Stripe sandbox can never be paid here.
                if (isMissing(err)) await markPayment(checkoutSessionId!, "expired");
                else result.errors++;
            }
        }

        const overdue = await db.subscription.findMany({
            where: {
                status: { in: [...ENTITLING_STATUSES] },
                currentPeriodEnd: { lt: new Date(now - 24 * HOUR_MS) },
            },
            select: { stripeId: true },
            take: BATCH,
        });
        for (const { stripeId } of overdue) {
            try {
                await syncSubscription(stripeId);
                result.subscriptions++;
            } catch {
                result.errors++;
            }
        }
    }

    const mismatches = await db.$queryRaw<Array<{ id: string }>>`
        SELECT u."id" FROM "User" u
        JOIN "CreditTransaction" t ON t."userId" = u."id"
        GROUP BY u."id", u."credits", u."purchasedCredits"
        HAVING sum(t."amount") <> u."credits" OR sum(t."purchasedAmount") <> u."purchasedCredits"
        LIMIT ${BATCH}`;
    result.balanceMismatches = mismatches.length;
    if (mismatches.length > 0) {
        // Reported, never corrected on its own: a person has to look at it.
        console.error("[billing] Balances that don't match their history:", mismatches.map((m) => m.id).join(", "));
    }
    return result;
}

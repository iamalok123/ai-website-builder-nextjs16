import "server-only";
import { db } from "@/lib/prisma";
import { getStripe, idOf } from "@/lib/billing/stripe";
import { CREDIT_TX_OPTIONS, lockAccount } from "@/lib/credits/account";
import { clawBackPackCredits } from "@/lib/credits/grants";

/**
 * Records a refund made in Stripe. For a pack it removes the same share of credits, but
 * only bought ones that are still unused. For a plan it only records the amount.
 */
export async function applyRefund(chargeId: string, options: { disputed?: boolean } = {}): Promise<void> {
    const charge = await getStripe().charges.retrieve(chargeId);
    const paymentIntentId = idOf(charge.payment_intent);
    if (!paymentIntentId) return;
    const found = await db.payment.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
        select: { id: true, userId: true },
    });
    if (!found) return;

    await db.$transaction(async (tx) => {
        const account = await lockAccount(tx, found.userId);
        if (!account) return;
        // Read again under the lock. Two refund events can arrive together.
        const payment = await tx.payment.findUniqueOrThrow({ where: { id: found.id } });
        const refunded = options.disputed ? payment.amountCents : Math.min(charge.amount_refunded, payment.amountCents);
        if (refunded <= payment.refundedCents) return;
        await tx.payment.update({
            where: { id: payment.id },
            data: {
                refundedCents: refunded,
                status: options.disputed ? "disputed" : refunded === payment.amountCents ? "refunded" : "partially_refunded",
            },
            select: { id: true },
        });
        if (payment.kind !== "pack" || payment.amountCents === 0) return;
        const share = (cents: number) => Math.floor((payment.creditsGranted * cents) / payment.amountCents);
        await clawBackPackCredits(tx, account, {
            credits: share(refunded) - share(payment.refundedCents),
            key: `refund:${payment.id}:${refunded}`,
            paymentId: payment.id,
        });
    }, CREDIT_TX_OPTIONS);
}

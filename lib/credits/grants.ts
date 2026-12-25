import "server-only";
import { PLANS, type PaidPlan } from "@/lib/plans/catalog";
import { applyCreditChange, refillMonthlyCredits, type CreditAccount, type Tx } from "@/lib/credits/account";

/** Credit changes caused by payments. Every one is keyed, so a repeated webhook does nothing. */

export function grantPlanCredits(
    tx: Tx,
    account: CreditAccount,
    input: { plan: PaidPlan; key: string; paymentId?: string }
): Promise<boolean> {
    return refillMonthlyCredits(
        tx,
        account,
        PLANS[input.plan].credits,
        { type: "plan_grant", idempotencyKey: input.key, paymentId: input.paymentId, note: input.plan },
        input.key
    );
}

export function grantPackCredits(
    tx: Tx,
    account: CreditAccount,
    input: { credits: number; checkoutSessionId: string; paymentId: string; note: string }
): Promise<boolean> {
    return applyCreditChange(tx, account, {
        type: "pack_purchase",
        amount: input.credits,
        purchasedAmount: input.credits,
        idempotencyKey: `checkout:${input.checkoutSessionId}`,
        paymentId: input.paymentId,
        note: input.note,
    });
}

/** Takes back refunded credits, but only bought ones that are still unused. */
export function clawBackPackCredits(
    tx: Tx,
    account: CreditAccount,
    input: { credits: number; key: string; paymentId: string }
): Promise<boolean> {
    const amount = Math.min(input.credits, account.purchased);
    return applyCreditChange(tx, account, {
        type: "refund_clawback",
        amount: -amount,
        purchasedAmount: -amount,
        idempotencyKey: input.key,
        paymentId: input.paymentId,
        note: amount < input.credits ? `${input.credits - amount} already used` : undefined,
    });
}

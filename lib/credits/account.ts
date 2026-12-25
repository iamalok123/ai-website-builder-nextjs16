import "server-only";
import { db } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";
import { PLANS, toPlan, type Plan } from "@/lib/plans/catalog";

export type Tx = Prisma.TransactionClient;

/** Old balances counted 1 credit per generation. New ones are ten times finer. */
export const CREDIT_SCALE = 10;

/** Credit transactions are short. Fail fast instead of holding one of the few pooled connections. */
export const CREDIT_TX_OPTIONS = { maxWait: 8_000, timeout: 10_000 } as const;

export interface CreditAccount {
    userId: string;
    credits: number;
    purchased: number;
    plan: Plan;
}

interface LockedRow {
    id: string;
    credits: number;
    purchasedCredits: number;
    creditScale: number;
    plan: string;
    legacyPlanUntil: Date | null;
    emailVerified: boolean;
    clerkId: string | null;
    lastCreditGrantKey: string | null;
}

export type CreditTransactionType =
    | "opening_balance"
    | "rescale"
    | "monthly_refill"
    | "plan_grant"
    | "pack_purchase"
    | "run_reserved"
    | "run_released"
    | "refund_clawback"
    | "adjustment";

export interface CreditChange {
    type: CreditTransactionType;
    /** Change to the total balance. */
    amount: number;
    /** The part of `amount` that belongs to bought credits. */
    purchasedAmount?: number;
    /** Applying the same key twice does nothing. */
    idempotencyKey: string;
    reservationId?: string;
    paymentId?: string;
    note?: string;
}

export function monthKey(now = new Date()): string {
    return now.toISOString().slice(0, 7);
}

export function freeRefillMarker(now = new Date()): string {
    return `refill:${monthKey(now)}`;
}

/**
 * The only function that writes a balance. The caller must hold the row lock from
 * `lockAccount`. Updates `account` in place and returns false when already applied.
 */
export async function applyCreditChange(
    tx: Tx,
    account: CreditAccount,
    change: CreditChange,
    userData: Prisma.UserUpdateInput = {}
): Promise<boolean> {
    const existing = await tx.creditTransaction.findUnique({
        where: { idempotencyKey: change.idempotencyKey },
        select: { id: true },
    });
    if (existing) return false;

    const credits = account.credits + change.amount;
    const purchased = account.purchased + (change.purchasedAmount ?? 0);
    if (credits < 0 || purchased < 0 || purchased > credits) {
        throw new Error(`Invalid credit change ${change.type}: ${credits} total, ${purchased} bought`);
    }

    await tx.user.update({
        where: { id: account.userId },
        data: { ...userData, credits, purchasedCredits: purchased },
        select: { id: true },
    });
    await tx.creditTransaction.create({
        data: {
            userId: account.userId,
            type: change.type,
            amount: change.amount,
            purchasedAmount: change.purchasedAmount ?? 0,
            balanceAfter: credits,
            purchasedAfter: purchased,
            idempotencyKey: change.idempotencyKey,
            reservationId: change.reservationId,
            paymentId: change.paymentId,
            note: change.note,
        },
        select: { id: true },
    });
    account.credits = credits;
    account.purchased = purchased;
    return true;
}

/**
 * Tops monthly credits up to `allowance`. Bought credits are left alone and a higher
 * balance is never reduced. A zero change is still recorded, which marks the period done.
 */
export async function refillMonthlyCredits(
    tx: Tx,
    account: CreditAccount,
    allowance: number,
    change: Pick<CreditChange, "type" | "idempotencyKey" | "paymentId" | "note">,
    marker?: string
): Promise<boolean> {
    const monthly = account.credits - account.purchased;
    return applyCreditChange(
        tx,
        account,
        { ...change, amount: Math.max(0, allowance - monthly) },
        marker ? { lastCreditGrantKey: marker } : {}
    );
}

function planHasLapsed(row: Pick<LockedRow, "plan" | "legacyPlanUntil">, now: Date): boolean {
    return row.plan !== "free" && row.legacyPlanUntil !== null && row.legacyPlanUntil <= now;
}

function isFreeRefillDue(
    row: Pick<LockedRow, "emailVerified" | "clerkId" | "lastCreditGrantKey">,
    plan: Plan,
    now: Date
): boolean {
    // Accounts that came from Clerk were verified there.
    const verified = row.emailVerified || row.clerkId !== null;
    return plan === "free" && verified && row.lastCreditGrantKey !== freeRefillMarker(now);
}

/**
 * Locks the user's row until the transaction ends, so credit changes for one person
 * run one after another, and brings the account up to date first: old scale, lapsed
 * plan, monthly refill.
 */
export async function lockAccount(tx: Tx, userId: string, now = new Date()): Promise<CreditAccount | null> {
    const rows = await tx.$queryRaw<LockedRow[]>`
        SELECT "id", "credits", "purchasedCredits", "creditScale", "plan", "legacyPlanUntil",
               "emailVerified", "clerkId", "lastCreditGrantKey"
        FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const row = rows[0];
    if (!row) return null;

    const account: CreditAccount = {
        userId: row.id,
        credits: row.credits,
        // The previous app version lowers `credits` only, so never trust a larger bought part.
        purchased: Math.min(row.purchasedCredits, row.credits),
        plan: toPlan(row.plan),
    };

    if (row.creditScale < CREDIT_SCALE) {
        const opening = account.credits;
        account.credits = 0;
        account.purchased = 0;
        await applyCreditChange(tx, account, {
            type: "opening_balance",
            amount: opening,
            idempotencyKey: `opening:${userId}`,
        });
        await applyCreditChange(
            tx,
            account,
            {
                type: "rescale",
                amount: opening * (CREDIT_SCALE - 1),
                idempotencyKey: `rescale:${userId}`,
                note: `1 old credit = ${CREDIT_SCALE} new credits`,
            },
            { creditScale: CREDIT_SCALE }
        );
    }

    if (planHasLapsed(row, now)) {
        account.plan = "free";
        await tx.user.update({
            where: { id: userId },
            data: { plan: "free", legacyPlanUntil: null },
            select: { id: true },
        });
    }

    if (isFreeRefillDue(row, account.plan, now)) {
        const marker = freeRefillMarker(now);
        const applied = await refillMonthlyCredits(
            tx,
            account,
            PLANS.free.credits,
            { type: "monthly_refill", idempotencyKey: `refill:free:${userId}:${monthKey(now)}` },
            marker
        );
        if (!applied) {
            // Already refilled this month, then the marker was replaced by a paid grant.
            await tx.user.update({
                where: { id: userId },
                data: { lastCreditGrantKey: marker },
                select: { id: true },
            });
        }
    }

    return account;
}

/**
 * Current balance and plan. Usually one read; the locking path only runs when
 * something is due (first visit after the switch, new month, lapsed plan).
 */
export async function getCreditAccount(userId: string, now = new Date()): Promise<CreditAccount | null> {
    const row = await db.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            credits: true,
            purchasedCredits: true,
            creditScale: true,
            plan: true,
            legacyPlanUntil: true,
            emailVerified: true,
            clerkId: true,
            lastCreditGrantKey: true,
        },
    });
    if (!row) return null;
    return settleAccountRow(row, now);
}

export type AccountRow = LockedRow;

/** Same as `getCreditAccount` for callers that already read the user's row. */
export async function settleAccountRow(row: AccountRow, now = new Date()): Promise<CreditAccount | null> {
    const plan = toPlan(row.plan);
    const upToDate =
        row.creditScale >= CREDIT_SCALE && !planHasLapsed(row, now) && !isFreeRefillDue(row, plan, now);
    if (upToDate) {
        return {
            userId: row.id,
            credits: row.credits,
            purchased: Math.min(row.purchasedCredits, row.credits),
            plan,
        };
    }
    return db.$transaction((tx) => lockAccount(tx, row.id, now), CREDIT_TX_OPTIONS);
}

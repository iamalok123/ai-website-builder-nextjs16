import { randomUUID } from "node:crypto";
import { db } from "@/lib/prisma";
import { freeRefillMarker } from "@/lib/credits/account";
import type { Prisma } from "@/lib/generated/prisma/client";

/** Adds a user whose free refill for this month is already done, unless told otherwise. */
export function createUser(data: Partial<Prisma.UserUncheckedCreateInput> = {}) {
    return db.user.create({
        data: {
            name: "Test",
            email: `${randomUUID()}@example.test`,
            emailVerified: true,
            credits: 0,
            creditScale: 10,
            lastCreditGrantKey: freeRefillMarker(),
            ...data,
        },
    });
}

export async function balance(userId: string) {
    const u = await db.user.findUniqueOrThrow({ where: { id: userId } });
    return { credits: u.credits, purchased: u.purchasedCredits };
}

export async function historySum(userId: string) {
    const r = await db.creditTransaction.aggregate({
        where: { userId },
        _sum: { amount: true, purchasedAmount: true },
    });
    return { credits: r._sum.amount ?? 0, purchased: r._sum.purchasedAmount ?? 0 };
}

/** The cleanup jobs take the oldest records first, so unfinished ones from earlier test runs would go before a new one. */
export async function dropLeftovers() {
    const user = { email: { endsWith: "@example.test" } };
    await db.creditReservation.deleteMany({ where: { status: "reserved", user } });
    await db.payment.deleteMany({ where: { status: "pending", user } });
}

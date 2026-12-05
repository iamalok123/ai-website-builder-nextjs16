import { db } from "@/lib/prisma";
import { checkUser } from "@/lib/checkUser";
import type { Plan } from "@/types/plans";

export type ClerkHasFn = ((params: { plan: string }) => boolean) | undefined;

export interface AuthorizedUserRecord {
    id: string;
    credits: number;
    plan: string;
}

export function resolveClerkPlan(has?: ClerkHasFn): Plan | null {
    if (typeof has !== "function") return null;
    if (has({ plan: "pro" })) return "pro";
    if (has({ plan: "standard" })) return "standard";
    return "free";
}

/**
 * Fetches the DB user verifying `userId` belongs to `clerkId`, and immediately
 * reconciles Clerk's active billing plan into Postgres if the DB record is missing
 * or stale (e.g., right after in-modal checkout before navigation/reload).
 */
export async function resolveAuthorizedUser(
    clerkId: string,
    userId: string,
    has?: ClerkHasFn
): Promise<AuthorizedUserRecord | null> {
    let user = await db.user.findUnique({
        where: { id: userId, clerkId },
        select: { id: true, credits: true, plan: true },
    });

    const livePlan = resolveClerkPlan(has);
    if (!user || (livePlan !== null && user.plan !== livePlan)) {
        const synced = await checkUser();
        if (synced && synced.id === userId) {
            user = {
                id: synced.id,
                credits: synced.credits,
                plan: synced.plan,
            };
        }
    }

    return user;
}

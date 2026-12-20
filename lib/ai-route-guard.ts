import { db } from "@/lib/prisma";
import { CREDIT_COST_PER_GENERATION } from "@/lib/constants";
import { aj, classifyArcjetDenial, warnIfArcjetUnconfigured } from "@/lib/arcjet";
import { resolveAuthorizedUser, type AuthorizedUserRecord, type ClerkHasFn } from "@/lib/user-sync";

export interface ArcjetGuardOptions {
    req: Request;
    clerkId: string;
    userId: string;
    workspaceId?: string | null;
    promptText: string;
    contextLabel: string;
    extraPayload?: Record<string, unknown>;
}

/**
 * Runs unified Arcjet protection (per-user token bucket rate limiting,
 * prompt injection detection, and credential leak scanning), failing open cleanly on SDK timeouts.
 */
export async function checkArcjetProtection(
    options: ArcjetGuardOptions
): Promise<Response | null> {
    const { req, clerkId, userId, workspaceId, promptText, contextLabel, extraPayload } = options;
    warnIfArcjetUnconfigured(contextLabel);

    if (!process.env.ARCJET_KEY) {
        return null;
    }

    try {
        const arcjetReq = new Request(req.url, {
            method: req.method,
            headers: req.headers,
            body: JSON.stringify({
                workspaceId: workspaceId ?? null,
                userId,
                ...(extraPayload || {}),
            }),
        });

        const decision = await aj.protect(arcjetReq, {
            requested: 1,
            userId: clerkId,
            detectPromptInjectionMessage: promptText,
            sensitiveInfoValue: promptText,
        });

        if (decision.isErrored?.()) {
            console.warn(`[${contextLabel}] Arcjet errored, failing open:`, decision.reason);
            return null;
        }

        if (decision.isDenied()) {
            const denial = classifyArcjetDenial(decision);
            return Response.json(
                { message: denial.message, reason: denial.reasonType },
                { status: denial.status }
            );
        }
    } catch (err) {
        console.warn(`[${contextLabel}] Arcjet protect threw, failing open:`, err);
    }

    return null;
}

export interface CreditReservationOptions {
    clerkId: string;
    userId: string;
    has?: ClerkHasFn;
    requirePro?: boolean;
    cost?: number;
}

/**
 * Atomically decrements user credits after pre-flight authorization & resource ownership checks.
 */
export async function lockAtomicCredit(
    userId: string,
    clerkId: string,
    availableCredits: number,
    cost = CREDIT_COST_PER_GENERATION
): Promise<Response | null> {
    if (cost <= 0) return null;
    if (availableCredits < cost) {
        return Response.json({ message: "Insufficient credits" }, { status: 402 });
    }

    const lockResult = await db.user.updateMany({
        where: {
            id: userId,
            clerkId,
            credits: { gte: cost },
        },
        data: {
            credits: { decrement: cost },
        },
    });

    if (lockResult.count === 0) {
        return Response.json({ message: "Insufficient credits" }, { status: 402 });
    }

    return null;
}

/**
 * Authorizes user ownership, enforces optional Pro plan gating, and atomically locks
 * credits up front inside Postgres so concurrent requests cannot double-spend a balance.
 */
export async function reserveUserCredit(
    options: CreditReservationOptions
): Promise<{ ok: true; user: AuthorizedUserRecord } | { ok: false; response: Response }> {
    const {
        clerkId,
        userId,
        has,
        requirePro = false,
        cost = CREDIT_COST_PER_GENERATION,
    } = options;

    const user = await resolveAuthorizedUser(clerkId, userId, has);
    if (!user) {
        return {
            ok: false,
            response: Response.json({ message: "User not found" }, { status: 404 }),
        };
    }

    if (requirePro && user.plan !== "pro") {
        return {
            ok: false,
            response: Response.json({ message: "Upgrade required" }, { status: 403 }),
        };
    }

    const lockErr = await lockAtomicCredit(userId, clerkId, user.credits, cost);
    if (lockErr) {
        return { ok: false, response: lockErr };
    }

    return { ok: true, user };
}

/**
 * Refunds a reserved credit on error or client abort when generation was not committed.
 */
export async function refundReservedCredit(
    userId: string,
    clerkId: string,
    contextLabel: string,
    cost = CREDIT_COST_PER_GENERATION
): Promise<void> {
    if (cost <= 0) return;
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            await db.user.updateMany({
                where: { id: userId, clerkId },
                data: { credits: { increment: cost } },
            });
            return;
        } catch (refundErr) {
            if (attempt === 2) {
                console.error(`[${contextLabel}] Credit refund failed after 2 attempts:`, refundErr);
            } else {
                await new Promise((resolve) => setTimeout(resolve, 250));
            }
        }
    }
}

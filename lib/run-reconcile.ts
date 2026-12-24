import { db } from "@/lib/prisma";
import { CREDIT_COST_PER_GENERATION } from "@/lib/constants";
import { PENDING_RUN_PREFIX, pendingRunMarker } from "@/lib/run-state";
import { refundReservedCredit } from "@/lib/ai-route-guard";

/**
 * Ends a run that did not save: clears its pending marker and refunds the reserved
 * credit in one transaction, only if the marker is still there. Whoever clears the
 * marker first (the route's own cleanup or the stale-run cron) refunds; the other
 * finds nothing to do, so a credit is never refunded twice.
 */
export async function settleUnsavedRun(options: {
    workspaceId: string | null | undefined;
    userId: string;
    clerkId: string;
    requestId: string | null | undefined;
    /** Whether this run managed to write its pending marker at the start. */
    markerWritten: boolean;
    contextLabel: string;
}): Promise<"refunded" | "already_settled"> {
    const { workspaceId, userId, clerkId, requestId, markerWritten, contextLabel } = options;
    const marker = pendingRunMarker(requestId);
    if (!markerWritten || !workspaceId || !marker) {
        // No marker to arbitrate with: refund directly, as before.
        await refundReservedCredit(userId, clerkId, contextLabel);
        return "refunded";
    }
    try {
        const refunded = await db.$transaction(async (tx) => {
            const cleared = await tx.workspace.updateMany({
                where: { id: workspaceId, userId, activeRequestId: marker },
                data: { activeRequestId: null },
            });
            if (cleared.count !== 1) return false;
            await tx.user.updateMany({
                where: { id: userId, clerkId },
                data: { credits: { increment: CREDIT_COST_PER_GENERATION } },
            });
            return true;
        });
        return refunded ? "refunded" : "already_settled";
    } catch (err) {
        console.error(`[${contextLabel}] Settling unsaved run failed; marker left for the reconcile job.`, err);
        return "already_settled";
    }
}

/** Runs whose pending marker is older than this are treated as dead (the process stopped). */
export const STALE_RUN_AFTER_MS = 15 * 60 * 1000;

/**
 * Finds runs that never finished (their server process died) and refunds them.
 * Safe to run repeatedly and concurrently.
 */
export async function reconcileStaleRuns(now = Date.now(), limit = 50): Promise<{ scanned: number; refunded: number }> {
    const cutoff = new Date(now - STALE_RUN_AFTER_MS);
    const stale = await db.workspace.findMany({
        where: { activeRequestId: { startsWith: PENDING_RUN_PREFIX }, updatedAt: { lt: cutoff } },
        select: { id: true, userId: true, activeRequestId: true },
        take: limit,
    });
    let refunded = 0;
    for (const ws of stale) {
        if (!ws.activeRequestId) continue;
        const ok = await db
            .$transaction(async (tx) => {
                const cleared = await tx.workspace.updateMany({
                    where: { id: ws.id, activeRequestId: ws.activeRequestId, updatedAt: { lt: cutoff } },
                    data: { activeRequestId: null },
                });
                if (cleared.count !== 1) return false;
                await tx.user.update({
                    where: { id: ws.userId },
                    data: { credits: { increment: CREDIT_COST_PER_GENERATION } },
                });
                return true;
            })
            .catch((err) => {
                console.error("[reconcile] Failed to settle stale run", ws.id, err);
                return false;
            });
        if (ok) refunded++;
    }
    return { scanned: stale.length, refunded };
}

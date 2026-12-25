import { db } from "@/lib/prisma";
import { applyCreditChange, CREDIT_TX_OPTIONS, lockAccount } from "@/lib/credits/account";
import {
    releaseReservation,
    releaseStaleReservations,
    STALE_RESERVATION_MS,
    type ReleaseReason,
} from "@/lib/credits/reservations";
import { ACTION_COST } from "@/lib/plans/catalog";
import { PENDING_RUN_PREFIX, pendingRunMarker } from "@/lib/run-state";

/**
 * Ends a run that did not save: returns its credits, then clears the project's
 * "in progress" marker. The browser waits for the marker, so the balance is already
 * right when it looks. If the database is away, the clean-up job finishes the work.
 */
export async function settleUnsavedRun(options: {
    reservationId: string;
    reason: ReleaseReason;
    workspaceId: string | null | undefined;
    userId: string;
    requestId: string;
    contextLabel: string;
    /** Whether generated code already reached the browser. */
    codeShown: boolean;
}): Promise<void> {
    const { reservationId, workspaceId, userId, requestId, contextLabel, codeShown } = options;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            // Deleting the project while it is being built ends the run just like stopping it.
            const endedByOwner =
                options.reason === "stopped" ||
                (codeShown &&
                    options.reason === "failed" &&
                    Boolean(workspaceId) &&
                    !(await db.workspace.findFirst({ where: { id: workspaceId!, userId }, select: { id: true } })));
            const shownReason = endedByOwner ? "stopped_with_code" : options.reason === "failed" ? "failed_with_code" : options.reason;
            await releaseReservation(reservationId, codeShown ? shownReason : options.reason);
            if (workspaceId) {
                await db.workspace.updateMany({
                    where: { id: workspaceId, userId, activeRequestId: pendingRunMarker(requestId) },
                    data: { activeRequestId: null },
                });
            }
            return;
        } catch (err) {
            if (attempt === 3) {
                console.error(`[${contextLabel}] Could not return credits; the clean-up job will.`, err);
                return;
            }
            await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
        }
    }
}

/**
 * Refunds runs whose server process died and clears their markers. Safe to run
 * repeatedly and concurrently.
 */
export async function reconcileStaleRuns(now = Date.now(), limit = 50): Promise<{ scanned: number; refunded: number }> {
    const result = await releaseStaleReservations(now, limit);

    const stale = await db.workspace.findMany({
        where: {
            activeRequestId: { startsWith: PENDING_RUN_PREFIX },
            updatedAt: { lt: new Date(now - STALE_RESERVATION_MS) },
        },
        select: { id: true, userId: true, activeRequestId: true },
        take: limit,
    });
    for (const ws of stale) {
        const marker = ws.activeRequestId!;
        try {
            const reservation = await db.creditReservation.findUnique({
                where: {
                    userId_requestId: { userId: ws.userId, requestId: marker.slice(PENDING_RUN_PREFIX.length) },
                },
                select: { status: true },
            });
            if (reservation?.status === "reserved") continue;
            const refunded = await db.$transaction(async (tx) => {
                const cleared = await tx.workspace.updateMany({
                    where: { id: ws.id, activeRequestId: marker },
                    data: { activeRequestId: null },
                });
                if (cleared.count !== 1 || reservation) return false;
                // Started by the version before reservations existed, which charged 1 old credit.
                const account = await lockAccount(tx, ws.userId);
                return account
                    ? applyCreditChange(tx, account, {
                          type: "adjustment",
                          amount: ACTION_COST.new_site,
                          idempotencyKey: `legacy-run:${ws.id}:${marker}`,
                          note: "Unfinished run from before the credit update",
                      })
                    : false;
            }, CREDIT_TX_OPTIONS);
            if (refunded) result.refunded++;
            result.scanned++;
        } catch (err) {
            console.error("[reconcile] Could not settle stale run", ws.id, err);
        }
    }
    return result;
}

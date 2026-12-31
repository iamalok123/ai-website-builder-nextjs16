import "server-only";
import { db } from "@/lib/prisma";
import { settleUnsavedRun } from "@/lib/run-reconcile";
import { pendingRunMarker, RUN_SILENT_MS, runStatusFor } from "@/lib/run-state";

/**
 *   saved     the project holds the result
 *   running   another server is working on it
 *   lost      its server went away before it finished, the credits are back
 *   ended     it failed or was stopped
 *   unknown   the request never arrived
 */
export type RunOutcome = { status: "saved" | "running" | "lost" | "ended" | "unknown"; workspaceId: string | null; elapsedMs?: number };

/** What became of a run this server doesn't have. Cleans up after a dead one, so nobody waits for the clean-up job. */
export async function findRunOutcome(userId: string, requestId: string, now = Date.now()): Promise<RunOutcome> {
    const reservation = await db.creditReservation.findUnique({
        where: { userId_requestId: { userId, requestId } },
        select: { id: true, status: true, workspaceId: true, releaseReason: true, createdAt: true },
    });
    if (!reservation) return { status: "unknown", workspaceId: null };

    const workspace = await db.workspace.findFirst({
        where: reservation.workspaceId
            ? { id: reservation.workspaceId, userId }
            : { userId, activeRequestId: { in: [requestId, pendingRunMarker(requestId)!] } },
        select: { id: true, activeRequestId: true, updatedAt: true },
    });
    const workspaceId = workspace?.id ?? null;
    const marker = runStatusFor(workspace?.activeRequestId, requestId);
    // Saved by a later run counts too: `captured` without a reason means that this one was saved.
    if (marker === "committed" || (workspace && reservation.status === "captured" && !reservation.releaseReason)) {
        return { status: "saved", workspaceId };
    }

    if (reservation.status === "reserved" || marker === "running") {
        const lastSign = Math.max(reservation.createdAt.getTime(), marker === "running" ? workspace!.updatedAt.getTime() : 0);
        if (now - lastSign < RUN_SILENT_MS) return { status: "running", workspaceId, elapsedMs: now - reservation.createdAt.getTime() };
        await settleUnsavedRun({
            reservationId: reservation.id,
            reason: "stale",
            workspaceId,
            userId,
            requestId,
            contextLabel: "run-outcome",
            codeShown: false,
        });
        return { status: "lost", workspaceId };
    }
    return { status: reservation.releaseReason === "stale" ? "lost" : "ended", workspaceId };
}

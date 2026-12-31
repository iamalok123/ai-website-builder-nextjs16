import "server-only";
import { after } from "next/server";
import { withUsageTracking, type UsageContext } from "@/lib/credits/usage";
import { db } from "@/lib/prisma";
import { runHub, type Run } from "@/lib/run-hub";
import { pendingRunMarker, RUN_BEAT_MS } from "@/lib/run-state";

/**
 * Shows other servers and later page loads that this run is alive, by touching the project it works on.
 * When the project or its marker is gone, someone deleted it or pressed Stop on another server.
 */
function startHeartbeat(run: Run): () => void {
    let wasMarked = false;
    const beat = async () => {
        if (!run.workspaceId) return;
        const marker = pendingRunMarker(run.requestId);
        const { count } = await db.workspace.updateMany({
            where: { id: run.workspaceId, userId: run.userId, activeRequestId: marker },
            data: { activeRequestId: marker },
        });
        if (count > 0) wasMarked = true;
        else if (wasMarked) run.abort();
    };
    const timer = setInterval(() => {
        beat().catch((err: unknown) => console.warn("[run] heartbeat failed:", err instanceof Error ? err.message : err));
    }, RUN_BEAT_MS);
    return () => clearInterval(timer);
}

/** Starts a run that outlives this request, and answers with a stream of what it does. */
export function startAiRun(
    usage: UsageContext & { requestId: string },
    work: (run: Run, stopHeartbeat: () => void) => Promise<void>
): Response {
    const { userId, requestId, workspaceId = null } = usage;
    const run = runHub.start({ userId, requestId, workspaceId }, async (run) => {
        const stopHeartbeat = startHeartbeat(run);
        try {
            await withUsageTracking(usage, () => work(run, stopHeartbeat));
        } finally {
            stopHeartbeat();
        }
    });
    try {
        // A server that is being replaced waits for this before it shuts down.
        after(() => run.finished);
    } catch {
        // Outside a real request, as in tests. The run doesn't need it.
    }
    return run.watch();
}

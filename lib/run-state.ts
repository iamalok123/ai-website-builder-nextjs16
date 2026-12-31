/**
 * Workspace.activeRequestId encodes the state of the latest AI run:
 *   "pending:<requestId>"  the run is still in progress
 *   "<requestId>"          the run finished and its result was saved
 *   null                   no run, or the last one failed / was aborted
 * Keeping "in progress" distinct stops a dropped connection from being
 * reported as a successful save while the server is still working.
 */
export const PENDING_RUN_PREFIX = "pending:";

/** How often a running build touches its project, and how long without that means its server is gone. */
export const RUN_BEAT_MS = 15_000;
export const RUN_SILENT_MS = 60_000;

export function pendingRunMarker(requestId?: string | null): string | null {
    return requestId ? `${PENDING_RUN_PREFIX}${requestId}` : null;
}

export type RunStatus = "committed" | "running" | "none";

export function runStatusFor(activeRequestId: unknown, requestId: string | null | undefined): RunStatus {
    if (!requestId || typeof activeRequestId !== "string") return "none";
    if (activeRequestId === requestId) return "committed";
    if (activeRequestId === `${PENDING_RUN_PREFIX}${requestId}`) return "running";
    return "none";
}

/** The id of the run that a project is being built by right now. */
export function pendingRequestId(activeRequestId: unknown): string | null {
    return typeof activeRequestId === "string" && activeRequestId.startsWith(PENDING_RUN_PREFIX)
        ? activeRequestId.slice(PENDING_RUN_PREFIX.length)
        : null;
}

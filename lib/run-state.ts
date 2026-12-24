/**
 * Workspace.activeRequestId encodes the state of the latest AI run:
 *   "pending:<requestId>"  the run is still in progress
 *   "<requestId>"          the run finished and its result was saved
 *   null                   no run, or the last one failed / was aborted
 * Keeping "in progress" distinct stops a dropped connection from being
 * reported as a successful save while the server is still working.
 */
export const PENDING_RUN_PREFIX = "pending:";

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

/**
 * After a dropped stream, polls the workspace until the run is saved or has
 * ended without saving. Returns the workspace payload only when it was saved.
 */
export async function waitForRunOutcome<T extends { workspace?: { activeRequestId?: unknown } }>(
    fetchWorkspace: () => Promise<T | null>,
    requestId: string,
    options: { timeoutMs?: number; intervalMs?: number; sleep?: (ms: number) => Promise<void> } = {}
): Promise<T | null> {
    const { timeoutMs = 60_000, intervalMs = 2_000 } = options;
    const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const data = await fetchWorkspace().catch(() => null);
        const status = runStatusFor(data?.workspace?.activeRequestId, requestId);
        if (status === "committed") return data;
        if (status === "none" && data) return null;
        if (Date.now() + intervalMs > deadline) return null;
        await sleep(intervalMs);
    }
}

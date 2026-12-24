import { describe, it, expect, vi, beforeEach } from "vitest";
import { pendingRunMarker, runStatusFor, waitForRunOutcome } from "@/lib/run-state";

const mockWorkspaceFindMany = vi.fn();
const mockWorkspaceUpdateMany = vi.fn();
const mockUserUpdate = vi.fn();
const mockUserUpdateMany = vi.fn();

vi.mock("@/lib/prisma", () => {
    const client = {
        workspace: {
            findMany: (...a: unknown[]) => mockWorkspaceFindMany(...a),
            updateMany: (...a: unknown[]) => mockWorkspaceUpdateMany(...a),
        },
        user: {
            update: (...a: unknown[]) => mockUserUpdate(...a),
            updateMany: (...a: unknown[]) => mockUserUpdateMany(...a),
        },
    };
    return { db: { ...client, $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(client) } };
});

describe("run markers", () => {
    it("distinguishes running, committed and none", () => {
        expect(pendingRunMarker("r1")).toBe("pending:r1");
        expect(pendingRunMarker(null)).toBeNull();
        expect(runStatusFor("pending:r1", "r1")).toBe("running");
        expect(runStatusFor("r1", "r1")).toBe("committed");
        expect(runStatusFor("r2", "r1")).toBe("none");
        expect(runStatusFor(null, "r1")).toBe("none");
    });

    it("waits through a running state and returns only when saved", async () => {
        const states = ["pending:r1", "pending:r1", "r1"];
        const fetcher = vi.fn(async () => ({ workspace: { activeRequestId: states.shift() } }));
        const result = await waitForRunOutcome(fetcher, "r1", { sleep: async () => {} });
        expect(result?.workspace.activeRequestId).toBe("r1");
        expect(fetcher).toHaveBeenCalledTimes(3);
    });

    it("returns null when the run ended without saving or never resolves", async () => {
        const ended = await waitForRunOutcome(async () => ({ workspace: { activeRequestId: null } }), "r1", { sleep: async () => {} });
        expect(ended).toBeNull();
        const stuck = await waitForRunOutcome(async () => ({ workspace: { activeRequestId: "pending:r1" } }), "r1", {
            timeoutMs: 0,
            sleep: async () => {},
        });
        expect(stuck).toBeNull();
    });
});

describe("settling unsaved runs", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockUserUpdateMany.mockResolvedValue({ count: 1 });
        mockUserUpdate.mockResolvedValue({});
    });

    it("refunds once: the second settle finds the marker gone", async () => {
        const { settleUnsavedRun } = await import("@/lib/run-reconcile");
        mockWorkspaceUpdateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
        const opts = { workspaceId: "w1", userId: "u1", clerkId: "c1", requestId: "r1", markerWritten: true, contextLabel: "t" };
        expect(await settleUnsavedRun(opts)).toBe("refunded");
        expect(await settleUnsavedRun(opts)).toBe("already_settled");
        expect(mockUserUpdateMany).toHaveBeenCalledTimes(1);
        expect(mockWorkspaceUpdateMany).toHaveBeenCalledWith({
            where: { id: "w1", userId: "u1", activeRequestId: "pending:r1" },
            data: { activeRequestId: null },
        });
    });

    it("refunds directly when no marker was written", async () => {
        const { settleUnsavedRun } = await import("@/lib/run-reconcile");
        await settleUnsavedRun({ workspaceId: "w1", userId: "u1", clerkId: "c1", requestId: "r1", markerWritten: false, contextLabel: "t" });
        expect(mockWorkspaceUpdateMany).not.toHaveBeenCalled();
        expect(mockUserUpdateMany).toHaveBeenCalledWith({ where: { id: "u1", clerkId: "c1" }, data: { credits: { increment: 1 } } });
    });

    it("reconcileStaleRuns refunds only runs it actually cleared", async () => {
        const { reconcileStaleRuns, STALE_RUN_AFTER_MS } = await import("@/lib/run-reconcile");
        mockWorkspaceFindMany.mockResolvedValue([
            { id: "w1", userId: "u1", activeRequestId: "pending:a" },
            { id: "w2", userId: "u2", activeRequestId: "pending:b" },
        ]);
        mockWorkspaceUpdateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
        const now = Date.now();
        const result = await reconcileStaleRuns(now);
        expect(result).toEqual({ scanned: 2, refunded: 1 });
        expect(mockUserUpdate).toHaveBeenCalledTimes(1);
        expect(mockUserUpdate).toHaveBeenCalledWith({ where: { id: "u1" }, data: { credits: { increment: 1 } } });
        const findArgs = mockWorkspaceFindMany.mock.calls[0][0] as { where: { updatedAt: { lt: Date } } };
        expect(findArgs.where.updatedAt.lt.getTime()).toBe(now - STALE_RUN_AFTER_MS);
    });
});

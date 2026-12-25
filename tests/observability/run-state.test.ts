import { describe, it, expect, vi } from "vitest";
import { pendingRunMarker, runStatusFor, waitForRunOutcome } from "@/lib/run-state";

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

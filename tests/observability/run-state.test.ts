import { describe, it, expect } from "vitest";
import { pendingRequestId, pendingRunMarker, runStatusFor } from "@/lib/run-state";

describe("run markers", () => {
    it("distinguishes running, committed and none", () => {
        expect(pendingRunMarker("r1")).toBe("pending:r1");
        expect(pendingRunMarker(null)).toBeNull();
        expect(runStatusFor("pending:r1", "r1")).toBe("running");
        expect(runStatusFor("r1", "r1")).toBe("committed");
        expect(runStatusFor("r2", "r1")).toBe("none");
        expect(runStatusFor(null, "r1")).toBe("none");
    });

    it("finds the run a project is being built by", () => {
        expect(pendingRequestId("pending:r1")).toBe("r1");
        expect(pendingRequestId("r1")).toBeNull();
        expect(pendingRequestId(undefined)).toBeNull();
    });
});

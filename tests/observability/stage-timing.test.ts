import { describe, it, expect, vi, afterEach } from "vitest";
import { AgentTraceCollector, createInitialAgentPlan } from "@/lib/agent-trace";
import { sanitizeAgentProcess } from "@/lib/message-sanitizer";

function makeCollector(startedAt = Date.now()) {
    return new AgentTraceCollector(
        "generate",
        createInitialAgentPlan({ mode: "generate", hasWebResearch: false }),
        startedAt
    );
}

describe("AgentTraceCollector stage timing", () => {
    afterEach(() => vi.useRealTimers());

    it("accumulates repeated stages and ignores invalid durations", () => {
        const trace = makeCollector();
        trace.addStageTime("verify", 100.4);
        trace.addStageTime("verify", 50);
        trace.addStageTime("verify", Number.NaN);
        trace.addStageTime("verify", -5);
        expect(trace.getStages()).toEqual({ verify: 150 });
    });

    it("timeStage records duration even when the work throws", async () => {
        const trace = makeCollector();
        await expect(
            trace.timeStage("deps", async () => {
                throw new Error("boom");
            })
        ).rejects.toThrow("boom");
        expect(trace.getStages()).toHaveProperty("deps");
    });

    it("marks first token only once, relative to start", () => {
        vi.useFakeTimers();
        vi.setSystemTime(10_000);
        const trace = makeCollector(10_000);
        vi.setSystemTime(12_500);
        trace.markFirstToken();
        vi.setSystemTime(20_000);
        trace.markFirstToken();
        const finalized = trace.finalize({ promptVersion: "v-test" });
        expect(finalized.firstTokenMs).toBe(2_500);
        expect(finalized.promptVersion).toBe("v-test");
    });

    it("finalize omits stages when none were recorded", () => {
        expect(makeCollector().finalize().stages).toBeUndefined();
    });
});

describe("sanitizeAgentProcess keeps timing fields", () => {
    it("preserves numeric stages, firstTokenMs and promptVersion; drops junk", () => {
        const sanitized = sanitizeAgentProcess({
            mode: "generate",
            steps: [],
            stages: {
                generate: 42_000,
                bogus: "fast" as unknown as number,
                [`x${"y".repeat(60)}`]: 1,
            },
            firstTokenMs: 1_800,
            promptVersion: "2026-12-24.1",
        });
        expect(sanitized?.stages).toEqual({ generate: 42_000 });
        expect(sanitized?.firstTokenMs).toBe(1_800);
        expect(sanitized?.promptVersion).toBe("2026-12-24.1");
    });
});

import { describe, it, expect } from "vitest";
import {
    computeDiffStartIndex,
    computeNextRevealCursor,
} from "@/hooks/useStreamingFileReveal";

describe("Streaming File Reveal Engine", () => {
    it("starts brand-new files from index 0 and skips unchanged lines for modified files", () => {
        expect(computeDiffStartIndex("", "export default function App() {}")).toBe(0);

        const unchanged = "line 1\nline 2\nline 3";
        expect(computeDiffStartIndex(unchanged, unchanged)).toBe(unchanged.length);

        const prevCode = [
            "import React from 'react';",
            "export function Card() {",
            "  return <div>Old Title</div>;",
            "}",
        ].join("\n");
        const nextCode = [
            "import React from 'react';",
            "export function Card() {",
            "  return <div>New Title</div>;",
            "}",
        ].join("\n");

        const startIdx = computeDiffStartIndex(prevCode, nextCode);
        // Should snap to start of the modified line rather than erasing line 1 & 2
        expect(nextCode.slice(0, startIdx)).toBe(
            "import React from 'react';\nexport function Card() {\n"
        );
        expect(nextCode.slice(startIdx)).toBe("  return <div>New Title</div>;\n}");
    });

    it("falls back to index 0 when the very first line changes", () => {
        expect(
            computeDiffStartIndex("const a = 1;\nconst b = 2;", "const a = 99;\nconst b = 2;")
        ).toBe(0);
    });

    it("advances smoothly along line boundaries and accelerates on backlog or finalization", () => {
        const lines = Array.from({ length: 120 }, (_, i) => `export const item${i} = ${i};`);
        const largeFile = lines.join("\n");

        const normalStep = computeNextRevealCursor(largeFile, 0, {
            queueLength: 1,
            isFinalized: false,
        });
        const queueStep = computeNextRevealCursor(largeFile, 0, {
            queueLength: 4,
            isFinalized: false,
        });
        const finalizedStep = computeNextRevealCursor(largeFile, 0, {
            queueLength: 4,
            isFinalized: true,
        });

        expect(normalStep).toBeGreaterThan(0);
        expect(largeFile[normalStep - 1]).toBe("\n");
        expect(queueStep).toBeGreaterThan(normalStep);
        expect(finalizedStep).toBeGreaterThanOrEqual(queueStep);

        // Simulate convergence once finalized — must finish bounded in <= 20 ticks
        let cursor = 0;
        let ticks = 0;
        while (cursor < largeFile.length && ticks < 25) {
            cursor = computeNextRevealCursor(largeFile, cursor, {
                queueLength: 1,
                isFinalized: true,
            });
            ticks++;
        }
        expect(cursor).toBe(largeFile.length);
        expect(ticks).toBeLessThanOrEqual(20);
    });
});

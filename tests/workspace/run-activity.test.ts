import { describe, expect, it } from "vitest";
import {
    buildPhases,
    formatDuration,
    groupSteps,
    listNames,
    stripSourcesLine,
    suggestNextPrompts,
    summarizeRun,
} from "@/lib/run-activity";
import { createInitialAgentPlan } from "@/lib/agent-trace";
import { isPreviewNoise } from "@/lib/error-fixer";
import type { AgentProcessData, StatusStep } from "@/types/workspace";

const file = (path: string, lineCount = 10): StatusStep => ({
    label: `Writing ${path}`,
    status: "done",
    kind: "file",
    meta: { filePath: path, lineCount },
});

const steps: StatusStep[] = [
    { label: "Thinking…", status: "done", kind: "thought" },
    { label: "Designing palette, typography & layout…", status: "done", kind: "design" },
    { label: "Read 2 verified web sources", status: "done", kind: "read_url", meta: { sources: [{ url: "https://a.dev" }, { url: "https://b.dev" }] } },
    { label: "Switching to gemini-b…", status: "done", kind: "status" },
    { label: "Switching to gemini-c…", status: "done", kind: "status" },
    { label: "Mapping the data", status: "done", kind: "thought", meta: { detail: "Two collections." } },
    file("/src/App.jsx"),
    file("/src/components/Header.jsx"),
    file("/src/components/List.jsx"),
    file("/src/components/Footer.jsx"),
    { label: "Validating packages…", status: "done", kind: "verify" },
    { label: "Verifying build integrity…", status: "done", kind: "verify" },
    { label: "Saving…", status: "done", kind: "status" },
];

describe("run activity", () => {
    it("joins neighbouring events and drops lines that only say 'working'", () => {
        const rows = groupSteps(steps, { mode: "generate" });
        expect(rows.map((r) => r.title)).toEqual([
            "Designing palette, typography & layout",
            "Read 2 verified web sources",
            "Used a backup model",
            "Mapping the data",
            "Wrote App.jsx, Header.jsx and 2 more",
            "Checked the code",
        ]);
        expect(rows[2].lines).toHaveLength(2);
        expect(rows[4]).toMatchObject({ note: "40 lines", running: false });
    });

    it("puts every row under exactly one plan step, so nothing is listed twice", () => {
        const process: AgentProcessData = {
            mode: "generate",
            plan: createInitialAgentPlan({ mode: "generate", hasWebResearch: true }),
            steps,
        };
        const { phases, loose } = buildPhases(process);
        expect(loose).toEqual([]);
        expect(phases.map((p) => [p.id, p.rows.length])).toEqual([
            ["design", 1],
            ["search", 3],
            ["generate", 1],
            ["verify", 1],
            ["save", 0],
        ]);
    });

    it("keeps rows when a run has no plan", () => {
        const { phases, loose } = buildPhases({ mode: "improve", steps });
        expect(phases).toEqual([]);
        expect(loose.length).toBeGreaterThan(0);
    });

    it("marks only the newest event as running, and only while live", () => {
        const live = [...steps.slice(0, 7), { ...file("/src/B.jsx"), status: "running" as const }];
        expect(groupSteps(live, { mode: "followup", live: true }).filter((r) => r.running)).toHaveLength(1);
        expect(groupSteps(live, { mode: "followup", live: true }).at(-1)?.title).toBe("Editing App.jsx and B.jsx");
        expect(groupSteps(live, { mode: "followup" }).some((r) => r.running)).toBe(false);
    });

    it("writes one plain summary line", () => {
        const touched = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `/src/F${i}.jsx` }));
        expect(summarizeRun({ mode: "generate", steps: [], filesTouched: touched(9) })).toBe("Built 9 files");
        expect(summarizeRun({ mode: "fix", steps: [], filesTouched: touched(1) })).toBe("Repaired F0.jsx");
        expect(summarizeRun({ mode: "followup", steps: [] })).toBe("Finished the run");
        expect(listNames(["a", "b", "c"])).toBe("a, b and c");
        expect([formatDuration(850), formatDuration(4200), formatDuration(61_000), formatDuration(0)]).toEqual([
            "850ms",
            "4.2s",
            "1m 1s",
            null,
        ]);
    });

    it("removes the raw sources line only when sources are shown elsewhere", () => {
        const text = "Built it.\n\nSources: [GitHub · x](https://github.com) · https://b.dev";
        expect(stripSourcesLine(text, true)).toBe("Built it.");
        expect(stripSourcesLine(text, false)).toBe(text);
    });

    it("suggests nothing for an empty project and at most three ideas otherwise", () => {
        expect(suggestNextPrompts(undefined)).toEqual([]);
        const ideas = suggestNextPrompts({ "/src/App.jsx": { code: "<main>search<footer/></main>" } });
        expect(ideas).toHaveLength(3);
        expect(ideas.join()).not.toMatch(/search box|footer/i);
    });
});

describe("preview noise", () => {
    it("ignores the dev server's own connection messages", () => {
        expect(isPreviewNoise("WebSocket closed without opened.")).toBe(true);
        expect(isPreviewNoise("Error: WebSocket closed without opened.\n    at WebSocket.<anonymous>")).toBe(true);
        expect(isPreviewNoise("[vite] server connection lost. Polling for restart...")).toBe(true);
    });

    it("keeps real application errors", () => {
        expect(isPreviewNoise("TypeError: Cannot read properties of undefined (reading 'map')")).toBe(false);
        expect(isPreviewNoise("chatSocket is not defined")).toBe(false);
        expect(isPreviewNoise(undefined)).toBe(false);
    });
});

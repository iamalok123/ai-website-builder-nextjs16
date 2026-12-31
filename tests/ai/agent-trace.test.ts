import { describe, it, expect, vi } from "vitest";
import type { GenerateContentResponse } from "@google/genai";
import {
    AgentTraceCollector,
    createInitialAgentPlan,
    extractThoughtSectionDetail,
    finalizeAgentPlan,
    updateAgentPlanStep,
} from "@/lib/agent-trace";
import {
    sanitizeAgentProcess,
    sanitizeMessagesForPersistence,
} from "@/lib/message-sanitizer";
import { hydrateWorkspaceMessages } from "@/lib/workspace-persistence";
import {
    runGeminiImproveAgent,
    streamGeminiWithFallback,
    type GeminiChatsClientLike,
    type GeminiModelsClient,
} from "@/lib/gemini-client";
import type { AgentProcessData, Message } from "@/types/workspace";

function makeStreamChunk(
    text: string,
    options?: {
        thought?: boolean;
        finishReason?: string;
        thoughtsTokenCount?: number;
        candidatesTokenCount?: number;
    }
): GenerateContentResponse {
    return {
        candidates: [
            {
                finishReason: options?.finishReason as never,
                content: {
                    role: "model",
                    parts: [{ text, thought: options?.thought }],
                },
            },
        ],
        ...(options?.thoughtsTokenCount !== undefined || options?.candidatesTokenCount !== undefined
            ? {
                  usageMetadata: {
                      promptTokenCount: 120,
                      thoughtsTokenCount: options?.thoughtsTokenCount,
                      candidatesTokenCount: options?.candidatesTokenCount,
                  },
              }
            : {}),
    } as unknown as GenerateContentResponse;
}

async function* yieldChunks(chunks: GenerateContentResponse[]): AsyncGenerator<GenerateContentResponse> {
    for (const chunk of chunks) {
        yield chunk;
    }
}

describe("Agent Plan & Trace System", () => {
    it("creates deterministic plans across generate, followup, improve, and fix modes", () => {
        const generatePlan = createInitialAgentPlan({ mode: "generate", hasWebResearch: true });
        expect(generatePlan.title).toContain("Architect");
        expect(generatePlan.steps.map((s) => s.id)).toEqual([
            "design",
            "search",
            "generate",
            "verify",
            "save",
        ]);
        expect(generatePlan.steps[0].status).toBe("running");

        const followupPlan = createInitialAgentPlan({ mode: "followup", hasWebResearch: false });
        expect(followupPlan.steps.map((s) => s.id)).toEqual(["design", "generate", "verify", "save"]);

        const improvePlan = createInitialAgentPlan({ mode: "improve", hasWebResearch: true });
        expect(improvePlan.steps.map((s) => s.id)).toEqual([
            "search",
            "inspect",
            "patch",
            "verify",
            "save",
        ]);
        expect(improvePlan.steps[0].status).toBe("running");

        const fixPlan = createInitialAgentPlan({ mode: "fix" });
        expect(fixPlan.steps.map((s) => s.id)).toEqual(["design", "generate", "verify", "save"]);

        const progressed = updateAgentPlanStep(followupPlan, "design", "done");
        expect(progressed.description).toBe("1 of 4 done");

        const finalized = finalizeAgentPlan(progressed);
        expect(finalized.description).toBe("4 of 4 done");
        expect(finalized.steps.every((s) => s.status === "done")).toBe(true);
    });

    it("collects Tavily sources, reasoning, design metadata, touched files, and telemetry in AgentTraceCollector", () => {
        const plan = createInitialAgentPlan({ mode: "generate", hasWebResearch: true });
        const collector = new AgentTraceCollector("generate", plan, Date.now() - 2500);

        collector.advancePlan("design", "done");
        collector.pushStep("Designing palette, typography & layout", "design", {
            design: {
                themeMode: "dark",
                aestheticDirection: "Warm Editorial",
                palette: ["#0b0f14", "#f59e0b"],
                fonts: ["Inter", "Space Grotesk"],
                sections: ["Hero", "Pricing"],
            },
        });

        collector.advancePlan("search", "running");
        collector.pushStep("Searching live web specs via Tavily", "search", {
            queries: ["modern SaaS pricing layout"],
            sources: [
                { title: "Pricing UX", url: "https://example.com/pricing", favicon: "https://example.com/favicon.ico" },
                { title: "Duplicate", url: "https://example.com/pricing" },
            ],
        });

        collector.setReasoning(
            "**Planning modules**\nCreating responsive pricing matrix and calculator.",
            "Planning modules"
        );
        collector.recordFile("/src/App.jsx", 142, "created");

        const finalized = collector.finalize({
            modelUsed: "gemini-4-hydrogen",
            thoughtsTokenCount: 410,
            outputTokenCount: 980,
        });

        expect(finalized.mode).toBe("generate");
        expect(finalized.plan?.steps.every((s) => s.status === "done")).toBe(true);
        expect(finalized.steps.every((s) => s.status === "done")).toBe(true);
        expect(finalized.searchQueries).toEqual(["modern SaaS pricing layout"]);
        expect(finalized.sources).toHaveLength(1);
        expect(finalized.sources?.[0]?.url).toBe("https://example.com/pricing");
        expect(finalized.filesTouched).toEqual([
            { path: "/src/App.jsx", lineCount: 142, action: "created" },
        ]);
        expect(finalized.reasoningText).toContain("Creating responsive pricing matrix");
        expect(finalized.modelUsed).toBe("gemini-4-hydrogen");
        expect(finalized.thoughtsTokenCount).toBe(410);
        expect(finalized.outputTokenCount).toBe(980);
        expect((finalized.durationMs ?? 0) >= 2400).toBe(true);
    });

    it("sanitizes agentProcess bounds cleanly and preserves agentProcess during WorkspaceMessage hydration", () => {
        const longReasoning = "a".repeat(15_000);
        const oversizedSteps = Array.from({ length: 50 }, (_, idx) => ({
            label: `Step ${idx + 1}`,
            status: "done" as const,
            kind: "thought" as const,
            meta: { detail: "d".repeat(2500) },
        }));

        const processData: AgentProcessData = {
            mode: "followup",
            plan: createInitialAgentPlan({ mode: "followup" }),
            steps: oversizedSteps,
            reasoningText: longReasoning,
            searchQueries: ["query 1"],
            sources: Array.from({ length: 25 }, (_, i) => ({
                title: `Source ${i}`,
                url: `https://example.com/${i}`,
            })),
            filesTouched: Array.from({ length: 50 }, (_, i) => ({
                path: `/src/File${i}.jsx`,
                action: "edited" as const,
            })),
            durationMs: 1234,
            modelUsed: "gemini-4-hydrogen",
            thoughtsTokenCount: 300,
            outputTokenCount: 700,
        };

        const sanitized = sanitizeAgentProcess(processData);
        expect(sanitized).toBeDefined();
        expect(sanitized?.reasoningText?.length).toBe(12_000);
        expect(sanitized?.steps).toHaveLength(40);
        expect(sanitized?.steps[0]?.meta?.detail?.length).toBe(2000);
        expect(sanitized?.sources).toHaveLength(20);
        expect(sanitized?.filesTouched).toHaveLength(40);

        const rawMessages: Message[] = [
            { role: "user", content: "Make it dark mode" },
            { role: "assistant", content: "Updated theme.", agentProcess: sanitized },
        ];
        const persistedJson = sanitizeMessagesForPersistence(rawMessages);
        expect(persistedJson[1]?.agentProcess?.mode).toBe("followup");

        const hydrated = hydrateWorkspaceMessages(persistedJson, [
            { role: "user", content: "Make it dark mode" },
            { role: "assistant", content: "Updated theme." },
        ]);
        expect(hydrated).toHaveLength(2);
        expect(hydrated[1]?.agentProcess?.reasoningText?.length).toBe(12_000);
        expect(hydrated[1]?.agentProcess?.plan?.steps).toHaveLength(4);
    });

    it("accumulates full Gemini thought deltas across chunks and returns reasoningText & usage in streamGeminiWithFallback", async () => {
        const observedDetails: Array<{ heading: string | null; text: string }> = [];

        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(async () =>
                yieldChunks([
                    makeStreamChunk("**Step 1: Analyzing layout**\nChecking grid columns ", { thought: true }),
                    makeStreamChunk("and dark surface contrast.\n", { thought: true }),
                    makeStreamChunk('{"response":"Done","files":{}}', {
                        thought: false,
                        finishReason: "STOP",
                        thoughtsTokenCount: 256,
                        candidatesTokenCount: 512,
                    }),
                ])
            ),
            generateContent: vi.fn(),
        };

        const result = await streamGeminiWithFallback({
            client: mockClient,
            contents: "Build a dashboard",
            config: {},
            preferredModel: "gemini-4-hydrogen",
            retryDelayMs: 0,
            onThoughtDetail: (heading, accumulated) => {
                observedDetails.push({ heading, text: accumulated });
            },
        });

        expect(result.reasoningText).toBe(
            "**Step 1: Analyzing layout**\nChecking grid columns and dark surface contrast."
        );
        expect(result.usage).toEqual({
            promptTokenCount: 120,
            thoughtsTokenCount: 256,
            responseTokenCount: 512,
        });
        expect(observedDetails.length).toBeGreaterThanOrEqual(1);
        expect(observedDetails[observedDetails.length - 1]?.text).toContain("and dark surface contrast.");
    });

    it("tracks tool actions and accumulated thought deltas in runGeminiImproveAgent", async () => {
        const toolEvents: Array<{ tool: string; target?: string; status: string }> = [];
        const thoughtSnapshots: string[] = [];

        let turn = 0;
        const mockChats: GeminiChatsClientLike = {
            create: vi.fn(() => ({
                sendMessageStream: vi.fn(async () => {
                    turn += 1;
                    if (turn === 1) {
                        return yieldChunks([
                            {
                                usageMetadata: {
                                    promptTokenCount: 200,
                                    thoughtsTokenCount: 110,
                                    candidatesTokenCount: 40,
                                },
                                candidates: [
                                    {
                                        content: {
                                            role: "model",
                                            parts: [
                                                {
                                                    thought: true,
                                                    text: "**Inspecting App**\nReading `/src/App.jsx` first.",
                                                },
                                                {
                                                    functionCall: {
                                                        id: "fc_1",
                                                        name: "read_file",
                                                        args: { path: "/src/App.jsx" },
                                                    },
                                                },
                                            ],
                                        },
                                    },
                                ],
                            } as unknown as GenerateContentResponse,
                        ]);
                    }
                    if (turn === 2) {
                        return yieldChunks([
                            {
                                usageMetadata: {
                                    promptTokenCount: 300,
                                    thoughtsTokenCount: 90,
                                    candidatesTokenCount: 80,
                                },
                                candidates: [
                                    {
                                        content: {
                                            role: "model",
                                            parts: [
                                                {
                                                    thought: true,
                                                    text: "\n**Applying Patch**\nUpdating headline text.",
                                                },
                                                {
                                                    functionCall: {
                                                        id: "fc_2",
                                                        name: "patch_file",
                                                        args: {
                                                            path: "/src/App.jsx",
                                                            search: "Hello World",
                                                            replace: "Hello Zephyre",
                                                            reason: "Personalize heading",
                                                        },
                                                    },
                                                },
                                            ],
                                        },
                                    },
                                ],
                            } as unknown as GenerateContentResponse,
                        ]);
                    }
                    return yieldChunks([
                        {
                            usageMetadata: {
                                promptTokenCount: 350,
                                thoughtsTokenCount: 30,
                                candidatesTokenCount: 25,
                            },
                            candidates: [
                                {
                                    content: {
                                        role: "model",
                                        parts: [
                                            {
                                                functionCall: {
                                                    id: "fc_3",
                                                    name: "done_improving",
                                                    args: { summary: "Updated heading to Hello Zephyre." },
                                                },
                                            },
                                        ],
                                    },
                                },
                            ],
                        } as unknown as GenerateContentResponse,
                    ]);
                }),
            })),
        };

        const patched: Array<{ path: string; code: string }> = [];
        const result = await runGeminiImproveAgent({
            chats: mockChats,
            preferredImproveModel: "gemini-4-hydrogen",
            systemInstruction: "You are helpful",
            initialPrompt: "Change Hello World to Hello Zephyre",
            files: {
                "/src/App.jsx": { code: "export default function App() { return <h1>Hello World</h1>; }" },
            },
            onThoughtDelta: (_heading, accumulated) => {
                thoughtSnapshots.push(accumulated);
            },
            onToolAction: (action) => {
                toolEvents.push(action);
            },
            onFilePatch: (path, code) => {
                patched.push({ path, code });
            },
        });

        expect(result.summary).toBe("Updated heading to Hello Zephyre.");
        expect(patched).toHaveLength(1);
        expect(patched[0]?.code).toContain("Hello Zephyre");
        expect(toolEvents.map((e) => e.tool)).toEqual(["read_file", "patch_file", "done_improving"]);
        expect(result.reasoningText).toContain("Reading `/src/App.jsx` first.");
        expect(result.reasoningText).toContain("Updating headline text.");
        expect(thoughtSnapshots.length).toBe(2);
        expect(result.usage).toEqual({
            promptTokenCount: 350,
            thoughtsTokenCount: 30,
            responseTokenCount: 25,
        });
    });

    it("isolates per-section thought prose cleanly without duplicating earlier sections or raw bold syntax", () => {
        const fullReasoning = [
            "**Crafting Authentic Notion Theme**",
            "",
            "I am designing a complete Notion clone with **warm paper** tones.",
            "",
            "**Implementing Interactive Notion Workspace**",
            "",
            "I am building the block editor and database views.",
        ].join("\n");

        const sec1 = extractThoughtSectionDetail(fullReasoning, "Crafting Authentic Notion Theme");
        expect(sec1).toBe("I am designing a complete Notion clone with warm paper tones.");
        expect(sec1).not.toContain("Crafting Authentic Notion Theme");
        expect(sec1).not.toContain("Implementing Interactive Notion Workspace");
        expect(sec1).not.toContain("**");

        const sec2 = extractThoughtSectionDetail(
            fullReasoning,
            "Implementing Interactive Notion Workspace"
        );
        expect(sec2).toBe("I am building the block editor and database views.");
        expect(sec2).not.toContain("Crafting Authentic Notion Theme");

        const collector = new AgentTraceCollector("generate", createInitialAgentPlan({ mode: "generate" }));
        collector.setReasoning(fullReasoning, "Crafting Authentic Notion Theme");
        collector.setReasoning(fullReasoning, "Implementing Interactive Notion Workspace");
        const finalized = collector.finalize();

        expect(finalized.steps[0]?.meta?.detail).toBe(
            "I am designing a complete Notion clone with warm paper tones."
        );
        expect(finalized.steps[1]?.meta?.detail).toBe(
            "I am building the block editor and database views."
        );
        expect(finalized.reasoningText).toContain("**Crafting Authentic Notion Theme**");
    });
});

describe("models asked during a run", () => {
    it("are kept with the saved run, within limits", () => {
        const trace = new AgentTraceCollector("generate", createInitialAgentPlan({ mode: "generate" }));
        for (let i = 0; i < 30; i++) trace.recordAttempt({ model: "gemini-4-hydrogen", outcome: "stalled", ms: 15_000 });
        const saved = sanitizeAgentProcess(trace.finalize());
        expect(saved?.modelAttempts).toHaveLength(12);
        expect(saved?.modelAttempts?.[0]).toEqual({ model: "gemini-4-hydrogen", outcome: "stalled", ms: 15_000 });
    });
});

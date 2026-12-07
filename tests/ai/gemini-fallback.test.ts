import { describe, it, expect, vi } from "vitest";
import type { GenerateContentResponse } from "@google/genai";
import {
    ACTIVE_GEMINI_STREAM_MODELS,
    DEPRECATED_GEMINI_MODELS,
    classifyGeminiError,
    formatUserFacingGeminiError,
    generateGeminiContentWithFallback,
    getGeminiCandidateModels,
    getImproveCandidateModels,
    runGeminiImproveAgent,
    streamGeminiWithFallback,
    type GeminiModelsClient,
} from "@/lib/gemini-client";

function makeChunk(text: string, options?: { thought?: boolean; finishReason?: string }): GenerateContentResponse {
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
    } as unknown as GenerateContentResponse;
}

async function* yieldChunks(chunks: GenerateContentResponse[], errorAfter?: Error): AsyncGenerator<GenerateContentResponse> {
    for (const c of chunks) {
        yield c;
    }
    if (errorAfter) {
        throw errorAfter;
    }
}

describe("Gemini Client Resilience & Failover", () => {
    it("never includes deprecated models (4-argon/2.5/2.0) in candidate lists and defaults to gemini-4-hydrogen across generation and improve", () => {
        const fromStaleEnv = getGeminiCandidateModels("gemini-2.5-flash");
        expect(fromStaleEnv[0]).toBe("gemini-4-hydrogen");
        expect(getGeminiCandidateModels("gemini-4-argon")[0]).toBe("gemini-4-hydrogen");
        for (const deprecated of DEPRECATED_GEMINI_MODELS) {
            expect(fromStaleEnv).not.toContain(deprecated);
        }

        const fromStrippedPrefix = getGeminiCandidateModels("models/gemini-3.6-flash");
        expect(fromStrippedPrefix[0]).toBe("gemini-3.6-flash");
        expect(fromStrippedPrefix[1]).toBe("gemini-4-hydrogen");
        expect(fromStrippedPrefix).toContain("gemini-3.8-flash");
        expect(fromStrippedPrefix.length).toBeGreaterThanOrEqual(ACTIVE_GEMINI_STREAM_MODELS.length);

        const improveCandidates = getImproveCandidateModels(undefined, "gemini-3.6-flash");
        expect(improveCandidates[0]).toBe("gemini-4-hydrogen");
        expect(improveCandidates[1]).toBe("gemini-3.6-flash");
        expect(improveCandidates).not.toContain("gemini-2.5-flash");

        const improveStale = getImproveCandidateModels("gemini-2.5-flash", "gemini-3.6-flash");
        expect(improveStale[0]).toBe("gemini-4-hydrogen");
        expect(improveStale).not.toContain("gemini-2.5-flash");
    });

    it("classifies 404 sunset, 503 overload, 429 quota, 504 timeout, and stream drops as retryable, while stopping on 401 fatal errors", () => {
        expect(classifyGeminiError({ status: 404, message: "models/gemini-2.5-flash is no longer available" })).toMatchObject({
            kind: "model_unavailable",
            isRetryable: true,
        });
        expect(classifyGeminiError({ status: 503, message: "This model is currently experiencing high demand" })).toMatchObject({
            kind: "overloaded",
            isRetryable: true,
        });
        expect(classifyGeminiError({ status: 429, message: "RESOURCE_EXHAUSTED quota exceeded" })).toMatchObject({
            kind: "quota_exceeded",
            isRetryable: true,
        });
        expect(classifyGeminiError({ status: 504, message: "DEADLINE_EXCEEDED" })).toMatchObject({
            kind: "overloaded",
            isRetryable: true,
        });
        expect(classifyGeminiError(new Error("Incomplete JSON segment at the end"))).toMatchObject({
            kind: "stream_or_network",
            isRetryable: true,
        });
        expect(classifyGeminiError({ status: 401, message: "API key not valid" })).toMatchObject({
            kind: "fatal",
            isRetryable: false,
        });
    });

    it("recovers seamlessly when primary model throws 503 and backup returns 404, succeeding on third active model", async () => {
        const triedModels: string[] = [];
        const statusMessages: string[] = [];

        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(async ({ model }) => {
                triedModels.push(model);
                if (model === "gemini-4-hydrogen") {
                    const err = new Error("This model is currently experiencing high demand.") as Error & { status: number };
                    err.status = 503;
                    throw err;
                }
                if (model === "gemini-3.8-flash") {
                    const err = new Error("NOT_FOUND") as Error & { status: number };
                    err.status = 404;
                    throw err;
                }
                return yieldChunks([
                    makeChunk("**Planning UI**", { thought: true }),
                    makeChunk('{"assistantMessage":"Built app","files":{"/src/App.jsx":{"code":"export default function App(){return null;}"}}}'),
                ]);
            }),
            generateContent: vi.fn(),
        };

        const res = await streamGeminiWithFallback({
            client: mockClient,
            preferredModel: "gemini-4-hydrogen",
            contents: [{ role: "user", parts: [{ text: "Build app" }] }],
            config: { responseMimeType: "application/json", thinkingConfig: { includeThoughts: true } },
            onStatus: (msg) => statusMessages.push(msg),
            retryDelayMs: 0,
        });

        expect(triedModels).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash"]);
        expect(res.modelUsed).toBe("gemini-3.6-flash");
        expect(res.text).toContain("Built app");
        expect(statusMessages.some((m) => m.includes("Switching"))).toBe(true);
    });

    it("does not accept unrecoverable truncated mid-stream drops and fails over to the next healthy model", async () => {
        const triedModels: string[] = [];

        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(async ({ model }) => {
                triedModels.push(model);
                if (model === "gemini-3.5-flash") {
                    return yieldChunks(
                        [makeChunk('{"assistantMessage":"Starting...')] as GenerateContentResponse[],
                        new Error("Incomplete JSON segment at the end")
                    );
                }
                return yieldChunks([
                    makeChunk('{"assistantMessage":"Done","files":{"/src/App.jsx":{"code":"export default function App(){return null;}"}}}'),
                ]);
            }),
            generateContent: vi.fn(),
        };

        const res = await streamGeminiWithFallback({
            client: mockClient,
            preferredModel: "gemini-3.5-flash",
            contents: [{ role: "user", parts: [{ text: "Build app" }] }],
            config: { responseMimeType: "application/json" },
            canRecoverPartial: (text) => text.includes('"/src/App.jsx"'),
            retryDelayMs: 0,
        });

        expect(triedModels).toEqual(["gemini-3.5-flash", "gemini-4-hydrogen"]);
        expect(res.modelUsed).toBe("gemini-4-hydrogen");
        expect(res.recoveredPartial).toBe(false);
    });

    it("falls back to non-streaming lite model when all streaming candidates hit 503/stream errors", async () => {
        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(async () => {
                const err = new Error("503 Service Unavailable") as Error & { status: number };
                err.status = 503;
                throw err;
            }),
            generateContent: vi.fn(async ({ model }) => {
                expect(model).toBe("gemini-3.5-flash-lite");
                return {
                    text: '{"assistantMessage":"Recovered via lite","files":{"/src/App.jsx":{"code":"export default function App(){}"}}}',
                    candidates: [{ finishReason: "STOP" }],
                } as unknown as GenerateContentResponse;
            }),
        };

        const res = await streamGeminiWithFallback({
            client: mockClient,
            preferredModel: "gemini-3.6-flash",
            contents: [{ role: "user", parts: [{ text: "Fix bug" }] }],
            config: { responseMimeType: "application/json" },
            retryDelayMs: 0,
        });

        expect(res.modelUsed).toBe("gemini-3.5-flash-lite");
        expect(res.text).toContain("Recovered via lite");
    });

    it("aborts immediately on fatal non-retryable auth errors without burning quota across fallback models", async () => {
        const streamMock = vi.fn(async () => {
            const err = new Error("API key invalid") as Error & { status: number };
            err.status = 401;
            throw err;
        });

        await expect(
            streamGeminiWithFallback({
                client: { generateContentStream: streamMock, generateContent: vi.fn() },
                preferredModel: "gemini-3.5-flash",
                contents: [{ role: "user", parts: [{ text: "Hello" }] }],
                config: {},
                retryDelayMs: 0,
            })
        ).rejects.toThrow("API key invalid");

        expect(streamMock).toHaveBeenCalledTimes(1);
    });

    it("supports non-streaming AST syntax repair fallback via generateGeminiContentWithFallback", async () => {
        const calls: string[] = [];
        let observedTimeout: number | undefined;
        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(),
            generateContent: vi.fn(async ({ model, config }) => {
                calls.push(model);
                observedTimeout = config?.httpOptions?.timeout;
                if (model === "gemini-3.5-flash") {
                    const err = new Error("503 high demand") as Error & { status: number };
                    err.status = 503;
                    throw err;
                }
                return { text: '{"files":{}}' } as unknown as GenerateContentResponse;
            }),
        };

        const res = await generateGeminiContentWithFallback({
            client: mockClient,
            preferredModel: "gemini-3.5-flash",
            contents: [{ role: "user", parts: [{ text: "Repair" }] }],
            config: { responseMimeType: "application/json" },
            timeoutMs: 4000,
            retryDelayMs: 0,
        });

        expect(observedTimeout).toBe(10_000);
        expect(calls).toEqual(["gemini-3.5-flash", "gemini-4-hydrogen"]);
        expect(res.modelUsed).toBe("gemini-4-hydrogen");
        expect(res.text).toBe('{"files":{}}');
    });

    it("produces clear user-facing diagnostics for quota, overload, and sunset errors", () => {
        expect(formatUserFacingGeminiError({ status: 429, message: "RESOURCE_EXHAUSTED" })).toContain("quota");
        expect(formatUserFacingGeminiError({ status: 503, message: "UNAVAILABLE" })).toContain("high demand");
        expect(formatUserFacingGeminiError({ status: 404, message: "NOT_FOUND" })).toContain("GEMINI_MODEL");
    });

    it("gracefully drops external tools if a model rejects tools with JSON output and extracts grounding sources", async () => {
        const generateStreamMock = vi
            .fn()
            .mockRejectedValueOnce(
                Object.assign(new Error("controlled generation is not supported with google_search"), {
                    status: 400,
                })
            )
            .mockResolvedValueOnce(
                yieldChunks([
                    {
                        candidates: [
                            {
                                finishReason: "STOP",
                                groundingMetadata: {
                                    groundingChunks: [
                                        { web: { title: "Stripe Docs", uri: "https://stripe.com/docs" } },
                                    ],
                                },
                                content: {
                                    role: "model",
                                    parts: [{ text: '{"assistantMessage":"Done","files":{"/src/App.jsx":{"code":"export default function App(){}"}}}' }],
                                },
                            },
                        ],
                    } as unknown as GenerateContentResponse,
                ])
            );

        const res = await streamGeminiWithFallback({
            client: { generateContentStream: generateStreamMock, generateContent: vi.fn() },
            preferredModel: "gemini-3.6-flash",
            contents: [{ role: "user", parts: [{ text: "Build pricing" }] }],
            config: {
                responseMimeType: "application/json",
                tools: [{ googleSearch: {} }],
            },
            retryDelayMs: 0,
        });

        expect(res.modelUsed).toBe("gemini-3.6-flash");
        expect(generateStreamMock).toHaveBeenCalledTimes(2);
        expect(res.groundingSources).toEqual([
            { title: "Stripe Docs", uri: "https://stripe.com/docs" },
        ]);
    });

    it("executes native Gemini function-calling improve loop across read_file, patch_file, and done_improving", async () => {
        const patched: Array<{ path: string; code: string; reason: string }> = [];
        let turnCount = 0;

        const mockChats = {
            create: () => ({
                sendMessageStream: vi.fn(async ({ message }) => {
                    turnCount++;
                    if (turnCount === 1) {
                        expect(typeof message).toBe("string");
                        return yieldChunks([
                            {
                                candidates: [
                                    {
                                        content: {
                                            role: "model",
                                            parts: [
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
                    if (turnCount === 2) {
                        const fnParts = message as Array<{ functionResponse?: { response?: { code?: string } } }>;
                        expect(fnParts[0]?.functionResponse?.response?.code).toContain("Light Theme");
                        return yieldChunks([
                            {
                                candidates: [
                                    {
                                        content: {
                                            role: "model",
                                            parts: [
                                                {
                                                    functionCall: {
                                                        id: "fc_2",
                                                        name: "patch_file",
                                                        args: {
                                                            path: "/src/App.jsx",
                                                            search: "<div>Light Theme</div>",
                                                            replace: "<div className=\"dark\">Dark Theme</div>",
                                                            reason: "Enabled dark styling",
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
                            candidates: [
                                {
                                    content: {
                                        role: "model",
                                        parts: [
                                            {
                                                functionCall: {
                                                    id: "fc_3",
                                                    name: "done_improving",
                                                    args: { summary: "Switched app to dark theme." },
                                                },
                                            },
                                        ],
                                    },
                                },
                            ],
                        } as unknown as GenerateContentResponse,
                    ]);
                }),
            }),
        };

        const result = await runGeminiImproveAgent({
            chats: mockChats,
            systemInstruction: "System prompt",
            initialPrompt: "Switch to dark theme",
            files: {
                "/src/App.jsx": {
                    code: "export default function App() { return <div>Light Theme</div>; }",
                },
            },
            onFilePatch: (path, code, reason) => patched.push({ path, code, reason }),
            retryDelayMs: 0,
        });

        expect(result.summary).toBe("Switched app to dark theme.");
        expect(patched).toHaveLength(1);
        expect(patched[0].path).toBe("/src/App.jsx");
        expect(patched[0].code).toContain("Dark Theme");
    });

    it("handles search_files and update_file in improve agent and finalizes cleanly when text ends after patches", async () => {
        const patched: Array<{ path: string; code: string; reason: string }> = [];
        let turnCount = 0;

        const mockChats = {
            create: () => ({
                sendMessageStream: vi.fn(async ({ message }) => {
                    turnCount++;
                    if (turnCount === 1) {
                        return yieldChunks([
                            {
                                candidates: [
                                    {
                                        content: {
                                            role: "model",
                                            parts: [
                                                {
                                                    functionCall: {
                                                        id: "fc_search",
                                                        name: "search_files",
                                                        args: { query: "PricingTier" },
                                                    },
                                                },
                                            ],
                                        },
                                    },
                                ],
                            } as unknown as GenerateContentResponse,
                        ]);
                    }
                    if (turnCount === 2) {
                        const fnParts = message as Array<{
                            functionResponse?: { response?: { matches?: Array<{ path: string; line: number }> } };
                        }>;
                        expect(fnParts[0]?.functionResponse?.response?.matches).toEqual([
                            expect.objectContaining({ path: "/src/data/plans.js", line: 1 }),
                        ]);
                        return yieldChunks([
                            {
                                candidates: [
                                    {
                                        content: {
                                            role: "model",
                                            parts: [
                                                {
                                                    functionCall: {
                                                        id: "fc_update",
                                                        name: "update_file",
                                                        args: {
                                                            path: "/src/components/PricingBadge.jsx",
                                                            code: "export function PricingBadge() { return <span>Pro</span>; }",
                                                            reason: "Created Pro pricing badge",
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
                            candidates: [
                                {
                                    content: {
                                        role: "model",
                                        parts: [{ text: "Added PricingBadge component." }],
                                    },
                                },
                            ],
                        } as unknown as GenerateContentResponse,
                    ]);
                }),
            }),
        };

        const result = await runGeminiImproveAgent({
            chats: mockChats,
            systemInstruction: "System prompt",
            initialPrompt: "Add PricingBadge component",
            files: {
                "/src/data/plans.js": {
                    code: "export const PricingTier = ['Free', 'Pro'];",
                },
            },
            onFilePatch: (path, code, reason) => patched.push({ path, code, reason }),
            retryDelayMs: 0,
        });

        expect(patched).toHaveLength(1);
        expect(patched[0].path).toBe("/src/components/PricingBadge.jsx");
        expect(result.updatedFiles["/src/components/PricingBadge.jsx"]?.code).toContain("PricingBadge");
        expect(result.summary).toContain("Added PricingBadge component.");
    });

    it("excludes internal part.thought reasoning from fallback summary when done_improving tool is omitted", async () => {
        const thoughts: string[] = [];
        let turnCount = 0;
        const mockChats = {
            create: () => ({
                sendMessageStream: vi.fn(async () => {
                    turnCount++;
                    if (turnCount === 1) {
                        return yieldChunks([
                            {
                                candidates: [
                                    {
                                        content: {
                                            role: "model",
                                            parts: [
                                                { text: "Analyzing hero spacing first.", thought: true },
                                                {
                                                    functionCall: {
                                                        id: "fc_hero",
                                                        name: "update_file",
                                                        args: {
                                                            path: "/src/App.jsx",
                                                            code: "export default function App() { return <section>Hero</section>; }",
                                                            reason: "Refine hero",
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
                        makeChunk("Internal chain-of-thought step 2.", { thought: true }),
                        makeChunk("Updated the hero layout cleanly."),
                    ]);
                }),
            }),
        };

        const result = await runGeminiImproveAgent({
            chats: mockChats,
            systemInstruction: "System prompt",
            initialPrompt: "Refine hero layout",
            files: { "/src/App.jsx": { code: "export default function App() { return <div />; }" } },
            onFilePatch: () => {},
            onThinkingText: (t) => thoughts.push(t),
            retryDelayMs: 0,
        });

        expect(thoughts).toContain("Internal chain-of-thought step 2.");
        expect(result.summary).toBe("Updated the hero layout cleanly.");
        expect(result.summary).not.toContain("Internal chain-of-thought");
        expect(result.summary).not.toContain("Analyzing hero spacing first");
    });

    it("treats empty stream errors as retryable and fails over when validateCompletedText rejects stub output", async () => {
        expect(
            classifyGeminiError(new Error("Empty response stream from model gemini-3.5-flash"))
        ).toMatchObject({
            kind: "stream_or_network",
            isRetryable: true,
        });

        const triedModels: string[] = [];
        const mockClient: GeminiModelsClient = {
            generateContentStream: vi.fn(async ({ model }) => {
                triedModels.push(model);
                if (model === "gemini-3.5-flash") {
                    return yieldChunks([
                        makeChunk(
                            '{"assistantMessage":"Partial","files":{"/src/index.css":{"code":"body{}"}}}',
                            { finishReason: "MAX_TOKENS" }
                        ),
                    ]);
                }
                return yieldChunks([
                    makeChunk(
                        '{"assistantMessage":"Full App","files":{"/src/App.jsx":{"code":"import React from \\"react\\"; export default function App() { return <main className=\\"p-6\\">Aether Research</main>; }"}}}'
                    ),
                ]);
            }),
            generateContent: vi.fn(),
        };

        const res = await streamGeminiWithFallback({
            client: mockClient,
            preferredModel: "gemini-3.5-flash",
            contents: [{ role: "user", parts: [{ text: "Build research agent" }] }],
            config: { responseMimeType: "application/json" },
            canRecoverPartial: (text) => text.includes('"/src/App.jsx"'),
            validateCompletedText: (text) => text.includes('"/src/App.jsx"'),
            retryDelayMs: 0,
        });

        expect(triedModels).toEqual(["gemini-3.5-flash", "gemini-4-hydrogen"]);
        expect(res.modelUsed).toBe("gemini-4-hydrogen");
        expect(res.recoveredPartial).toBe(false);
    });
});

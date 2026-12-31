import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GenerateContentResponse } from "@google/genai";
import { generateGeminiContentWithFallback, runGeminiImproveAgent, streamGeminiWithFallback, type GeminiModelsClient, type ModelAttempt } from "@/lib/gemini-client";
import { getModelCooldown, resetModelCooldowns } from "@/lib/gemini-quota";

const chunk = (text: string) => ({ candidates: [{ content: { role: "model", parts: [{ text }] } }] }) as unknown as GenerateContentResponse;
const failure = (status: number, message: string) => Object.assign(new Error(message), { status });
const ask = [{ role: "user", parts: [{ text: "Build" }] }];

/** Never answers, but ends when told to stop, like a real hung request. */
const hang = (signal?: AbortSignal) =>
    new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }))));

function clientWhere(stuck: string[]) {
    const tried: string[] = [];
    const client: GeminiModelsClient = {
        generateContentStream: vi.fn(async ({ model, config }) => {
            tried.push(model);
            if (stuck.includes(model)) return hang(config?.abortSignal);
            return (async function* () {
                yield chunk("a finished answer");
            })();
        }),
        generateContent: vi.fn(),
    };
    return { client, tried };
}

const build = (client: GeminiModelsClient, onAttempt?: (attempt: ModelAttempt) => void) =>
    streamGeminiWithFallback({ client, preferredModel: "gemini-4-hydrogen", contents: ask, config: {}, retryDelayMs: 0, onAttempt });

describe("a model that never answers", () => {
    beforeEach(() => {
        resetModelCooldowns();
        vi.useFakeTimers();
        return () => vi.useRealTimers();
    });

    it("is given up on after 15 seconds, the next ones after 12", async () => {
        const { client } = clientWhere(["gemini-4-hydrogen", "gemini-3.8-flash"]);
        const started = Date.now();
        const run = build(client);
        await vi.advanceTimersByTimeAsync(27_500);
        const result = await run;
        expect(result.modelUsed).toBe("gemini-3.6-flash");
        expect(Date.now() - started).toBeLessThanOrEqual(27_500);
    });

    it("gives every model more time when there are pictures to look at", async () => {
        const { client } = clientWhere(["gemini-4-hydrogen", "gemini-3.8-flash"]);
        const attempts: ModelAttempt[] = [];
        const run = streamGeminiWithFallback({
            client, preferredModel: "gemini-4-hydrogen", contents: ask, config: {}, retryDelayMs: 0,
            timeouts: { firstChunkMs: 25_000 }, onAttempt: (attempt) => attempts.push(attempt),
        });
        await vi.advanceTimersByTimeAsync(46_000);
        await run;
        expect(attempts.map(({ ms }) => ms).slice(0, 2)).toEqual([25_000, 20_000]);
    });

    it.each([
        ["a huge text", [{ role: "user", parts: [{ text: "x".repeat(170_000) }] }]],
        ["a picture", [{ role: "user", parts: [{ text: "Build" }, { inlineData: { mimeType: "image/png", data: "AAAA" } }] }]],
    ])("isn't paused for everybody when one person sent %s", async (_, contents) => {
        const { client } = clientWhere(["gemini-4-hydrogen"]);
        const run = streamGeminiWithFallback({ client, preferredModel: "gemini-4-hydrogen", contents, config: {}, retryDelayMs: 0 });
        await vi.advanceTimersByTimeAsync(16_000);
        expect((await run).modelUsed).toBe("gemini-3.8-flash");
        expect(getModelCooldown("gemini-4-hydrogen")).toBeNull();
    });

    it("is not asked again by a build that starts a minute later", async () => {
        const { client, tried } = clientWhere(["gemini-4-hydrogen"]);
        const first = build(client);
        await vi.advanceTimersByTimeAsync(16_000);
        await first;
        await vi.advanceTimersByTimeAsync(60_000);
        tried.length = 0;
        expect((await build(client)).modelUsed).toBe("gemini-3.8-flash");
        expect(tried).toEqual(["gemini-3.8-flash"]);
    });

    it("leaves a note of who was asked, for how long and why it was left", async () => {
        const { client } = clientWhere(["gemini-4-hydrogen"]);
        const attempts: ModelAttempt[] = [];
        const run = build(client, (attempt) => attempts.push(attempt));
        await vi.advanceTimersByTimeAsync(16_000);
        await run;
        expect(attempts).toEqual([
            { model: "gemini-4-hydrogen", outcome: "stalled", ms: 15_000 },
            { model: "gemini-3.8-flash", outcome: "answered", ms: expect.any(Number) },
        ]);
    });

    it("does not blame the model when the person pressed Stop", async () => {
        const { client, tried } = clientWhere(["gemini-4-hydrogen"]);
        const stop = new AbortController();
        const run = streamGeminiWithFallback({ client, preferredModel: "gemini-4-hydrogen", contents: ask, config: {}, externalSignal: stop.signal });
        const ended = expect(run).rejects.toThrow();
        await vi.advanceTimersByTimeAsync(1_000);
        stop.abort();
        await ended;
        tried.length = 0;
        const again = build(client);
        await vi.advanceTimersByTimeAsync(16_000);
        await again;
        expect(tried[0]).toBe("gemini-4-hydrogen");
    });
});

describe("small jobs", () => {
    beforeEach(() => resetModelCooldowns());

    it("try every light model before spending a request of the big ones", async () => {
        const tried: string[] = [];
        const client: GeminiModelsClient = {
            generateContentStream: vi.fn(),
            generateContent: vi.fn(async ({ model }) => {
                tried.push(model);
                if (model.includes("lite")) throw failure(503, "high demand");
                return { text: "{}" } as GenerateContentResponse;
            }),
        };
        await generateGeminiContentWithFallback({ client, preferredModel: "gemini-3.5-flash-lite", contents: ask, config: {}, retryDelayMs: 0 });
        expect(tried).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-4-hydrogen"]);
    });

    it("stop trying once their time is used up", async () => {
        vi.useFakeTimers();
        try {
            const client: GeminiModelsClient = {
                generateContentStream: vi.fn(),
                generateContent: vi.fn(
                    ({ config }) =>
                        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), config?.httpOptions?.timeout))
                ),
            };
            const run = generateGeminiContentWithFallback({
                client, preferredModel: "gemini-3.5-flash-lite", contents: ask, config: {}, timeoutMs: 10_000, totalMs: 20_000, retryDelayMs: 0,
            });
            const ended = expect(run).rejects.toThrow("timeout");
            const started = Date.now();
            await vi.advanceTimersByTimeAsync(20_500);
            await ended;
            expect(Date.now() - started).toBeLessThanOrEqual(20_500);
            expect(client.generateContent).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("the Pro agent", () => {
    beforeEach(() => {
        resetModelCooldowns();
        vi.useFakeTimers();
        return () => vi.useRealTimers();
    });

    it("leaves a silent model after 20 seconds and remembers it", async () => {
        const tried: string[] = [];
        const chats = {
            create: ({ model }: { model: string }) => ({
                sendMessageStream: async ({ config }: { config?: { abortSignal?: AbortSignal } }) => {
                    tried.push(model);
                    if (tried.length === 1) return hang(config?.abortSignal);
                    return (async function* () {
                        yield {
                            candidates: [{ content: { parts: [{ functionCall: { name: "update_file", args: { path: "/src/App.jsx", code: "export default 1", reason: "x" } } }, { functionCall: { name: "done_improving", args: { summary: "Done." } } }] } }],
                        } as unknown as GenerateContentResponse;
                    })();
                },
            }),
        };
        const run = runGeminiImproveAgent({ chats, systemInstruction: "", initialPrompt: "x", files: {}, onFilePatch: () => {}, retryDelayMs: 0 });
        await vi.advanceTimersByTimeAsync(20_500);
        expect((await run).modelUsed).toBe(tried[1]);
        expect(getModelCooldown(tried[0])?.reason).toBe("stalled");
    });
});

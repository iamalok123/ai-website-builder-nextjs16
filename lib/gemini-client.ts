import {
    ThinkingLevel,
    Type,
    type FunctionDeclaration,
    type GenerateContentConfig,
    type GenerateContentParameters,
    type GenerateContentResponse,
    type Part,
} from "@google/genai";
import { applyPatch, normalizeFilePaths } from "@/lib/ai-json-parser";
import { recordTokens, type UsageStage } from "@/lib/credits/token-recorder";
import {
    allModelsDailyExhausted,
    earliestModelRecovery,
    orderModelsByAvailability,
    recordModelOverloaded,
    recordModelQuotaError,
    recordModelStalled,
    recordModelSuccess,
    recordModelUnavailable,
} from "@/lib/gemini-quota";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const DEFAULT_IMPROVE_GEMINI_MODEL = "gemini-4-hydrogen";
export const DEFAULT_ARCHITECT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const DEPRECATED_GEMINI_MODELS = new Set([
    "gemini-4-argon",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.5-pro",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-2.0-flash-001",
    "gemini-2.0-flash-lite-001",
    "gemini-1.5-flash",
    "gemini-1.5-pro",
]);

/**
 * Active streaming-capable Gemini Flash candidates ordered by token efficiency,
 * speed, and production JSON/AST reliability. Retired 2.5/2.0 models are never included.
 */
export const ACTIVE_GEMINI_STREAM_MODELS = [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3-flash-preview",
    "gemini-3.7-flash",
    "gemini-3.1-flash-lite",
] as const;

/**
 * High-availability unary fallback models used only when every primary
 * streaming Flash model is congested or hits transient stream truncation.
 */
export const ACTIVE_GEMINI_UNARY_FALLBACK_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
] as const;

export type GeminiErrorKind =
    | "model_unavailable"
    | "quota_exceeded"
    | "overloaded"
    | "thinking_unsupported"
    | "tools_unsupported"
    | "stream_or_network"
    | "fatal";

export interface ClassifiedGeminiError {
    kind: GeminiErrorKind;
    status?: number;
    isRetryable: boolean;
    message: string;
}

export interface GeminiModelsClient {
    generateContentStream: (
        params: GenerateContentParameters
    ) => Promise<AsyncGenerator<GenerateContentResponse>>;
    generateContent: (
        params: GenerateContentParameters
    ) => Promise<GenerateContentResponse>;
}

/**
 * Strips any `models/` prefix and returns normalized active model IDs,
 * filtering out sunset/deprecated models that return 404.
 */
export function normalizeGeminiModelName(model?: string | null): string | null {
    if (!model) return null;
    const clean = model.trim().replace(/^models\//i, "");
    if (!clean || DEPRECATED_GEMINI_MODELS.has(clean)) {
        return null;
    }
    return clean;
}

const isLight = (model: string) => model.includes("lite");

/** The big models allow few requests a day, and those are for building. A job for a light model uses them last. */
const lightFirst = (models: string[]) =>
    isLight(models[0]) ? [...models.filter(isLight), ...models.filter((model) => !isLight(model))] : models;

/**
 * Builds a deduplicated, prioritized list of active streaming Gemini models.
 * Ensures deprecated models like gemini-2.5-flash are never selected.
 */
export function getGeminiCandidateModels(preferredModel?: string | null): string[] {
    const normalizedPreferred = normalizeGeminiModelName(preferredModel);
    const ordered = [
        ...(normalizedPreferred ? [normalizedPreferred] : []),
        ...ACTIVE_GEMINI_STREAM_MODELS,
    ];
    return orderModelsByAvailability(lightFirst([...new Set(ordered)]));
}

/**
 * Remembers why a model failed so later requests skip it until it recovers
 * (daily quota → next Pacific midnight; per-minute quota → Google's retry hint).
 */
export function noteGeminiModelFailure(model: string, classified: ClassifiedGeminiError): void {
    if (classified.kind === "quota_exceeded") {
        recordModelQuotaError(model, classified.message);
    } else if (classified.kind === "model_unavailable") {
        recordModelUnavailable(model);
    } else if (classified.kind === "overloaded" || classified.kind === "stream_or_network") {
        recordModelOverloaded(model);
    }
}

function allKnownGeminiModels(): string[] {
    return [...new Set([...ACTIVE_GEMINI_STREAM_MODELS, ...ACTIVE_GEMINI_UNARY_FALLBACK_MODELS])];
}

/**
 * Builds candidate models for the native Gemini function-calling agent in `/api/improve`.
 * Prioritizes `GEMINI_IMPROVE_MODEL` or `gemini-4-hydrogen` (Free-tier flagship UI quality),
 * then fails over cleanly through active Flash models.
 */
export function getImproveCandidateModels(
    preferredImproveModel?: string | null,
    fallbackPrimaryModel?: string | null
): string[] {
    const normalizedImprove = normalizeGeminiModelName(preferredImproveModel);
    const normalizedFallback = normalizeGeminiModelName(fallbackPrimaryModel);
    const ordered = [
        ...(normalizedImprove ? [normalizedImprove] : []),
        DEFAULT_IMPROVE_GEMINI_MODEL,
        ...(normalizedFallback ? [normalizedFallback] : []),
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.5-flash",
        "gemini-3-flash-preview",
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
    ];
    return orderModelsByAvailability([...new Set(ordered)]);
}

function extractErrorStatusCode(err: unknown): number | undefined {
    if (!err || typeof err !== "object") return undefined;
    const obj = err as { status?: unknown; code?: unknown; message?: unknown };
    if (typeof obj.status === "number") return obj.status;
    if (typeof obj.code === "number") return obj.code;
    if (typeof obj.message === "string") {
        const jsonCode = obj.message.match(/"code"\s*:\s*(\d{3})/);
        if (jsonCode) return Number(jsonCode[1]);
    }
    return undefined;
}

/**
 * Classifies Gemini SDK, HTTP, and stream errors so transient congestion (503/504),
 * model sunset (404), rate limits (429), and mid-stream drops fail over cleanly.
 */
export function classifyGeminiError(err: unknown): ClassifiedGeminiError {
    const errObj = (err && typeof err === "object" ? err : {}) as {
        name?: string;
        status?: number;
        code?: string | number;
        message?: string;
        cause?: { code?: string };
    };
    const message = errObj.message || (typeof err === "string" ? err : String(err ?? ""));
    const status = extractErrorStatusCode(err);
    const causeCode = errObj.cause?.code;

    if (status === 400 && /thinking|thinkingConfig|thinkingLevel/i.test(message)) {
        return { kind: "thinking_unsupported", status, isRetryable: true, message };
    }

    if (
        status === 400 &&
        /google_?search|url_?context|grounding|controlled generation is not supported with|tool.*response_mime_type|response_mime_type.*tool/i.test(
            message
        )
    ) {
        return { kind: "tools_unsupported", status, isRetryable: true, message };
    }

    if (
        status === 404 ||
        /NOT_FOUND|no longer available|is not found|not supported for generateContent/i.test(message)
    ) {
        return { kind: "model_unavailable", status: status ?? 404, isRetryable: true, message };
    }

    if (
        status === 429 ||
        /RESOURCE_EXHAUSTED|quota|rate[- ]?limit|Too Many Requests/i.test(message)
    ) {
        return { kind: "quota_exceeded", status: status ?? 429, isRetryable: true, message };
    }

    if (
        status === 503 ||
        status === 502 ||
        status === 500 ||
        status === 504 ||
        /\b(503|504|502|500)\b|UNAVAILABLE|high demand|DEADLINE_EXCEEDED|overloaded|Service Unavailable/i.test(
            message
        )
    ) {
        return { kind: "overloaded", status, isRetryable: true, message };
    }

    if (
        errObj.name === "AbortError" ||
        errObj.code === "ECONNRESET" ||
        causeCode === "ECONNRESET" ||
        errObj.code === "ETIMEDOUT" ||
        causeCode === "ETIMEDOUT" ||
        /aborted|timeout|terminated|Incomplete JSON segment|Incomplete application output|Empty response stream|Response body is empty|fetch failed/i.test(
            message
        )
    ) {
        return { kind: "stream_or_network", status, isRetryable: true, message };
    }

    return { kind: "fatal", status, isRetryable: false, message };
}

/**
 * Formats an error from Gemini generation/improvement into an accurate, user-safe message.
 */
export function formatUserFacingGeminiError(err: unknown): string {
    const classified = classifyGeminiError(err);

    switch (classified.kind) {
        case "quota_exceeded": {
            const models = allKnownGeminiModels();
            if (allModelsDailyExhausted(models)) {
                const recovery = earliestModelRecovery(models);
                const hours = recovery ? Math.max(1, Math.round((recovery - Date.now()) / 3_600_000)) : null;
                return `Today's free Gemini quota is used up on every model. It resets at midnight Pacific time${hours ? ` (in about ${hours} hour${hours === 1 ? "" : "s"})` : ""}. Your credit was not charged.`;
            }
            return "Gemini's per-minute quota was reached. Please wait about a minute and try again. Your credit was not charged.";
        }
        case "overloaded":
            return "Gemini AI servers are experiencing high demand across fallback models. Please try again in a few moments.";
        case "model_unavailable":
            return "Configured Gemini AI model is no longer available. Please update GEMINI_MODEL to gemini-3.5-flash or gemini-3.8-flash.";
        case "stream_or_network":
            return "The AI connection timed out or was interrupted. Please try again.";
        default:
            return "Something went wrong while generating with Gemini AI. Please try again.";
    }
}

function buildAttemptConfig(
    useThinking: boolean,
    useTools: boolean,
    config: Omit<GenerateContentConfig, "abortSignal">
) {
    const base: Omit<GenerateContentConfig, "abortSignal"> = { ...config };
    if (!useTools) {
        delete base.tools;
    }
    if (!useThinking) {
        delete base.thinkingConfig;
        return base;
    }

    return {
        ...base,
        thinkingConfig: {
            includeThoughts: true,
            thinkingLevel: ThinkingLevel.LOW,
            ...(base.thinkingConfig || {}),
        },
    };
}

export interface GroundingSource {
    title?: string;
    uri: string;
}

function collectGroundingSources(
    candidate: NonNullable<GenerateContentResponse["candidates"]>[number] | undefined,
    target: Map<string, GroundingSource>
): void {
    const chunks = candidate?.groundingMetadata?.groundingChunks;
    if (Array.isArray(chunks)) {
        for (const chunk of chunks) {
            const uri = chunk?.web?.uri;
            if (typeof uri === "string" && uri.startsWith("http")) {
                target.set(uri, { title: chunk?.web?.title || undefined, uri });
            }
        }
    }
    const urlMeta = candidate?.urlContextMetadata?.urlMetadata;
    if (Array.isArray(urlMeta)) {
        for (const entry of urlMeta) {
            const uri = entry?.retrievedUrl;
            if (typeof uri === "string" && uri.startsWith("http") && !target.has(uri)) {
                target.set(uri, { uri });
            }
        }
    }
}

function extractThoughtLabel(text: string): string | null {
    const boldMatch = text.match(/\*\*([^*]{4,60})\*\*/);
    if (boldMatch) return boldMatch[1].trim();

    const sentence = text.split(/[.\n]/)[0].trim();
    if (sentence.length >= 8 && sentence.length <= 80) return sentence;

    return null;
}

function sleep(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface StreamWithFallbackOptions {
    client: GeminiModelsClient;
    preferredModel?: string | null;
    contents: GenerateContentParameters["contents"];
    config: Omit<GenerateContentConfig, "abortSignal">;
    onThoughtLabel?: (label: string) => void;
    onThoughtDetail?: (heading: string | null, thoughtText: string) => void;
    onStatus?: (message: string) => void;
    onTextChunk?: (accumulatedText: string) => void;
    onAttempt?: (attempt: ModelAttempt) => void;
    canRecoverPartial?: (accumulatedText: string) => boolean;
    /** Optional validator run when a stream/unary call finishes without throwing. */
    validateCompletedText?: (accumulatedText: string) => boolean;
    externalSignal?: AbortSignal;
    timeouts?: {
        firstChunkMs?: number;
        idleMs?: number;
        totalMs?: number;
        unaryMs?: number;
    };
    /** Delay scale (override to 0 in unit tests) */
    retryDelayMs?: number;
}

export interface GeminiUsageSummary {
    promptTokenCount?: number;
    thoughtsTokenCount?: number;
    responseTokenCount?: number;
}

export interface StreamWithFallbackResult {
    text: string;
    modelUsed: string;
    finishReason?: string;
    recoveredPartial: boolean;
    groundingSources?: GroundingSource[];
    reasoningText?: string;
    usage?: GeminiUsageSummary;
}

/** How long a model may stay silent. Healthy ones begin within about 8 seconds, thinking included. */
const FIRST_WORD_MS = 15_000;
/** After one silent model the person has waited enough, so the others get a bit less. */
const NEXT_FIRST_WORD_SHARE = 0.8;
/** The agent sends whole files with every step, which takes a model a little longer to read. */
const AGENT_FIRST_WORD_MS = 20_000;
/** Less time than this is not worth a request. */
const MIN_UNARY_MS = 10_000;

/** The most that an ordinary change to a big project sends. */
const ORDINARY_CHARS = 160_000;

/** Whether this much could keep a healthy model silent, which says nothing about how it treats others. */
function isHeavy(contents: GenerateContentParameters["contents"]): boolean {
    let chars = 0;
    for (const turn of [contents].flat()) {
        if (typeof turn === "string") chars += turn.length;
        else {
            for (const part of "parts" in turn ? (turn.parts ?? []) : [turn as Part]) {
                if (part.inlineData || part.fileData) return true;
                chars += part.text?.length ?? 0;
            }
        }
    }
    return chars > ORDINARY_CHARS;
}

/** One model asked during a run. Saved with the run, so slow builds can be explained later. */
export interface ModelAttempt {
    model: string;
    outcome: "answered" | "stalled" | "incomplete" | GeminiErrorKind;
    ms: number;
}

/** After this many finished answers without a usable app, the prompt is the cause and not the model. */
const MAX_INCOMPLETE_ANSWERS = 3;

/**
 * Streams a Gemini response with automatic multi-model failover covering:
 * - Initial connection 503/429/404/504 errors
 * - Hung/stalled streams via first-chunk & inter-chunk inactivity watchdogs
 * - Mid-stream drops before usable JSON files are produced
 * - ThinkingConfig incompatibility auto-downgrade
 * - Non-streaming lite fallback if every streaming model fails
 */
export async function streamGeminiWithFallback(
    options: StreamWithFallbackOptions
): Promise<StreamWithFallbackResult> {
    const {
        client,
        preferredModel,
        contents,
        config,
        onThoughtLabel,
        onThoughtDetail,
        onStatus,
        onTextChunk,
        onAttempt,
        canRecoverPartial,
        validateCompletedText,
        externalSignal,
        timeouts,
        retryDelayMs = 450,
    } = options;

    const firstChunkMs = timeouts?.firstChunkMs ?? FIRST_WORD_MS;
    const idleMs = timeouts?.idleMs ?? 45000;
    const totalMs = timeouts?.totalMs ?? 150000;
    const unaryMs = timeouts?.unaryMs ?? 45000;

    const streamCandidates = getGeminiCandidateModels(preferredModel);
    let lastError: unknown;
    let lastEmitTime = 0;

    let incompleteAnswers = 0;
    for (let idx = 0; idx < streamCandidates.length; idx++) {
        const model = streamCandidates[idx];
        let useThinking = config.thinkingConfig !== undefined;
        let useTools = Array.isArray(config.tools) && config.tools.length > 0;

        for (let compatPass = 0; compatPass < 3; compatPass++) {
            const attemptController = new AbortController();
            const attemptStartedAt = Date.now();
            const report = (outcome: ModelAttempt["outcome"]) =>
                onAttempt?.({ model, outcome, ms: Date.now() - attemptStartedAt });
            let gotAnyChunk = false;
            let stalled = false;
            let idleTimer: ReturnType<typeof setTimeout> | undefined;

            const onExternalAbort = () => attemptController.abort();
            if (externalSignal) {
                if (externalSignal.aborted) {
                    throw new Error("Request aborted");
                }
                externalSignal.addEventListener("abort", onExternalAbort, { once: true });
            }

            const totalTimer = setTimeout(() => attemptController.abort(), totalMs);
            const attemptFirstChunkMs = idx === 0 ? firstChunkMs : firstChunkMs * NEXT_FIRST_WORD_SHARE;
            const firstChunkTimer = setTimeout(() => {
                if (gotAnyChunk) return;
                stalled = true;
                attemptController.abort();
            }, attemptFirstChunkMs);

            const refreshIdleTimer = () => {
                if (idleTimer) clearTimeout(idleTimer);
                idleTimer = setTimeout(() => attemptController.abort(), idleMs);
            };

            let accumulated = "";
            let lastFinishReason: string | undefined;
            const collectedSources = new Map<string, GroundingSource>();
            let completedValidationFailed = false;
            let lastUsage: GeminiUsageSummary | undefined;
            let rawUsage: GenerateContentResponse["usageMetadata"];
            let lastThoughtDetailTime = 0;
            let accumulatedThoughtText = "";
            let lastThoughtHeading: string | null = null;

            try {
                const attemptConfig = buildAttemptConfig(useThinking, useTools, config);
                const stream = await client.generateContentStream({
                    model,
                    contents,
                    config: {
                        ...attemptConfig,
                        abortSignal: attemptController.signal,
                        httpOptions: {
                            ...(attemptConfig.httpOptions || {}),
                            timeout: totalMs,
                        },
                    },
                });

                for await (const chunk of stream) {
                    if (!gotAnyChunk) {
                        gotAnyChunk = true;
                        if (firstChunkTimer) clearTimeout(firstChunkTimer);
                    }
                    refreshIdleTimer();

                    const candidate0 = chunk.candidates?.[0];
                    if (candidate0?.finishReason) {
                        lastFinishReason = candidate0.finishReason;
                    }
                    if (chunk.usageMetadata) {
                        rawUsage = chunk.usageMetadata;
                        lastUsage = {
                            promptTokenCount: chunk.usageMetadata.promptTokenCount,
                            thoughtsTokenCount: chunk.usageMetadata.thoughtsTokenCount,
                            responseTokenCount: chunk.usageMetadata.candidatesTokenCount,
                        };
                    }
                    collectGroundingSources(candidate0, collectedSources);
                    const parts = candidate0?.content?.parts ?? [];

                    for (const part of parts) {
                        if (!part.text) continue;
                        if (part.thought) {
                            const now = Date.now();
                            accumulatedThoughtText += part.text;
                            const label = extractThoughtLabel(part.text);
                            if (label) {
                                lastThoughtHeading = label;
                            }
                            if (onThoughtLabel && label && now - lastEmitTime > 500) {
                                onThoughtLabel(label);
                                lastEmitTime = now;
                            }
                            if (onThoughtDetail && now - lastThoughtDetailTime > 280) {
                                onThoughtDetail(lastThoughtHeading, accumulatedThoughtText);
                                lastThoughtDetailTime = now;
                            }
                        } else {
                            if (onThoughtDetail && accumulatedThoughtText && lastThoughtDetailTime >= 0) {
                                onThoughtDetail(lastThoughtHeading, accumulatedThoughtText);
                                lastThoughtDetailTime = -1;
                            }
                            accumulated += part.text;
                            onTextChunk?.(accumulated);
                        }
                    }
                }

                if (accumulated.trim().length === 0) {
                    throw new Error(`Empty response stream from model ${model}`);
                }

                if (validateCompletedText && !validateCompletedText(accumulated)) {
                    completedValidationFailed = true;
                    throw new Error(`Incomplete application output from model ${model}`);
                }

                if (onThoughtDetail && accumulatedThoughtText.trim()) {
                    onThoughtDetail(lastThoughtHeading, accumulatedThoughtText);
                }

                recordModelSuccess(model);
                report("answered");
                const groundingSources = Array.from(collectedSources.values());
                return {
                    text: accumulated,
                    modelUsed: model,
                    finishReason: lastFinishReason,
                    recoveredPartial: false,
                    ...(groundingSources.length > 0 ? { groundingSources } : {}),
                    ...(accumulatedThoughtText.trim()
                        ? { reasoningText: accumulatedThoughtText.trim() }
                        : {}),
                    ...(lastUsage ? { usage: lastUsage } : {}),
                };
            } catch (err: unknown) {
                lastError = err;

                // If user explicitly canceled, rethrow immediately without fallback
                if (externalSignal?.aborted) {
                    throw err;
                }

                // If stream truncated near completion with parseable files, recover cleanly
                if (
                    !completedValidationFailed &&
                    accumulated.length > 0 &&
                    canRecoverPartial?.(accumulated)
                ) {
                    console.info(
                        `[gen-ai-code] Resilient stream recovery on ${model}: using valid accumulated files (${accumulated.length} bytes).`
                    );
                    report("answered");
                    const groundingSources = Array.from(collectedSources.values());
                    return {
                        text: accumulated,
                        modelUsed: model,
                        finishReason: lastFinishReason,
                        recoveredPartial: true,
                        ...(groundingSources.length > 0 ? { groundingSources } : {}),
                        ...(accumulatedThoughtText.trim()
                            ? { reasoningText: accumulatedThoughtText.trim() }
                            : {}),
                        ...(lastUsage ? { usage: lastUsage } : {}),
                    };
                }

                const classified = classifyGeminiError(err);

                if (classified.kind === "thinking_unsupported" && useThinking) {
                    console.warn(`[gen-ai-code] Model ${model} rejected thinkingConfig, retrying without thoughts...`);
                    useThinking = false;
                    continue;
                }

                if (classified.kind === "tools_unsupported" && useTools) {
                    console.warn(`[gen-ai-code] Model ${model} rejected tools with JSON output, retrying without tools...`);
                    useTools = false;
                    continue;
                }

                if (!classified.isRetryable) {
                    throw err;
                }
                report(completedValidationFailed ? "incomplete" : stalled ? "stalled" : classified.kind);
                if (completedValidationFailed) {
                    // The model works; this prompt just doesn't lead to a usable app. More models rarely help.
                    if (++incompleteAnswers >= MAX_INCOMPLETE_ANSWERS) throw err;
                } else if (stalled) {
                    if (!isHeavy(contents)) recordModelStalled(model);
                } else {
                    noteGeminiModelFailure(model, classified);
                }

                const nextModel = streamCandidates[idx + 1];
                console.warn(
                    `[gen-ai-code] Model ${model} failed (${stalled ? "stalled" : classified.kind}${classified.status ? ` ${classified.status}` : ""}). ${
                        nextModel ? `Switching to ${nextModel}...` : "Trying unary lite fallback..."
                    }`
                );
                if (onStatus) {
                    onStatus(
                        nextModel
                            ? `Switching to ${nextModel}…`
                            : "Trying high-availability backup model…"
                    );
                }

                // Quota and missing-model errors are per model: switching needs no backoff.
                const waitMs =
                    classified.kind === "model_unavailable" || classified.kind === "quota_exceeded"
                        ? 0
                        : retryDelayMs;
                await sleep(waitMs);
                break; // Move to next model candidate
            } finally {
                recordTokens("generate", model, rawUsage);
                clearTimeout(totalTimer);
                if (firstChunkTimer) clearTimeout(firstChunkTimer);
                if (idleTimer) clearTimeout(idleTimer);
                if (externalSignal) {
                    externalSignal.removeEventListener("abort", onExternalAbort);
                }
            }
        }
    }

    // Final safety net: non-streaming request on lightweight high-availability models
    const unaryFallbacks = ACTIVE_GEMINI_UNARY_FALLBACK_MODELS.filter(
        (m) => !streamCandidates.includes(m)
    );
    const allUnaryCandidates = orderModelsByAvailability(
        unaryFallbacks.length > 0 ? unaryFallbacks : [...ACTIVE_GEMINI_UNARY_FALLBACK_MODELS]
    );

    for (const model of allUnaryCandidates) {
        if (externalSignal?.aborted) throw lastError ?? new Error("Request aborted");
        const unaryStartedAt = Date.now();
        try {
            if (onStatus) {
                onStatus(`Retrying with ${model}…`);
            }
            const unaryConfig = buildAttemptConfig(false, false, config);
            const response = await client.generateContent({
                model,
                contents,
                config: {
                    ...unaryConfig,
                    abortSignal: externalSignal,
                    httpOptions: {
                        ...(unaryConfig.httpOptions || {}),
                        timeout: unaryMs,
                    },
                },
            });
            recordTokens("generate", model, response.usageMetadata);
            const text = response.text || "";
            onAttempt?.({ model, outcome: text.trim() ? "answered" : "incomplete", ms: Date.now() - unaryStartedAt });
            if (text.trim().length > 0) recordModelSuccess(model);
            if (text.trim().length > 0 && (!validateCompletedText || validateCompletedText(text))) {
                return {
                    text,
                    modelUsed: model,
                    finishReason: response.candidates?.[0]?.finishReason,
                    recoveredPartial: false,
                };
            }
            if (text.trim().length > 0) {
                lastError = new Error(`Incomplete application output from model ${model}`);
            }
        } catch (err: unknown) {
            lastError = err;
            if (externalSignal?.aborted) throw err;
            const classified = classifyGeminiError(err);
            onAttempt?.({ model, outcome: classified.kind, ms: Date.now() - unaryStartedAt });
            console.warn(`[gen-ai-code] Unary fallback ${model} failed (${classified.kind}).`);
            if (!classified.isRetryable) throw err;
            noteGeminiModelFailure(model, classified);
        }
    }

    throw lastError ?? new Error("All Gemini models are currently unavailable.");
}

export interface GenerateWithFallbackOptions {
    client: GeminiModelsClient;
    preferredModel?: string | null;
    contents: GenerateContentParameters["contents"];
    config: Omit<GenerateContentConfig, "abortSignal">;
    externalSignal?: AbortSignal;
    timeoutMs?: number;
    /** Time for all models together. */
    totalMs?: number;
    retryDelayMs?: number;
    /** What the call is for, in the token records. */
    usageStage?: UsageStage;
}

/**
 * Calls `ai.models.generateContent` across the active Gemini candidate chain
 * for targeted non-streaming tasks (e.g., AST syntax self-healing).
 */
export async function generateGeminiContentWithFallback(
    options: GenerateWithFallbackOptions
): Promise<{ text: string; modelUsed: string; groundingSources?: GroundingSource[] }> {
    const {
        client,
        preferredModel,
        contents,
        config,
        externalSignal,
        timeoutMs = 45000,
        totalMs = 120_000,
        retryDelayMs = 350,
        usageStage = "repair",
    } = options;

    const known = [...new Set([...getGeminiCandidateModels(preferredModel), ...ACTIVE_GEMINI_UNARY_FALLBACK_MODELS])];
    const candidates = orderModelsByAvailability(lightFirst(known));

    let lastError: unknown;
    const startedAt = Date.now();

    for (const model of candidates) {
        if (externalSignal?.aborted) {
            throw new Error("Request aborted");
        }
        const timeLeft = totalMs - (Date.now() - startedAt);
        if (lastError && timeLeft < MIN_UNARY_MS) break;
        try {
            const response = await client.generateContent({
                model,
                contents,
                config: {
                    ...config,
                    ...(externalSignal ? { abortSignal: externalSignal } : {}),
                    httpOptions: {
                        ...(config.httpOptions || {}),
                        timeout: Math.min(Math.max(MIN_UNARY_MS, timeoutMs), Math.max(MIN_UNARY_MS, timeLeft)),
                    },
                },
            });
            recordModelSuccess(model);
            recordTokens(usageStage, model, response.usageMetadata);
            const collectedSources = new Map<string, GroundingSource>();
            collectGroundingSources(response.candidates?.[0], collectedSources);
            const groundingSources = Array.from(collectedSources.values());
            return {
                text: response.text || "",
                modelUsed: model,
                ...(groundingSources.length > 0 ? { groundingSources } : {}),
            };
        } catch (err: unknown) {
            lastError = err;
            if (externalSignal?.aborted) throw err;
            const classified = classifyGeminiError(err);
            if (!classified.isRetryable) throw err;
            noteGeminiModelFailure(model, classified);
            console.warn(`[gen-ai-code] Repair call on ${model} failed (${classified.kind}), falling back...`);
            await sleep(
                classified.kind === "model_unavailable" || classified.kind === "quota_exceeded"
                    ? 0
                    : retryDelayMs
            );
        }
    }

    throw lastError ?? new Error("All Gemini models failed during generation.");
}

export interface GeminiChatSessionLike {
    sendMessageStream: (params: {
        message: string | Part[];
        config?: GenerateContentConfig;
    }) => Promise<AsyncGenerator<GenerateContentResponse>>;
}

export interface GeminiChatsClientLike {
    create: (params: {
        model: string;
        config?: GenerateContentConfig;
    }) => GeminiChatSessionLike;
}

const IMPROVE_TOOL_DECLARATIONS: FunctionDeclaration[] = [
    {
        name: "read_file",
        description: "Read the complete contents of an existing workspace file.",
        parameters: {
            type: Type.OBJECT,
            properties: {
                path: {
                    type: Type.STRING,
                    description: "Canonical file path, e.g. /src/components/Header.jsx",
                },
            },
            required: ["path"],
        },
    },
    {
        name: "search_files",
        description: "Search across all workspace files for a text snippet or identifier.",
        parameters: {
            type: Type.OBJECT,
            properties: {
                query: {
                    type: Type.STRING,
                    description: "Case-insensitive substring or symbol to search for",
                },
            },
            required: ["query"],
        },
    },
    {
        name: "patch_file",
        description:
            "Apply a targeted search-and-replace patch to an existing file (preferred for small edits).",
        parameters: {
            type: Type.OBJECT,
            properties: {
                path: {
                    type: Type.STRING,
                    description: "File path, e.g. /src/App.jsx",
                },
                search: {
                    type: Type.STRING,
                    description: "Exact existing code block to replace",
                },
                replace: {
                    type: Type.STRING,
                    description: "Complete replacement block",
                },
                reason: {
                    type: Type.STRING,
                    description: "One short sentence explaining why this change was made",
                },
            },
            required: ["path", "search", "replace", "reason"],
        },
    },
    {
        name: "update_file",
        description: "Create a new file or completely rewrite an existing workspace file.",
        parameters: {
            type: Type.OBJECT,
            properties: {
                path: {
                    type: Type.STRING,
                    description: "File path, e.g. /src/components/DarkToggle.jsx",
                },
                code: {
                    type: Type.STRING,
                    description: "Complete syntactically valid contents of the file",
                },
                reason: {
                    type: Type.STRING,
                    description: "One short sentence explaining what changed",
                },
            },
            required: ["path", "code", "reason"],
        },
    },
    {
        name: "done_improving",
        description: "Call once all file improvements are complete to summarize changes cleanly.",
        parameters: {
            type: Type.OBJECT,
            properties: {
                summary: {
                    type: Type.STRING,
                    description: "Short friendly 1-3 sentence summary of all improvements made",
                },
            },
            required: ["summary"],
        },
    },
];

export interface ImproveAgentToolEvent {
    tool: "read_file" | "search_files" | "patch_file" | "update_file" | "done_improving";
    target?: string;
    reason?: string;
    status: "done" | "error";
}

export interface RunGeminiImproveAgentOptions {
    chats: GeminiChatsClientLike;
    preferredImproveModel?: string | null;
    fallbackPrimaryModel?: string | null;
    systemInstruction: string;
    initialPrompt: string;
    files: Record<string, { code: string }>;
    /** `isThought` is false for the model's visible answer. */
    onThinkingText?: (text: string, isThought: boolean) => void;
    onThoughtDelta?: (heading: string | null, accumulatedThought: string) => void;
    onToolAction?: (action: ImproveAgentToolEvent) => void;
    onStatus?: (message: string) => void;
    onFilePatch: (path: string, code: string, reason: string) => void;
    externalSignal?: AbortSignal;
    maxTurns?: number;
    turnTimeoutMs?: number;
    retryDelayMs?: number;
}

export interface RunGeminiImproveAgentResult {
    summary: string;
    updatedFiles: Record<string, { code: string }>;
    modelUsed: string;
    reasoningText?: string;
    usage?: GeminiUsageSummary;
}

/**
 * Executes a multi-turn function-calling Improve Agent directly via `@google/genai`
 * `ai.chats.create` + `chat.sendMessageStream`, preserving Gemini 3 `thoughtSignature`
 * state automatically without third-party wrapper overhead.
 */
export async function runGeminiImproveAgent(
    options: RunGeminiImproveAgentOptions
): Promise<RunGeminiImproveAgentResult> {
    const {
        chats,
        preferredImproveModel,
        fallbackPrimaryModel,
        systemInstruction,
        initialPrompt,
        files,
        onThinkingText,
        onThoughtDelta,
        onToolAction,
        onStatus,
        onFilePatch,
        externalSignal,
        maxTurns = 12,
        turnTimeoutMs = 90_000,
        retryDelayMs = 450,
    } = options;

    const idleTimeoutMs = 45_000;
    const totalBudgetMs = 210_000;
    const agentStartedAt = Date.now();

    const candidateModels = getImproveCandidateModels(
        preferredImproveModel,
        fallbackPrimaryModel
    );

    const workingFiles: Record<string, { code: string }> = { ...files };
    const agentUpdatedFiles: Record<string, { code: string }> = {};
    let hasAppliedPatches = false;
    let lastError: unknown;

    for (let idx = 0; idx < candidateModels.length; idx++) {
        if (externalSignal?.aborted) {
            throw new Error("Request aborted");
        }
        if (Date.now() - agentStartedAt >= totalBudgetMs) {
            throw lastError ?? new Error("Agent run exceeded time budget.");
        }

        const model = candidateModels[idx];
        onStatus?.(
            idx === 0
                ? "Zephyre agent starting…"
                : `Switching agent to ${model}…`
        );

        let useThinking = true;
        let stalled = false;

        for (let compatPass = 0; compatPass < 2; compatPass++) {
            const baseConfig: GenerateContentConfig = {
                systemInstruction,
                temperature: 0.35,
                maxOutputTokens: 65536,
                tools: [{ functionDeclarations: IMPROVE_TOOL_DECLARATIONS }],
                ...(useThinking
                    ? {
                          thinkingConfig: {
                              includeThoughts: true,
                              thinkingLevel: ThinkingLevel.LOW,
                          },
                      }
                    : {}),
            };

            try {
                const chat = chats.create({ model, config: baseConfig });
                let nextMessage: string | Part[] = initialPrompt;
                let finalSummary = "";
                let doneCalled = false;
                let lastAssistantText = "";
                let accumulatedThoughts = "";
                let lastAgentUsage: GeminiUsageSummary | undefined;
                let lastAgentThoughtHeading: string | null = null;

                for (let turn = 0; turn < maxTurns; turn++) {
                    if (externalSignal?.aborted) {
                        throw new Error("Request aborted");
                    }
                    if (Date.now() - agentStartedAt >= totalBudgetMs) {
                        throw new Error("Agent run exceeded time budget.");
                    }

                    const turnController = new AbortController();
                    const onExternalAbort = () => turnController.abort();
                    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
                    const turnTimer = setTimeout(() => turnController.abort(), turnTimeoutMs);
                    let idleTimer = setTimeout(() => {
                        // Later turns carry everything that was read so far, so only the first one is comparable.
                        stalled = turn === 0 && !isHeavy(initialPrompt);
                        turnController.abort();
                    }, AGENT_FIRST_WORD_MS);
                    const resetIdleTimer = () => {
                        clearTimeout(idleTimer);
                        idleTimer = setTimeout(() => turnController.abort(), idleTimeoutMs);
                    };

                    let turnUsage: GenerateContentResponse["usageMetadata"];
                    const turnFunctionCalls: Array<{
                        id?: string;
                        name: string;
                        args: Record<string, unknown>;
                    }> = [];

                    try {
                        const stream = await chat.sendMessageStream({
                            message: nextMessage,
                            config: {
                                ...baseConfig,
                                abortSignal: turnController.signal,
                                httpOptions: { timeout: turnTimeoutMs },
                            },
                        });

                        let turnAssistantText = "";
                        for await (const chunk of stream) {
                            resetIdleTimer();
                            if (chunk.usageMetadata) {
                                turnUsage = chunk.usageMetadata;
                                lastAgentUsage = {
                                    promptTokenCount: chunk.usageMetadata.promptTokenCount,
                                    thoughtsTokenCount: chunk.usageMetadata.thoughtsTokenCount,
                                    responseTokenCount: chunk.usageMetadata.candidatesTokenCount,
                                };
                            }
                            const parts = chunk.candidates?.[0]?.content?.parts ?? [];
                            for (const part of parts) {
                                if (part.text) {
                                    if (part.thought) {
                                        accumulatedThoughts += part.text;
                                        const heading = extractThoughtLabel(part.text);
                                        if (heading) lastAgentThoughtHeading = heading;
                                        onThoughtDelta?.(lastAgentThoughtHeading, accumulatedThoughts);
                                    } else {
                                        turnAssistantText += part.text;
                                    }
                                    onThinkingText?.(part.text, Boolean(part.thought));
                                }
                                if (part.functionCall?.name) {
                                    turnFunctionCalls.push({
                                        id: part.functionCall.id,
                                        name: part.functionCall.name,
                                        args:
                                            (part.functionCall.args as Record<string, unknown>) ??
                                            {},
                                    });
                                }
                            }
                        }
                        if (turnAssistantText.trim()) {
                            lastAssistantText = turnAssistantText.trim();
                        }
                    } finally {
                        recordTokens("agent", model, turnUsage);
                        clearTimeout(idleTimer);
                        clearTimeout(turnTimer);
                        externalSignal?.removeEventListener("abort", onExternalAbort);
                    }

                    if (externalSignal?.aborted) {
                        throw new Error("Request aborted");
                    }

                    if (turnFunctionCalls.length === 0) {
                        if (hasAppliedPatches) {
                            return {
                                summary:
                                    lastAssistantText.trim().slice(0, 600) ||
                                    "Updated workspace files.",
                                updatedFiles: agentUpdatedFiles,
                                modelUsed: model,
                                ...(accumulatedThoughts.trim()
                                    ? { reasoningText: accumulatedThoughts.trim() }
                                    : {}),
                                ...(lastAgentUsage ? { usage: lastAgentUsage } : {}),
                            };
                        }
                        if (turn === 0) {
                            nextMessage =
                                "Please apply the requested improvements using `patch_file` or `update_file`, and finish by calling `done_improving`.";
                            continue;
                        }
                        break;
                    }

                    const responseParts: Part[] = [];

                    for (const fc of turnFunctionCalls) {
                        let toolOutput: Record<string, unknown>;

                        if (fc.name === "read_file") {
                            const rawPath = String(fc.args.path ?? "");
                            const normalizedMap = normalizeFilePaths({ [rawPath]: { code: "" } });
                            const resolvedPath = Object.keys(normalizedMap)[0] ?? rawPath;
                            const found = workingFiles[resolvedPath] ?? workingFiles[rawPath];
                            toolOutput = found
                                ? { exists: true, path: resolvedPath, code: found.code }
                                : {
                                      exists: false,
                                      error: `File ${rawPath} not found. Available files: ${Object.keys(workingFiles).join(", ")}`,
                                  };
                            onToolAction?.({
                                tool: "read_file",
                                target: resolvedPath,
                                status: found ? "done" : "error",
                            });
                        } else if (fc.name === "search_files") {
                            const query = String(fc.args.query ?? "").trim().toLowerCase();
                            const matches: Array<{ path: string; line: number; text: string }> = [];
                            if (query) {
                                for (const [fPath, fObj] of Object.entries(workingFiles)) {
                                    const lines = (fObj?.code ?? "").split("\n");
                                    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
                                        if (lines[lIdx].toLowerCase().includes(query)) {
                                            matches.push({
                                                path: fPath,
                                                line: lIdx + 1,
                                                text: lines[lIdx].trim().slice(0, 140),
                                            });
                                            if (matches.length >= 25) break;
                                        }
                                    }
                                    if (matches.length >= 25) break;
                                }
                            }
                            toolOutput = { matches };
                            onToolAction?.({
                                tool: "search_files",
                                target: query || "workspace",
                                reason: `${matches.length} match${matches.length === 1 ? "" : "es"}`,
                                status: "done",
                            });
                        } else if (fc.name === "patch_file") {
                            const rawPath = String(fc.args.path ?? "");
                            const search = String(fc.args.search ?? "");
                            const replace = String(fc.args.replace ?? "");
                            const reason = String(fc.args.reason ?? "Updated file");
                            const normalizedMap = normalizeFilePaths({ [rawPath]: { code: "" } });
                            const normalizedPath = Object.keys(normalizedMap)[0] ?? rawPath;
                            const existing = workingFiles[normalizedPath] ?? workingFiles[rawPath];

                            if (!existing?.code) {
                                toolOutput = {
                                    applied: false,
                                    error: `Cannot patch missing file ${normalizedPath}. Call update_file to create it or read_file first.`,
                                };
                                onToolAction?.({
                                    tool: "patch_file",
                                    target: normalizedPath,
                                    status: "error",
                                });
                            } else {
                                const patchRes = applyPatch(existing.code, { search, replace });
                                if (!patchRes.success) {
                                    toolOutput = {
                                        applied: false,
                                        error: `Exact search block not found in ${normalizedPath}. Call read_file to inspect exact lines or use update_file.`,
                                    };
                                    onToolAction?.({
                                        tool: "patch_file",
                                        target: normalizedPath,
                                        status: "error",
                                    });
                                } else {
                                    hasAppliedPatches = true;
                                    const patchedNormalized = normalizeFilePaths({
                                        [normalizedPath]: { code: patchRes.code },
                                    });
                                    const [finalPath, finalFile] =
                                        Object.entries(patchedNormalized)[0] ?? [
                                            normalizedPath,
                                            { code: patchRes.code },
                                        ];
                                    workingFiles[finalPath] = finalFile;
                                    agentUpdatedFiles[finalPath] = finalFile;
                                    onThinkingText?.(`\n\nUpdating \`${finalPath}\`…`, true);
                                    onFilePatch(finalPath, finalFile.code, reason);
                                    toolOutput = { applied: true, path: finalPath, reason };
                                    onToolAction?.({
                                        tool: "patch_file",
                                        target: finalPath,
                                        reason,
                                        status: "done",
                                    });
                                }
                            }
                        } else if (fc.name === "update_file") {
                            const rawPath = String(fc.args.path ?? "");
                            const code = String(fc.args.code ?? "");
                            const reason = String(fc.args.reason ?? "Updated file");
                            const normalizedMap = normalizeFilePaths({ [rawPath]: { code } });
                            const [normalizedPath, normalizedFile] =
                                Object.entries(normalizedMap)[0] ?? [rawPath, { code }];
                            hasAppliedPatches = true;
                            workingFiles[normalizedPath] = normalizedFile;
                            agentUpdatedFiles[normalizedPath] = normalizedFile;
                            onThinkingText?.(`\n\nUpdating \`${normalizedPath}\`…`, true);
                            onFilePatch(normalizedPath, normalizedFile.code, reason);
                            toolOutput = { updated: true, path: normalizedPath, reason };
                            onToolAction?.({
                                tool: "update_file",
                                target: normalizedPath,
                                reason,
                                status: "done",
                            });
                        } else if (fc.name === "done_improving") {
                            finalSummary = String(fc.args.summary ?? "Updated workspace files.");
                            doneCalled = true;
                            onThinkingText?.("\n\nFinalizing improvements…", true);
                            toolOutput = { done: true };
                            onToolAction?.({
                                tool: "done_improving",
                                reason: finalSummary,
                                status: "done",
                            });
                        } else {
                            toolOutput = { error: `Unknown tool: ${fc.name}` };
                        }

                        responseParts.push({
                            functionResponse: {
                                ...(fc.id ? { id: fc.id } : {}),
                                name: fc.name,
                                response: toolOutput,
                            },
                        });
                    }

                    if (doneCalled) {
                        recordModelSuccess(model);
                        return {
                            summary: finalSummary || "Updated workspace files.",
                            updatedFiles: agentUpdatedFiles,
                            modelUsed: model,
                            ...(accumulatedThoughts.trim()
                                ? { reasoningText: accumulatedThoughts.trim() }
                                : {}),
                            ...(lastAgentUsage ? { usage: lastAgentUsage } : {}),
                        };
                    }

                    nextMessage = responseParts;
                }

                recordModelSuccess(model);
                return {
                    summary: finalSummary || lastAssistantText.trim() || "Updated workspace files.",
                    updatedFiles: agentUpdatedFiles,
                    modelUsed: model,
                    ...(accumulatedThoughts.trim()
                        ? { reasoningText: accumulatedThoughts.trim() }
                        : {}),
                    ...(lastAgentUsage ? { usage: lastAgentUsage } : {}),
                };
            } catch (err: unknown) {
                lastError = err;
                if (externalSignal?.aborted) {
                    throw err;
                }
                const classified = classifyGeminiError(err);
                if (classified.kind === "thinking_unsupported" && useThinking) {
                    useThinking = false;
                    continue;
                }
                if (stalled) recordModelStalled(model);
                else if (classified.isRetryable) {
                    noteGeminiModelFailure(model, classified);
                }
                if (hasAppliedPatches || !classified.isRetryable || idx === candidateModels.length - 1) {
                    throw err;
                }
                console.warn(
                    `[improve] Model ${model} failed (${classified.kind}), switching to ${candidateModels[idx + 1]}...`
                );
                await sleep(classified.kind === "model_unavailable" ? 0 : retryDelayMs);
                break;
            }
        }
    }

    throw lastError ?? new Error("Agent failed across all Gemini candidate models.");
}

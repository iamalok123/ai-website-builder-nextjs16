import type { Interactions } from "@google/genai";
import { isSafeExternalUrl } from "@/lib/security";
import {
    fetchSafeExternalBinary,
    MAX_ACTIVE_TURN_BINARY_BYTES,
} from "@/lib/media-resolver";

export const STANDARD_DEEP_RESEARCH_AGENT = "deep-research-preview-04-2026";
export const MAX_DEEP_RESEARCH_AGENT = "deep-research-max-preview-04-2026";

export type DeepResearchDepth = "standard" | "max";

export interface DeepResearchSource {
    title: string;
    url: string;
}

export interface DeepResearchProgress {
    latestThought: string | null;
    searchQueries: string[];
    fetchedUrls: string[];
    stepCount: number;
}

export interface DeepResearchUsage {
    totalTokens?: number;
    inputTokens?: number;
    outputTokens?: number;
    thoughtTokens?: number;
}

export interface DeepResearchAttachmentInput {
    name: string;
    type: string;
    size?: number;
    url?: string;
    content?: string;
    base64?: string;
}

export interface DeepResearchWorkspaceContext {
    title?: string;
    stack?: string;
    filePaths?: string[];
}

export interface ExtractedDeepResearchState {
    interactionId: string;
    status: string;
    brief: string | null;
    progress: DeepResearchProgress;
    sources: DeepResearchSource[];
    visualizationsCount: number;
    usage?: DeepResearchUsage;
    errorMessage?: string;
}

/**
 * Resolves ordered Deep Research agent candidates based on requested depth,
 * automatically falling back from Max to Standard if unavailable on the API key tier.
 */
export function resolveDeepResearchAgents(depth: DeepResearchDepth = "standard"): string[] {
    const standardAgent =
        process.env.GEMINI_DEEP_RESEARCH_AGENT?.trim() || STANDARD_DEEP_RESEARCH_AGENT;
    const maxAgent =
        process.env.GEMINI_DEEP_RESEARCH_MAX_AGENT?.trim() || MAX_DEEP_RESEARCH_AGENT;

    if (depth === "max" && maxAgent !== standardAgent) {
        return [maxAgent, standardAgent];
    }
    return [standardAgent];
}

/**
 * Builds the official Deep Research `agent_config` with live thinking summaries
 * and native visualization enabled.
 */
export function buildDeepResearchAgentConfig(options?: {
    collaborativePlanning?: boolean;
}): Interactions.DeepResearchAgentConfig {
    return {
        type: "deep-research",
        thinking_summaries: "auto",
        visualization: "auto",
        ...(options?.collaborativePlanning ? { collaborative_planning: true } : {}),
    };
}

/**
 * Constructs an engineering-focused Deep Research prompt incorporating official
 * anti-hallucination instructions, safe referenced URLs, optional workspace context,
 * and collaborative planning or follow-up steering.
 */
export function buildDeepResearchPrompt(options: {
    topic: string;
    safeUrls?: string[];
    previousInteractionId?: string;
    collaborativePlanning?: boolean;
    workspaceContext?: DeepResearchWorkspaceContext;
}): string {
    const {
        topic,
        safeUrls = [],
        previousInteractionId,
        collaborativePlanning = false,
        workspaceContext,
    } = options;

    const groundingGuard =
        "Ground every factual claim in verified sources. If a specific competitor metric, pricing tier, SLA, or release detail is unavailable or unverified, explicitly state that it is unavailable rather than estimating or extrapolating it.";

    const urlSection =
        safeUrls.length > 0
            ? `\n\nPrimary reference URLs to inspect directly:\n${safeUrls.map((u) => `- ${u}`).join("\n")}`
            : "";

    const workspaceSection =
        workspaceContext &&
            (workspaceContext.title ||
                workspaceContext.stack ||
                (workspaceContext.filePaths && workspaceContext.filePaths.length > 0))
            ? `\n\nActive Application Context:\n- Project: ${workspaceContext.title || "Zephyre App"}${workspaceContext.stack ? `\n- Stack: ${workspaceContext.stack}` : ""
            }${workspaceContext.filePaths?.length
                ? `\n- Existing Files: ${workspaceContext.filePaths.slice(0, 25).join(", ")}`
                : ""
            }`
            : "";

    if (previousInteractionId) {
        return `Continue and refine the prior research session based on this follow-up instruction:\n${topic}${urlSection}${workspaceSection}\n\n${groundingGuard}\nKeep the output crisp, structured with clear Markdown headings, and directly actionable for building production web UI & application logic.`;
    }

    if (collaborativePlanning) {
        return `Prepare a concise, structured Research Plan before running full investigation for building this web application:\n${topic}${urlSection}${workspaceSection}\n\nPresent crisp bulleted research tracks covering: (1) Target Market & Competitor References, (2) Core Product Workflows & Data Model, (3) Verified Benchmarks/Pricing to Verify, and (4) Visual & UX Direction so the user can approve or adjust the plan.`;
    }

    return `Research current real-world products, UI conventions, competitor workflows, pricing/feature benchmarks, and factual data needed to build a standout web application for:\n${topic}${urlSection}${workspaceSection}\n\n${groundingGuard}\n\nProduce a concise, structured product & UX specification brief (under 650 words) formatted with clear sections:\n1. **Brand Angle & Audience Positioning**\n2. **Core Workflows, Interactive Features & Data Model**\n3. **Verified Real-World Benchmarks, Tiers & Copy Details**\n4. **Visual Direction, Palette & Key UI Components**`;
}

/**
 * Formats multimodal Interactions API input cleanly, keeping Render Free memory bounded
 * (`12 MB` total binary cap across active images/PDFs) with zero unguarded external fetches.
 */
export async function buildDeepResearchInput(
    promptText: string,
    attachedFiles?: DeepResearchAttachmentInput[]
): Promise<string | Interactions.Content[]> {
    if (!attachedFiles || attachedFiles.length === 0) {
        return promptText;
    }

    const contentBlocks: Interactions.Content[] = [];
    const contextSnippets: string[] = [];
    let binaryBytesUsed = 0;

    for (const file of attachedFiles.slice(0, 5)) {
        const mime = (file.type || "").toLowerCase();
        const isImage =
            mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(file.name);
        const isPdf = mime === "application/pdf" || /\.pdf$/i.test(file.name);

        if (isImage || isPdf) {
            let base64Data = file.base64;
            let resolvedMime = mime || (isPdf ? "application/pdf" : "image/png");
            let approxBytes = base64Data ? Math.ceil((base64Data.length * 3) / 4) : 0;

            if (!base64Data && file.url && binaryBytesUsed < MAX_ACTIVE_TURN_BINARY_BYTES) {
                try {
                    const fetched = await fetchSafeExternalBinary(file.url, resolvedMime);
                    if (fetched) {
                        base64Data = fetched.base64;
                        resolvedMime = fetched.mimeType.split(";")[0]?.trim() || resolvedMime;
                        approxBytes = fetched.byteLength;
                    }
                } catch {
                    // Best-effort multimodal attachment hydration
                }
            }

            if (base64Data && binaryBytesUsed + approxBytes <= MAX_ACTIVE_TURN_BINARY_BYTES) {
                binaryBytesUsed += approxBytes;
                if (isImage) {
                    contentBlocks.push({
                        type: "image",
                        data: base64Data,
                        mime_type: resolvedMime,
                    });
                } else {
                    contentBlocks.push({
                        type: "document",
                        data: base64Data,
                        mime_type: "application/pdf",
                    });
                }
            }
            contextSnippets.push(`[Attached ${isImage ? "Image Mockup" : "PDF Specification"}: ${file.name}]`);
        } else if (file.content) {
            contextSnippets.push(
                `[Attached Context File: ${file.name} (${file.type})]\n${file.content.slice(0, 8000)}`
            );
        }
    }

    const combinedText =
        contextSnippets.length > 0
            ? `${contextSnippets.join("\n\n")}\n\n${promptText}`
            : promptText;

    if (contentBlocks.length === 0) {
        return combinedText;
    }

    return [...contentBlocks, { type: "text", text: combinedText }];
}

function appendUniqueLimited(target: string[], candidate: string | undefined, maxItems: number): void {
    const clean = candidate?.trim();
    if (!clean || target.includes(clean)) return;
    target.push(clean);
    if (target.length > maxItems) {
        target.shift();
    }
}

export function appendVerifiedSourcesSection(
    briefText: string,
    sources: DeepResearchSource[],
    maxSources = 8
): string {
    const trimmed = briefText.trim();
    if (!trimmed || sources.length === 0 || trimmed.includes("### Verified Sources")) {
        return trimmed;
    }

    const topSources = sources.slice(0, maxSources);
    const lines = topSources.map((s) => `- [${s.title}](${s.url})`).join("\n");
    return `${trimmed}\n\n### Verified Sources\n${lines}`;
}

export interface InteractionLike {
    id?: string;
    status?: string;
    output_text?: string | null;
    steps?: Array<Record<string, unknown>> | null;
    usage?: {
        total_tokens?: number;
        total_input_tokens?: number;
        total_output_tokens?: number;
        total_thought_tokens?: number;
    } | null;
    error?: { message?: string } | null;
}

/**
 * Extracts live thoughts, executed search queries, inspected URLs, URL citations,
 * token usage, and final report text cleanly from a Gemini Interactions resource.
 */
export function extractDeepResearchState(
    interaction: InteractionLike
): ExtractedDeepResearchState {
    const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
    const searchQueries: string[] = [];
    const fetchedUrls: string[] = [];
    const sourcesMap = new Map<string, DeepResearchSource>();
    let latestThought: string | null = null;
    let visualizationsCount = 0;
    let stepErrorMessage: string | undefined;

    const trailingTextParts: string[] = [];

    for (const rawStep of steps) {
        const stepType = typeof rawStep.type === "string" ? rawStep.type : "";

        if (stepType === "thought") {
            const summaryArr = Array.isArray(rawStep.summary) ? rawStep.summary : [];
            for (const item of summaryArr) {
                if (item && typeof item === "object" && (item as { type?: unknown }).type === "text") {
                    const text = String((item as { text?: unknown }).text ?? "").trim();
                    if (text) latestThought = text.slice(0, 280);
                }
            }
        } else if (stepType === "google_search_call") {
            const args = rawStep.arguments as { queries?: unknown } | undefined;
            if (Array.isArray(args?.queries)) {
                for (const q of args.queries) {
                    appendUniqueLimited(searchQueries, typeof q === "string" ? q : undefined, 8);
                }
            }
        } else if (stepType === "url_context_call") {
            const args = rawStep.arguments as { urls?: unknown } | undefined;
            if (Array.isArray(args?.urls)) {
                for (const u of args.urls) {
                    if (typeof u === "string" && isSafeExternalUrl(u, false)) {
                        appendUniqueLimited(fetchedUrls, u, 8);
                    }
                }
            }
        } else if (stepType === "model_output") {
            const errObj = rawStep.error as { message?: unknown } | undefined;
            if (errObj?.message && typeof errObj.message === "string") {
                stepErrorMessage = errObj.message;
            }
            const contents = Array.isArray(rawStep.content) ? rawStep.content : [];
            // Mirror `output_text` contract: accumulate trailing consecutive model_output text
            trailingTextParts.length = 0;
            for (const block of contents) {
                if (!block || typeof block !== "object") continue;
                const typed = block as {
                    type?: unknown;
                    text?: unknown;
                    annotations?: Array<{ type?: unknown; title?: unknown; url?: unknown }>;
                };
                if (typed.type === "image") {
                    visualizationsCount++;
                } else if (typed.type === "text" && typeof typed.text === "string") {
                    if (typed.text.trim()) {
                        trailingTextParts.push(typed.text);
                    }
                    if (Array.isArray(typed.annotations)) {
                        for (const ann of typed.annotations) {
                            if (
                                ann?.type === "url_citation" &&
                                typeof ann.url === "string" &&
                                isSafeExternalUrl(ann.url, false)
                            ) {
                                let fallbackTitle = ann.url;
                                try {
                                    fallbackTitle = new URL(ann.url).hostname;
                                } catch { }
                                sourcesMap.set(ann.url, {
                                    title:
                                        typeof ann.title === "string" && ann.title.trim()
                                            ? ann.title.trim()
                                            : fallbackTitle,
                                    url: ann.url,
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    const sources = Array.from(sourcesMap.values());
    const rawText =
        (typeof interaction.output_text === "string" ? interaction.output_text.trim() : "") ||
        trailingTextParts.join("\n").trim();

    const status = String(interaction.status || "in_progress");
    const brief =
        rawText.length > 0
            ? status === "completed"
                ? appendVerifiedSourcesSection(rawText, sources)
                : rawText
            : null;

    const usageRaw = interaction.usage;
    const usage: DeepResearchUsage | undefined =
        usageRaw &&
            (typeof usageRaw.total_tokens === "number" ||
                typeof usageRaw.total_input_tokens === "number" ||
                typeof usageRaw.total_output_tokens === "number")
            ? {
                ...(typeof usageRaw.total_tokens === "number"
                    ? { totalTokens: usageRaw.total_tokens }
                    : {}),
                ...(typeof usageRaw.total_input_tokens === "number"
                    ? { inputTokens: usageRaw.total_input_tokens }
                    : {}),
                ...(typeof usageRaw.total_output_tokens === "number"
                    ? { outputTokens: usageRaw.total_output_tokens }
                    : {}),
                ...(typeof usageRaw.total_thought_tokens === "number"
                    ? { thoughtTokens: usageRaw.total_thought_tokens }
                    : {}),
            }
            : undefined;

    const interactionErr =
        (typeof interaction.error?.message === "string" && interaction.error.message) ||
        stepErrorMessage;

    return {
        interactionId: String(interaction.id || ""),
        status,
        brief,
        progress: {
            latestThought,
            searchQueries,
            fetchedUrls,
            stepCount: steps.length,
        },
        sources,
        visualizationsCount,
        ...(usage ? { usage } : {}),
        ...(interactionErr ? { errorMessage: interactionErr } : {}),
    };
}

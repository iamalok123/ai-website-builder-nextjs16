import { auth } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
    ResearchRequestSchema,
    extractSafePromptUrls,
    parseJsonBodyWithSchema,
} from "@/lib/ai-request-schema";
import {
    checkArcjetProtection,
    reserveUserCredit,
} from "@/lib/ai-route-guard";
import {
    DEFAULT_GEMINI_MODEL,
    generateGeminiContentWithFallback,
} from "@/lib/gemini-client";
import {
    appendVerifiedSourcesSection,
    buildResearchSynthesisPrompt,
    type DeepResearchSource,
} from "@/lib/deep-research";
import { isTavilyConfigured, runTavilyResearchBundle } from "@/lib/tavily";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

/**
 * Runs Tavily-powered web search + URL extraction (no Gemini Deep Research agent or fallback)
 * and synthesizes a grounded, cited engineering brief via Gemini Flash.
 */
export async function POST(req: NextRequest) {
    const { userId: clerkId, has } = await auth();
    if (!clerkId) {
        return Response.json({ message: "Unauthorized" }, { status: 401 });
    }

    const parsedBody = await parseJsonBodyWithSchema(req, ResearchRequestSchema);
    if (!parsedBody.ok) {
        return parsedBody.response;
    }

    const {
        userId,
        topic,
        workspaceId,
        depth = "standard",
        attachedFiles,
        workspaceContext,
    } = parsedBody.data;

    const arcjetDenial = await checkArcjetProtection({
        req,
        clerkId,
        userId,
        workspaceId,
        promptText: topic,
        contextLabel: "api/research",
        extraPayload: { topic },
    });
    if (arcjetDenial) {
        return arcjetDenial;
    }

    const authRes = await reserveUserCredit({
        clerkId,
        userId,
        has,
        requirePro: true,
        cost: 0,
    });
    if (!authRes.ok) {
        return authRes.response;
    }

    if (!isTavilyConfigured()) {
        return Response.json(
            {
                message:
                    "TAVILY_API_KEY is not configured. Add TAVILY_API_KEY to your environment to use Deep Research.",
            },
            { status: 503 }
        );
    }

    try {
        const safeUrls = extractSafePromptUrls(topic);
        const cleanTopic = topic.replace(/https?:\/\/\S+/g, "").trim() || topic.trim();
        const queries =
            depth === "max"
                ? [cleanTopic.slice(0, 400), `${cleanTopic.slice(0, 300)} UI UX architecture best practices`]
                : [cleanTopic.slice(0, 400)];

        const tavilyResult = await runTavilyResearchBundle({
            queries,
            urls: safeUrls,
            depth,
            intentQuery: cleanTopic,
            signal: req.signal,
        });

        const synthesisPrompt = buildResearchSynthesisPrompt({
            topic,
            workspaceContext,
            attachedFiles,
            searchResponses: tavilyResult.executedQueries.map((q, idx) => ({
                query: q,
                answer: tavilyResult.answers[idx] ?? null,
                results: tavilyResult.sources.map((s) => ({
                    title: s.title,
                    url: s.url,
                    content: s.snippet || "",
                })),
            })),
            extractedPages: tavilyResult.extractedUrls.map((url) => ({
                url,
                rawContent: tavilyResult.evidenceContext,
            })),
        });

        const synthesized = await generateGeminiContentWithFallback({
            client: ai.models,
            preferredModel: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
            contents: [{ role: "user", parts: [{ text: synthesisPrompt }] }],
            config: {
                temperature: 0.3,
                maxOutputTokens: depth === "max" ? 4096 : 2048,
            },
            externalSignal: req.signal,
            timeoutMs: 30_000,
        });

        const sources: DeepResearchSource[] = tavilyResult.sources.map((s) => ({
            title: s.title,
            url: s.url,
        }));

        const brief = appendVerifiedSourcesSection(synthesized.text, sources);

        return Response.json({
            interactionId: null,
            status: "completed",
            brief,
            sources,
            progress: {
                latestThought: `Synthesized ${sources.length} verified sources via Tavily`,
                searchQueries: tavilyResult.executedQueries,
                fetchedUrls: tavilyResult.extractedUrls,
                stepCount: 3,
            },
            mode: "tavily-research",
        });
    } catch (err) {
        if (req.signal.aborted) {
            return Response.json({ message: "Research cancelled" }, { status: 499 });
        }
        console.error("[api/research] Tavily research failed:", err);
        return Response.json(
            {
                message:
                    err instanceof Error
                        ? err.message
                        : "Unable to complete Tavily research right now. Please try again.",
            },
            { status: 502 }
        );
    }
}

export const runtime = "nodejs";
export const maxDuration = 60;

import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
    ResearchRequestSchema,
    extractSafePromptUrls,
    parseJsonBodyWithSchema,
} from "@/lib/ai-request-schema";
import { checkArcjetProtection } from "@/lib/ai-route-guard";
import { getViewer, unauthorized } from "@/lib/auth/viewer";
import { claimDailyRun, withUsageTracking } from "@/lib/credits/usage";
import { denyWithoutFeature } from "@/lib/plans/guard";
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
    const viewer = await getViewer();
    if (!viewer) return unauthorized();
    const { userId } = viewer;
    const denied = denyWithoutFeature(viewer.plan, "deep_research");
    if (denied) return denied;

    const parsedBody = await parseJsonBodyWithSchema(req, ResearchRequestSchema);
    if (!parsedBody.ok) {
        return parsedBody.response;
    }

    const {
        topic,
        workspaceId,
        depth = "standard",
        attachedFiles,
        workspaceContext,
    } = parsedBody.data;

    const arcjetDenial = await checkArcjetProtection({
        req,
        userId,
        workspaceId,
        promptText: topic,
        contextLabel: "api/research",
        extraPayload: { topic },
    });
    if (arcjetDenial) {
        return arcjetDenial;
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

    const claim = await claimDailyRun(userId, "research");
    if (!claim.ok) return claim.response;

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

        const synthesized = await withUsageTracking({ userId, workspaceId }, () => generateGeminiContentWithFallback({
            usageStage: "research",
            client: ai.models,
            preferredModel: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
            contents: [{ role: "user", parts: [{ text: synthesisPrompt }] }],
            config: {
                temperature: 0.3,
                maxOutputTokens: depth === "max" ? 4096 : 2048,
            },
            externalSignal: req.signal,
            timeoutMs: 30_000,
        }));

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
                latestThought: `Read ${sources.length} sources`,
                searchQueries: tavilyResult.executedQueries,
                fetchedUrls: tavilyResult.extractedUrls,
                stepCount: 3,
            },
            mode: "tavily-research",
        });
    } catch (err) {
        await claim.giveBack();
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

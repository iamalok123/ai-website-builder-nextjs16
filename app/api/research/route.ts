import { auth } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
    ResearchRequestSchema,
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
import { resolveAuthorizedUser } from "@/lib/user-sync";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

const DEFAULT_DEEP_RESEARCH_AGENT =
    process.env.GEMINI_DEEP_RESEARCH_AGENT || "deep-research-preview-04-2026";

/**
 * Starts an asynchronous Gemini Deep Research Interaction (`background: true`) for Pro users,
 * gracefully falling back to a single-call Google Search grounded synthesis if the preview
 * agent endpoint is unavailable for the configured API key.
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

    const { userId, topic, workspaceId } = parsedBody.data;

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

    const researchPrompt = `Research current real-world products, UI conventions, pricing/feature benchmarks, and factual data needed to build a compelling web application for:\n${topic}\n\nProduce a structured product specification brief (brand angle, core sections/features, real metrics/copy notes, and visual direction) under 500 words.`;

    try {
        const interaction = await ai.interactions.create(
            {
                agent: DEFAULT_DEEP_RESEARCH_AGENT,
                input: researchPrompt,
                background: true,
                store: true,
            },
            { timeout: 15_000, signal: req.signal }
        );

        return Response.json({
            interactionId: interaction.id,
            status: interaction.status,
            brief: interaction.output_text ?? null,
            mode: "deep-research",
        });
    } catch (agentErr) {
        console.warn(
            "[api/research] Deep Research agent unavailable, using grounded Google Search brief fallback:",
            agentErr instanceof Error ? agentErr.message : agentErr
        );

        try {
            const grounded = await generateGeminiContentWithFallback({
                client: ai.models,
                preferredModel: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
                contents: [{ role: "user", parts: [{ text: researchPrompt }] }],
                config: {
                    tools: [{ googleSearch: {} }],
                    temperature: 0.3,
                    maxOutputTokens: 2048,
                },
                externalSignal: req.signal,
                timeoutMs: 25_000,
            });

            return Response.json({
                interactionId: null,
                status: "completed",
                brief: grounded.text.trim(),
                mode: "grounded-search",
            });
        } catch (fallbackErr) {
            console.error("[api/research] Research synthesis failed:", fallbackErr);
            return Response.json(
                { message: "Unable to complete research brief right now. Please try again." },
                { status: 502 }
            );
        }
    }
}

/**
 * Polls an active background Deep Research interaction status cleanly without keeping connections open.
 */
export async function GET(req: NextRequest) {
    const { userId: clerkId, has } = await auth();
    if (!clerkId) {
        return Response.json({ message: "Unauthorized" }, { status: 401 });
    }

    const userId = req.nextUrl.searchParams.get("userId")?.trim() || "";
    const interactionId = req.nextUrl.searchParams.get("id")?.trim() || "";
    if (!interactionId || !userId) {
        return Response.json({ message: "Missing research parameters" }, { status: 400 });
    }

    const user = await resolveAuthorizedUser(clerkId, userId, has);
    if (!user) {
        return Response.json({ message: "User not found" }, { status: 404 });
    }
    if (user.plan !== "pro") {
        return Response.json({ message: "Upgrade required" }, { status: 403 });
    }

    try {
        const interaction = await ai.interactions.get(interactionId);
        return Response.json({
            interactionId: interaction.id,
            status: interaction.status,
            brief: interaction.output_text ?? null,
        });
    } catch (err) {
        console.error("[api/research] Failed to poll interaction:", err);
        return Response.json(
            { message: "Failed to check research status" },
            { status: 502 }
        );
    }
}

/**
 * Cancels an in-flight background Deep Research interaction cleanly.
 */
export async function DELETE(req: NextRequest) {
    const { userId: clerkId, has } = await auth();
    if (!clerkId) {
        return Response.json({ message: "Unauthorized" }, { status: 401 });
    }

    const userId = req.nextUrl.searchParams.get("userId")?.trim() || "";
    const interactionId = req.nextUrl.searchParams.get("id")?.trim() || "";
    if (!interactionId || !userId) {
        return Response.json({ message: "Missing research parameters" }, { status: 400 });
    }

    const user = await resolveAuthorizedUser(clerkId, userId, has);
    if (!user || user.plan !== "pro") {
        return Response.json({ message: "Forbidden" }, { status: 403 });
    }

    await ai.interactions.cancel(interactionId).catch(() => {});
    return Response.json({ cancelled: true });
}

export const runtime = "nodejs";
export const maxDuration = 60;

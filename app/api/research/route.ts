import { auth } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { GoogleGenAI, type Tool } from "@google/genai";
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
    classifyGeminiError,
    generateGeminiContentWithFallback,
} from "@/lib/gemini-client";
import { resolveAuthorizedUser } from "@/lib/user-sync";
import {
    appendVerifiedSourcesSection,
    buildDeepResearchAgentConfig,
    buildDeepResearchInput,
    buildDeepResearchPrompt,
    extractDeepResearchState,
    resolveDeepResearchAgents,
    type DeepResearchSource,
    type InteractionLike,
} from "@/lib/deep-research";

// Standard client for grounded search fallback + explicit v1beta client for Managed Agents
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const researchAi = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!,
    apiVersion: "v1beta",
});

function sseFrame(type: string, payload: unknown): string {
    return `data: ${JSON.stringify({ type, ...(payload as object) })}\n\n`;
}

/**
 * Starts an asynchronous Gemini Deep Research Interaction (`v1beta`, `background: true`,
 * `thinking_summaries: "auto"`, `visualization: "auto"`, optional `collaborative_planning`,
 * `previous_interaction_id`, and multimodal attachments) for Pro users, gracefully falling
 * back across Deep Research tiers and then to grounded Google Search + URL Context synthesis.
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
        collaborativePlanning = false,
        previousInteractionId,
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

    const safeUrls = extractSafePromptUrls(topic);
    const researchPrompt = buildDeepResearchPrompt({
        topic,
        safeUrls,
        previousInteractionId,
        collaborativePlanning,
        workspaceContext,
    });
    const interactionInput = await buildDeepResearchInput(
        researchPrompt,
        previousInteractionId ? undefined : attachedFiles
    );

    const agentCandidates = resolveDeepResearchAgents(depth);
    const agentConfig = buildDeepResearchAgentConfig({
        collaborativePlanning: Boolean(collaborativePlanning && !previousInteractionId),
    });

    let lastAgentErr: unknown = null;

    for (let i = 0; i < agentCandidates.length; i++) {
        const agent = agentCandidates[i];
        try {
            const interaction = await researchAi.interactions.create(
                {
                    agent,
                    input: interactionInput,
                    background: true,
                    store: true,
                    agent_config: agentConfig,
                    ...(previousInteractionId
                        ? { previous_interaction_id: previousInteractionId }
                        : {}),
                },
                { timeout: 20_000, signal: req.signal }
            );

            const extracted = extractDeepResearchState(
                interaction as unknown as InteractionLike
            );

            return Response.json({
                interactionId: extracted.interactionId || interaction.id,
                status: extracted.status,
                brief: extracted.brief,
                progress: extracted.progress,
                sources: extracted.sources,
                visualizationsCount: extracted.visualizationsCount,
                usage: extracted.usage,
                agent,
                depth,
                collaborativePlanning: Boolean(
                    collaborativePlanning && !previousInteractionId
                ),
                mode: "deep-research",
            });
        } catch (err) {
            lastAgentErr = err;
            if (req.signal.aborted) {
                return Response.json({ message: "Research cancelled" }, { status: 499 });
            }
            const classified = classifyGeminiError(err);
            const rawStatus =
                typeof err === "object" && err !== null && "status" in err
                    ? Number((err as { status?: unknown }).status)
                    : undefined;
            // Retry with standard Deep Research agent when Max preview tier is unavailable
            if (
                i < agentCandidates.length - 1 &&
                (classified.kind === "model_unavailable" ||
                    classified.status === 404 ||
                    rawStatus === 404)
            ) {
                console.warn(
                    `[api/research] Agent ${agent} unavailable, falling back to ${agentCandidates[i + 1]}...`
                );
                continue;
            }
            break;
        }
    }

    console.warn(
        "[api/research] Deep Research agent unavailable, using grounded Google Search brief fallback:",
        lastAgentErr instanceof Error ? lastAgentErr.message : lastAgentErr
    );

    try {
        const tools: Tool[] = [
            { googleSearch: {} },
            ...(safeUrls.length > 0 ? [{ urlContext: {} }] : []),
        ];

        const grounded = await generateGeminiContentWithFallback({
            client: ai.models,
            preferredModel: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
            contents: [{ role: "user", parts: [{ text: researchPrompt }] }],
            config: {
                tools,
                temperature: 0.3,
                maxOutputTokens: depth === "max" ? 4096 : 2048,
            },
            externalSignal: req.signal,
            timeoutMs: 25_000,
        });

        const fallbackSources: DeepResearchSource[] = (grounded.groundingSources ?? []).map(
            (s) => ({ title: s.title?.trim() || s.uri, url: s.uri })
        );

        return Response.json({
            interactionId: null,
            status: "completed",
            brief: appendVerifiedSourcesSection(grounded.text, fallbackSources),
            sources: fallbackSources,
            progress: {
                latestThought: null,
                searchQueries: [],
                fetchedUrls: safeUrls,
                stepCount: 0,
            },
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

/**
 * Retrieves status, live thinking summaries, search queries, citations, and final output
 * for an active Deep Research interaction — either via lightweight JSON polling (default)
 * or live resumable SSE (`?stream=1&lastEventId=...`).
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

    const wantsStream =
        req.nextUrl.searchParams.get("stream") === "1" ||
        (req.headers.get("accept") || "").includes("text/event-stream");
    const lastEventId = req.nextUrl.searchParams.get("lastEventId")?.trim() || undefined;

    if (wantsStream) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
            async start(controller) {
                let closed = false;
                const enqueue = (chunk: string) => {
                    if (closed) return;
                    try {
                        controller.enqueue(encoder.encode(chunk));
                    } catch {
                        closed = true;
                    }
                };
                const pingInterval = setInterval(() => {
                    if (!closed) enqueue(": keepalive\n\n");
                }, 2500);

                try {
                    const sdkStream = await researchAi.interactions.get(
                        interactionId,
                        {
                            stream: true,
                            ...(lastEventId ? { last_event_id: lastEventId } : {}),
                        },
                        { signal: req.signal }
                    );

                    for await (const event of sdkStream) {
                        if (closed || req.signal.aborted) break;
                        const eventId = "event_id" in event ? event.event_id : undefined;

                        if (event.event_type === "step.delta") {
                            const delta = event.delta as {
                                type?: string;
                                text?: string;
                                content?: { type?: string; text?: string };
                                arguments?: { queries?: string[]; urls?: string[] };
                            };
                            if (delta?.type === "thought_summary" && delta.content?.text) {
                                enqueue(
                                    sseFrame("thought", {
                                        eventId,
                                        text: delta.content.text,
                                    })
                                );
                            } else if (delta?.type === "google_search_call" && delta.arguments?.queries) {
                                enqueue(
                                    sseFrame("search", {
                                        eventId,
                                        queries: delta.arguments.queries,
                                    })
                                );
                            } else if (delta?.type === "url_context_call" && delta.arguments?.urls) {
                                enqueue(
                                    sseFrame("url", {
                                        eventId,
                                        urls: delta.arguments.urls,
                                    })
                                );
                            } else if (delta?.type === "text" && delta.text) {
                                enqueue(
                                    sseFrame("delta", {
                                        eventId,
                                        text: delta.text,
                                    })
                                );
                            }
                        } else if (event.event_type === "interaction.status_update") {
                            enqueue(
                                sseFrame("status", {
                                    eventId,
                                    status: event.status,
                                })
                            );
                        } else if (event.event_type === "interaction.completed") {
                            const extracted = extractDeepResearchState(
                                event.interaction as unknown as InteractionLike
                            );
                            enqueue(
                                sseFrame("done", {
                                    eventId,
                                    ...extracted,
                                })
                            );
                        } else if (event.event_type === "error") {
                            enqueue(
                                sseFrame("error", {
                                    eventId,
                                    message: event.error?.message || "Deep Research stream error",
                                })
                            );
                        }
                    }
                } catch (streamErr) {
                    if (!req.signal.aborted) {
                        enqueue(
                            sseFrame("error", {
                                message:
                                    streamErr instanceof Error
                                        ? streamErr.message
                                        : "Failed to stream Deep Research interaction",
                            })
                        );
                    }
                } finally {
                    clearInterval(pingInterval);
                    if (!closed) {
                        closed = true;
                        try {
                            controller.close();
                        } catch {}
                    }
                }
            },
        });

        return new Response(stream, {
            headers: {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
                "X-Accel-Buffering": "no",
            },
        });
    }

    try {
        const interaction = await researchAi.interactions.get(
            interactionId,
            undefined,
            { timeout: 15_000, signal: req.signal }
        );
        const extracted = extractDeepResearchState(
            interaction as unknown as InteractionLike
        );
        return Response.json(extracted);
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

    await researchAi.interactions.cancel(interactionId).catch(() => {});
    return Response.json({ cancelled: true });
}

export const runtime = "nodejs";
export const maxDuration = 60;

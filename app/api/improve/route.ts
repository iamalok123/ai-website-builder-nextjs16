import { auth } from "@clerk/nextjs/server";
import { pendingRunMarker } from "@/lib/run-state";
import { settleUnsavedRun } from "@/lib/run-reconcile";
import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { db } from "@/lib/prisma";
import type { FileData } from "@/types/workspace";
import { CREDIT_COST_PER_GENERATION } from "@/lib/constants";
import { detectWorkspaceStack } from "@/lib/workspace-paths";
import { applyFileChanges } from "@/lib/ai-json-parser";
import { getImproveSystemPrompt } from "@/lib/ai-prompts";
import {
    classifyGeminiError,
    DEFAULT_GEMINI_MODEL,
    formatUserFacingGeminiError,
    runGeminiImproveAgent,
} from "@/lib/gemini-client";
import { hydrateWorkspaceMessages } from "@/lib/workspace-persistence";
import {
    ImproveRequestSchema,
    extractSafePromptUrls,
    parseJsonBodyWithSchema,
} from "@/lib/ai-request-schema";
import {
    checkArcjetProtection,
    lockAtomicCredit,
    reserveUserCredit,
} from "@/lib/ai-route-guard";
import {
    commitWorkspaceTurn,
    validateAndSyncPackageJsonDeps,
    verifyAndSelfHealWorkspaceFiles,
} from "@/lib/generation-pipeline";
import { AgentTraceCollector, createInitialAgentPlan } from "@/lib/agent-trace";
import { healBrokenUnsplashUrls } from "@/lib/media-resolver";
import { isTavilyConfigured, runTavilyResearchBundle } from "@/lib/tavily";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

function sseEvent(type: string, payload: object): string {
    return `data: ${JSON.stringify({ type, ...payload })}\n\n`;
}

/**
 * Selects compact full context for typical 7-10 file apps (single-turn speed) or
 * selective directory + entry-file overview for large 13+ file workspaces so tool
 * calls (`read_file` / `search_files`) inspect remaining files without token bloat.
 */
function buildImproveInitialPrompt(
    userRequest: string,
    files: Record<string, { code: string }>,
    groundingNotes?: string
): { prompt: string; selectiveContextMode: boolean } {
    const entries = Object.entries(files);
    const totalChars = entries.reduce((sum, [, obj]) => sum + (obj?.code?.length || 0), 0);
    const selectiveContextMode = entries.length > 12 || totalChars > 35_000;

    let contextSection = "";
    if (!selectiveContextMode) {
        contextSection = entries
            .map(([path, obj]) => `// ${path}\n${obj?.code ?? ""}`)
            .join("\n\n---\n\n");
    } else {
        const outline = entries
            .map(([p, o]) => `- ${p} (${(o?.code ?? "").split("\n").length} lines)`)
            .join("\n");
        const priorityPaths = ["/package.json", "/src/App.jsx", "/src/index.css", "/main.py"];
        const priorityBlocks = priorityPaths
            .filter((p) => Boolean(files[p]?.code))
            .map((p) => `// ${p}\n${files[p].code}`)
            .join("\n\n---\n\n");

        contextSection = `Project File Directory (${entries.length} files):\n${outline}\n\nKey Entry Files:\n${priorityBlocks}`;
    }

    const groundingSection = groundingNotes
        ? `\n\nLive Web / URL Grounding Notes:\n${groundingNotes}`
        : "";

    return {
        selectiveContextMode,
        prompt: `Current Workspace Codebase:\n${contextSection}${groundingSection}\n\nUser Improvement Request:\n${userRequest}`,
    };
}

export async function POST(request: NextRequest) {
    const { userId: clerkId, has } = await auth();
    if (!clerkId) {
        return Response.json({ message: "Unauthorized" }, { status: 401 });
    }

    const parsedBody = await parseJsonBodyWithSchema(request, ImproveRequestSchema);
    if (!parsedBody.ok) {
        return parsedBody.response;
    }

    const {
        userId,
        workspaceId,
        userRequest,
        displayContent,
        requestId,
        fileData: bodyFileData,
        useWebSearch = false,
    } = parsedBody.data;

    const arcjetDenial = await checkArcjetProtection({
        req: request,
        clerkId,
        userId,
        workspaceId,
        promptText: userRequest,
        contextLabel: "api/improve",
        extraPayload: { userRequest },
    });
    if (arcjetDenial) {
        return arcjetDenial;
    }

    // Enforce Pro gate & authorization cleanly before checking workspace ownership
    const preAuth = await reserveUserCredit({
        clerkId,
        userId,
        has,
        requirePro: true,
        cost: 0,
    });
    if (!preAuth.ok) {
        return preAuth.response;
    }
    const user = preAuth.user;

    const existingWorkspace = await db.workspace.findUnique({
        where: { id_userId: { id: workspaceId, userId } },
        select: {
            id: true,
            title: true,
            version: true,
            messages: true,
            fileData: true,
            messageRecords: {
                orderBy: { seq: "asc" },
                select: {
                    role: true,
                    content: true,
                    displayContent: true,
                    imageUrl: true,
                    attachedFiles: true,
                },
            },
        },
    });
    if (!existingWorkspace) {
        return Response.json({ message: "Workspace not found" }, { status: 404 });
    }

    const fileData =
        ((existingWorkspace.fileData ?? null) as FileData | null) ??
        (bodyFileData as FileData | undefined) ??
        null;
    if (!fileData?.files) {
        return Response.json({ message: "Missing workspace files" }, { status: 400 });
    }

    // Atomically lock credit without re-querying user record
    const creditErr = await lockAtomicCredit(
        userId,
        clerkId,
        user.credits,
        CREDIT_COST_PER_GENERATION
    );
    if (creditErr) {
        return creditErr;
    }

    const encoder = new TextEncoder();
    const streamAbortController = new AbortController();
    const onRequestAbort = () => streamAbortController.abort();
    if (request.signal.aborted) {
        streamAbortController.abort();
    } else {
        request.signal.addEventListener("abort", onRequestAbort, { once: true });
    }

    const stream = new ReadableStream({
        async start(controller) {
            let isClosed = false;
            const enqueue = (chunk: string) => {
                if (isClosed) return;
                try {
                    controller.enqueue(encoder.encode(chunk));
                } catch {
                    isClosed = true;
                    streamAbortController.abort();
                }
            };
            const closeStream = () => {
                if (isClosed) return;
                isClosed = true;
                try {
                    controller.close();
                } catch {}
            };

            const pingInterval = setInterval(() => {
                if (isClosed) return;
                enqueue(": keepalive\n\n");
            }, 2500);

            let creditCommitted = false;
            let runMarkerWritten = false;
            const improveStartedAt = Date.now();

            try {
                try {
                    await db.workspace.update({
                        where: { id_userId: { id: workspaceId, userId } },
                        data: { activeRequestId: pendingRunMarker(requestId) },
                    });
                    runMarkerWritten = true;
                } catch {
                    // Best effort: without a marker, cleanup refunds directly.
                }
                const promptUrls = extractSafePromptUrls(userRequest);
                const hasWebResearch = Boolean((useWebSearch || promptUrls.length > 0) && isTavilyConfigured());
                const traceCollector = new AgentTraceCollector(
                    "improve",
                    createInitialAgentPlan({ mode: "improve", hasWebResearch }),
                    improveStartedAt
                );
                enqueue(sseEvent("plan", { plan: traceCollector.getPlan() }));

                const emitStep = (
                    message: string,
                    kind?: "thought" | "search" | "read_url" | "file" | "verify" | "repair" | "status",
                    meta?: Record<string, unknown>
                ) => {
                    traceCollector.pushStep(message, kind, meta as never);
                    enqueue(sseEvent("status", { message, kind, ...(meta ? { meta } : {}) }));
                };
                const emitPlanUpdate = (
                    stepId: string,
                    status: "pending" | "running" | "done" | "error",
                    description?: string
                ) => {
                    const updatedPlan = traceCollector.advancePlan(stepId, status, description);
                    enqueue(sseEvent("plan", { plan: updatedPlan }));
                };

                let groundingNotes: string | undefined;

                // Optional fast grounding step via Tavily when user enables Web Search or pastes URLs
                if ((useWebSearch || promptUrls.length > 0) && isTavilyConfigured()) {
                    const cleanQuery = userRequest
                        .replace(/https?:\/\/\S+/g, "")
                        .trim()
                        .slice(0, 400);
                    const searchQueries = useWebSearch && cleanQuery ? [cleanQuery] : [];
                    emitStep(
                        promptUrls.length > 0 && searchQueries.length > 0
                            ? "Searching web & reading URLs via Tavily…"
                            : promptUrls.length > 0
                            ? "Reading referenced URLs via Tavily…"
                            : "Searching live web context via Tavily…",
                        promptUrls.length > 0 && searchQueries.length === 0 ? "read_url" : "search",
                        {
                            ...(searchQueries.length > 0 ? { queries: searchQueries } : {}),
                            ...(promptUrls.length > 0
                                ? { sources: promptUrls.map((url) => ({ url })) }
                                : {}),
                        }
                    );
                    try {
                        const tavilyRes = await runTavilyResearchBundle({
                            queries: searchQueries,
                            urls: promptUrls,
                            depth: "standard",
                            intentQuery: cleanQuery || userRequest.slice(0, 300),
                            signal: streamAbortController.signal,
                        });
                        if (tavilyRes.sources.length > 0) {
                            emitStep(
                                `Read ${tavilyRes.sources.length} verified source${tavilyRes.sources.length === 1 ? "" : "s"}`,
                                "read_url",
                                {
                                    sources: tavilyRes.sources.slice(0, 6).map((s) => ({
                                        title: s.title,
                                        url: s.url,
                                        favicon: s.favicon,
                                    })),
                                }
                            );
                        }
                        if (tavilyRes.evidenceContext.trim()) {
                            groundingNotes = tavilyRes.evidenceContext.trim().slice(0, 4000);
                        }
                    } catch (groundErr) {
                        console.warn("[improve] Optional Tavily web/URL grounding failed:", groundErr);
                    }
                    emitPlanUpdate("search", "done");
                    emitPlanUpdate("inspect", "running");
                }

                const workspaceStack = detectWorkspaceStack(fileData.files);
                const { prompt: initialPrompt, selectiveContextMode } =
                    buildImproveInitialPrompt(userRequest, fileData.files, groundingNotes);

                const agentResult = await runGeminiImproveAgent({
                    chats: ai.chats,
                    preferredImproveModel: process.env.GEMINI_IMPROVE_MODEL,
                    fallbackPrimaryModel: process.env.GEMINI_MODEL,
                    systemInstruction: getImproveSystemPrompt(
                        workspaceStack,
                        selectiveContextMode
                    ),
                    initialPrompt,
                    files: fileData.files,
                    onThinkingText: (text) => enqueue(sseEvent("thinking", { text })),
                    onThoughtDelta: (heading, text) => {
                        traceCollector.setReasoning(text, heading);
                        enqueue(sseEvent("thought", { heading, text }));
                    },
                    onToolAction: (action) => {
                        if (action.tool === "read_file" && action.target) {
                            emitStep(`Inspecting ${action.target}`, "status");
                        } else if (action.tool === "search_files" && action.target) {
                            emitStep(`Searched code for "${action.target}"`, "status");
                        } else if (action.tool === "patch_file" || action.tool === "update_file") {
                            emitPlanUpdate("inspect", "done");
                            emitPlanUpdate("patch", "running");
                            if (action.target) {
                                emitStep(`Editing ${action.target}`, "file", {
                                    filePath: action.target,
                                    ...(action.reason ? { detail: action.reason } : {}),
                                });
                            }
                        } else if (action.tool === "done_improving") {
                            emitPlanUpdate("patch", "done");
                        }
                    },
                    onStatus: (message) => emitStep(message, "status"),
                    onFilePatch: (path, code, reason) => {
                        traceCollector.recordFile(path, code.split("\n").length, "edited");
                        enqueue(sseEvent("file_patch", { path, code, reason }));
                    },
                    externalSignal: streamAbortController.signal,
                });

                if (streamAbortController.signal.aborted) {
                    return;
                }

                emitPlanUpdate("inspect", "done");
                emitPlanUpdate("patch", "done");
                emitPlanUpdate("verify", "running");

                const mergedFiles = applyFileChanges(
                    fileData.files,
                    agentResult.updatedFiles
                );
                const syncedDeps = await validateAndSyncPackageJsonDeps(
                    mergedFiles,
                    fileData.dependencies || {},
                    (msg) => emitStep(msg, "verify")
                );

                const appTitle = fileData.title || "Zephyre App";
                const healed = await verifyAndSelfHealWorkspaceFiles({
                    aiModels: ai.models,
                    preferredModel: agentResult.modelUsed || DEFAULT_GEMINI_MODEL,
                    files: mergedFiles,
                    dependencies: syncedDeps,
                    title: appTitle,
                    externalSignal: streamAbortController.signal,
                    contextLabel: "improve",
                    onStatus: (msg) =>
                        emitStep(
                            msg,
                            msg.toLowerCase().includes("repair") ? "repair" : "verify"
                        ),
                    onRepairedFile: (path, code) => {
                        traceCollector.recordFile(path, code.split("\n").length, "repaired");
                        enqueue(
                            sseEvent("file_patch", {
                                path,
                                code,
                                reason: "Auto-repaired syntax before saving",
                            })
                        );
                    },
                });

                if (streamAbortController.signal.aborted) {
                    return;
                }

                const fullFiles = await healBrokenUnsplashUrls(
                    healed.files,
                    `${appTitle} ${userRequest}`
                );
                const fullDeps = healed.dependencies;

                if (streamAbortController.signal.aborted) {
                    return;
                }

                emitPlanUpdate("verify", "done");
                emitPlanUpdate("save", "running");
                emitStep("Saving…", "status");

                const summaryText =
                    agentResult.summary || "Updated workspace files.";
                const existingMessages = hydrateWorkspaceMessages(
                    existingWorkspace.messages,
                    existingWorkspace.messageRecords
                );
                const priorMessageCount =
                    existingWorkspace.messageRecords?.length ?? existingMessages.length;

                const newFileData: FileData = {
                    files: fullFiles,
                    dependencies: fullDeps,
                    title: fileData.title,
                };

                const agentProcess = traceCollector.finalize({
                    modelUsed: agentResult.modelUsed,
                    thoughtsTokenCount: agentResult.usage?.thoughtsTokenCount,
                    outputTokenCount: agentResult.usage?.responseTokenCount,
                    reasoningText: agentResult.reasoningText,
                });

                const committed = await commitWorkspaceTurn({
                    workspaceId,
                    userId,
                    existingVersion: existingWorkspace.version,
                    priorMessageCount,
                    authoritativeMessages: [
                        ...existingMessages,
                        { role: "user", content: displayContent?.trim() || userRequest.trim() },
                    ],
                    assistantMessage: summaryText,
                    assistantAgentProcess: agentProcess,
                    newFileData,
                    title: existingWorkspace.title ?? appTitle,
                    source: "improve",
                    requestId,
                    fallbackCredits: user.credits,
                });
                creditCommitted = true;

                enqueue(
                    sseEvent("done", {
                        fileData: newFileData,
                        version: committed.version,
                        snapshots: committed.snapshots,
                        summary: summaryText,
                        agentProcess,
                        creditsRemaining: committed.creditsRemaining,
                    })
                );
            } catch (err: unknown) {
                if (streamAbortController.signal.aborted) {
                    console.info(
                        "[improve] Request aborted by client; skipping save and refunding credit."
                    );
                    return;
                }
                console.error("[improve] error:", err);

                const classified = classifyGeminiError(err);
                const errorMessage =
                    classified.kind !== "fatal"
                        ? formatUserFacingGeminiError(err)
                        : err instanceof Error
                        ? err.message
                        : "Something went wrong. Please try again.";

                enqueue(sseEvent("error", { message: errorMessage }));
            } finally {
                request.signal.removeEventListener("abort", onRequestAbort);
                if (!creditCommitted) {
                    await settleUnsavedRun({
                        workspaceId,
                        userId,
                        clerkId,
                        requestId,
                        markerWritten: runMarkerWritten,
                        contextLabel: "improve",
                    });
                }
                clearInterval(pingInterval);
                closeStream();
            }
        },
        cancel() {
            streamAbortController.abort();
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
            "X-Content-Type-Options": "nosniff",
        },
    });
}

export const runtime = "nodejs";
export const maxDuration = 300;

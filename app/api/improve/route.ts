import { auth } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { GoogleGenAI, type Tool } from "@google/genai";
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
    generateGeminiContentWithFallback,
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
    refundReservedCredit,
    reserveUserCredit,
} from "@/lib/ai-route-guard";
import {
    commitWorkspaceTurn,
    validateAndSyncPackageJsonDeps,
    verifyAndSelfHealWorkspaceFiles,
} from "@/lib/generation-pipeline";
import { healBrokenUnsplashUrls } from "@/lib/media-resolver";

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

    const stream = new ReadableStream({
        async start(controller) {
            let isClosed = false;
            const enqueue = (chunk: string) => {
                if (isClosed) return;
                try {
                    controller.enqueue(encoder.encode(chunk));
                } catch {
                    isClosed = true;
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

            try {
                const promptUrls = extractSafePromptUrls(userRequest);
                let groundingNotes: string | undefined;

                // Optional fast grounding step when user enables Web Search or pastes URLs
                if (useWebSearch || promptUrls.length > 0) {
                    enqueue(
                        sseEvent("status", {
                            message:
                                promptUrls.length > 0
                                    ? "Reading referenced URLs & web sources…"
                                    : "Searching live web context…",
                        })
                    );
                    const tools: Tool[] = [
                        ...(useWebSearch ? [{ googleSearch: {} }] : []),
                        ...(promptUrls.length > 0 ? [{ urlContext: {} }] : []),
                    ];
                    try {
                        const groundingRes = await generateGeminiContentWithFallback({
                            client: ai.models,
                            preferredModel:
                                process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
                            contents: [
                                {
                                    role: "user",
                                    parts: [
                                        {
                                            text: `Gather concise, factual implementation details or design specs needed for this request:\n${userRequest}`,
                                        },
                                    ],
                                },
                            ],
                            config: {
                                tools,
                                temperature: 0.2,
                                maxOutputTokens: 2048,
                            },
                            externalSignal: request.signal,
                            timeoutMs: 12_000,
                        });
                        if (groundingRes.text?.trim()) {
                            groundingNotes = groundingRes.text.trim().slice(0, 4000);
                        }
                    } catch (groundErr) {
                        console.warn("[improve] Optional web/URL grounding failed:", groundErr);
                    }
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
                    onStatus: (message) => enqueue(sseEvent("status", { message })),
                    onFilePatch: (path, code, reason) => {
                        enqueue(sseEvent("file_patch", { path, code, reason }));
                    },
                    externalSignal: request.signal,
                });

                if (request.signal.aborted) {
                    return;
                }

                const mergedFiles = applyFileChanges(
                    fileData.files,
                    agentResult.updatedFiles
                );
                const syncedDeps = await validateAndSyncPackageJsonDeps(
                    mergedFiles,
                    fileData.dependencies || {},
                    (msg) => enqueue(sseEvent("status", { message: msg }))
                );

                const appTitle = fileData.title || "Zephyre App";
                const healed = await verifyAndSelfHealWorkspaceFiles({
                    aiModels: ai.models,
                    preferredModel: agentResult.modelUsed || DEFAULT_GEMINI_MODEL,
                    files: mergedFiles,
                    dependencies: syncedDeps,
                    title: appTitle,
                    externalSignal: request.signal,
                    contextLabel: "improve",
                    onStatus: (msg) => enqueue(sseEvent("status", { message: msg })),
                    onRepairedFile: (path, code) => {
                        enqueue(
                            sseEvent("file_patch", {
                                path,
                                code,
                                reason: "Auto-repaired syntax before saving",
                            })
                        );
                    },
                });

                const fullFiles = await healBrokenUnsplashUrls(
                    healed.files,
                    `${appTitle} ${userRequest}`
                );
                const fullDeps = healed.dependencies;

                if (request.signal.aborted) {
                    return;
                }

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
                        creditsRemaining: committed.creditsRemaining,
                    })
                );
            } catch (err: unknown) {
                if (request.signal.aborted) {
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
                if (!creditCommitted) {
                    await refundReservedCredit(userId, clerkId, "improve");
                }
                clearInterval(pingInterval);
                closeStream();
            }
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

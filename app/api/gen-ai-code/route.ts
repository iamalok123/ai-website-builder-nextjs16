import { auth } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { db } from "@/lib/prisma";
import type { Message, FileData } from "@/types/workspace";
import {
    parseLlmJson,
    applyFileChanges,
    canAcceptPartialLlmFiles,
    validateProjectSyntax,
    createStreamingJsonFileExtractor,
    type ParsedLlmResponse,
} from "@/lib/ai-json-parser";
import { getSystemPrompt, isPythonPromptIntent, synthesizeDomainBlueprint } from "@/lib/ai-prompts";
import { detectWorkspaceStack } from "@/lib/workspace-paths";
import {
    formatDesignSpecForPrompt,
    generateDesignSpec,
    type DesignSpec,
} from "@/lib/design-architect";
import {
    DEFAULT_GEMINI_MODEL,
    formatUserFacingGeminiError,
    streamGeminiWithFallback,
} from "@/lib/gemini-client";
import { isDiagnosticPrompt, extractDiagnosticSummary } from "@/lib/error-fixer";
import { validateDependencies } from "@/lib/npm-validator";
import { hydrateWorkspaceMessages, type StoredWorkspaceMessageRow } from "@/lib/workspace-persistence";
import {
    GenAiCodeRequestSchema,
    extractSafePromptUrls,
    parseJsonBodyWithSchema,
} from "@/lib/ai-request-schema";
import {
    checkArcjetProtection,
    refundReservedCredit,
    reserveUserCredit,
} from "@/lib/ai-route-guard";
import {
    commitWorkspaceTurn,
    verifyAndSelfHealWorkspaceFiles,
} from "@/lib/generation-pipeline";
import { AgentTraceCollector, createInitialAgentPlan } from "@/lib/agent-trace";
import {
    healBrokenUnsplashUrls,
    fetchSafeExternalBinary,
    MAX_ACTIVE_TURN_BINARY_BYTES,
} from "@/lib/media-resolver";
import {
    isTavilyConfigured,
    runTavilyResearchBundle,
    type TavilySourceItem,
} from "@/lib/tavily";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

function sseEvent(type: string, payload: unknown): string {
    return `data: ${JSON.stringify({ type, ...(payload as object) })}\n\n`;
}

function trimHistory(messages: Message[]): Message[] {
    if (messages.length <= 10) return messages;
    return [messages[0], ...messages.slice(-8)];
}

/**
 * Builds multi-turn Gemini contents while keeping Render Free memory bounded:
 * only the latest user turn loads binary `inlineData` images/PDFs into RAM, while
 * earlier historical turns retain lightweight URL/filename references.
 */
async function buildContents(messages: Message[], fileData: FileData | null) {
    const trimmed = trimHistory(messages);
    let lastUserIdx = -1;
    for (let i = trimmed.length - 1; i >= 0; i--) {
        if (trimmed[i].role === "user") {
            lastUserIdx = i;
            break;
        }
    }

    let turnBinaryBytesUsed = 0;

    return Promise.all(
        trimmed.map(async (msg, idx) => {
            const role = msg.role === "assistant" ? "model" : "user";
            if (msg.role !== "user") {
                return { role, parts: [{ text: msg.content }] };
            }

            const isLatestUserTurn = idx === lastUserIdx;
            const parts: object[] = [];
            let text = msg.content;

            if (msg.attachedFiles && msg.attachedFiles.length > 0) {
                for (const file of msg.attachedFiles) {
                    const isImage =
                        file.type.startsWith("image/") ||
                        /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name);
                    const isPdf =
                        file.type === "application/pdf" || file.name.endsWith(".pdf");

                    if (isImage || isPdf) {
                        if (isLatestUserTurn) {
                            let base64Data = file.base64;
                            let mimeType =
                                file.type || (isPdf ? "application/pdf" : "image/png");
                            let approxBytes = base64Data
                                ? Math.ceil((base64Data.length * 3) / 4)
                                : 0;

                            if (
                                !base64Data &&
                                file.url &&
                                turnBinaryBytesUsed < MAX_ACTIVE_TURN_BINARY_BYTES
                            ) {
                                try {
                                    const fetched = await fetchSafeExternalBinary(
                                        file.url,
                                        mimeType
                                    );
                                    if (fetched) {
                                        base64Data = fetched.base64;
                                        mimeType = fetched.mimeType;
                                        approxBytes = fetched.byteLength;
                                    }
                                } catch (err) {
                                    console.error(
                                        "Failed to fetch attached binary file:",
                                        err
                                    );
                                }
                            }

                            if (
                                base64Data &&
                                turnBinaryBytesUsed + approxBytes <=
                                    MAX_ACTIVE_TURN_BINARY_BYTES
                            ) {
                                turnBinaryBytesUsed += approxBytes;
                                parts.push({
                                    inlineData: {
                                        data: base64Data,
                                        mimeType,
                                    },
                                });
                            }
                        }

                        if (isImage) {
                            const urlHint = file.url ? ` (Asset URL: ${file.url})` : "";
                            text =
                                `[Attached Design Mockup: ${file.name}${urlHint}. Replicate the visual layout, color palette, and component structure.]\n\n` +
                                text;
                        } else {
                            text =
                                `[Attached PDF Specification: ${file.name}. Review all requirements, pages, and components outlined in this document.]\n\n` +
                                text;
                        }
                    } else if (file.content) {
                        const ext = file.name.split(".").pop() || "txt";
                        const contentSnippet = isLatestUserTurn
                            ? file.content
                            : file.content.slice(0, 1200);
                        text =
                            `[Attached Reference File: ${file.name} (${file.type})]\n\`\`\`${ext}\n${contentSnippet}\n\`\`\`\nUse this data, schema, or component logic directly in the generated application.\n\n` +
                            text;
                    }
                }
            } else if (msg.imageUrl) {
                text = `[The user has attached an image. Use this URL directly in the generated app where relevant (as img src, background-image, etc.): ${msg.imageUrl}]\n\n${text}`;
                if (isLatestUserTurn && turnBinaryBytesUsed < MAX_ACTIVE_TURN_BINARY_BYTES) {
                    try {
                        const fetched = await fetchSafeExternalBinary(
                            msg.imageUrl,
                            "image/jpeg"
                        );
                        if (
                            fetched &&
                            turnBinaryBytesUsed + fetched.byteLength <=
                                MAX_ACTIVE_TURN_BINARY_BYTES
                        ) {
                            turnBinaryBytesUsed += fetched.byteLength;
                            parts.push({
                                inlineData: {
                                    data: fetched.base64,
                                    mimeType: fetched.mimeType,
                                },
                            });
                        }
                    } catch (error) {
                        console.error("Failed to fetch image for Gemini:", error);
                    }
                }
            }

            if (!isLatestUserTurn && isDiagnosticPrompt(msg.content)) {
                const summary = extractDiagnosticSummary(msg.content);
                text = `[Previous Auto-Fix Diagnostic Request: ${summary.title} — ${summary.message}]`;
            } else if (isLatestUserTurn) {
                const isFixRequest = isDiagnosticPrompt(msg.content);
                const brokenPaths = new Set<string>();

                if (!isFixRequest) {
                    const domainBlueprint = synthesizeDomainBlueprint(text);
                    text =
                        `=== MANDATORY DOMAIN BLUEPRINT (Top 25-30 Features Benchmark) ===\n${domainBlueprint}\n\n` +
                        text;
                } else if (fileData?.files) {
                    const serverAuditErrors = validateProjectSyntax(fileData.files);
                    if (serverAuditErrors.length > 0) {
                        const summaryList = serverAuditErrors
                            .map(
                                (err) =>
                                    `- ${err.path}${err.line ? ` (line ${err.line}:${err.column ?? 0})` : ""}: ${err.message}`
                            )
                            .join("\n");
                        text += `\n\n=== SERVER COMPILER AST AUDIT (FIX ALL LISTED FILES) ===\n${summaryList}\n`;
                        for (const err of serverAuditErrors) {
                            const brokenCode = fileData.files[err.path]?.code;
                            if (
                                typeof brokenCode === "string" &&
                                !brokenPaths.has(err.path)
                            ) {
                                brokenPaths.add(err.path);
                                text += `\n--- ${err.path} (AST Error: ${err.message}) ---\n\`\`\`\n${brokenCode}\n\`\`\`\n`;
                            }
                        }
                    }
                }

                if (fileData?.files) {
                    const fileEntries = Object.entries(fileData.files).filter(
                        ([fPath]) =>
                            !(fPath === "/App.jsx" && Boolean(fileData.files["/src/App.jsx"]))
                    );
                    const outline = fileEntries
                        .map(
                            ([fPath, fObj]) =>
                                `- ${fPath} (${(fObj?.code || "").split("\n").length} lines)`
                        )
                        .join("\n");

                    const compactFiles: Record<string, { code: string }> = {};
                    for (const [fPath, fObj] of fileEntries) {
                        compactFiles[fPath] = brokenPaths.has(fPath)
                            ? {
                                  code: "[omitted — full contents included in AST Audit section above]",
                              }
                            : { code: fObj?.code || "" };
                    }

                    const compactContext = {
                        title: fileData.title || "Zephyre App",
                        dependencies: fileData.dependencies || {},
                        files: compactFiles,
                    };

                    text += `\n\n=== EXISTING PROJECT CONTEXT ===\nProject Title: ${compactContext.title}\nProject Files Overview:\n${outline}\n\nCurrent Full Codebase (compact JSON):\n${JSON.stringify(compactContext)}`;
                }
            }

            parts.push({ text });
            return { role, parts };
        })
    );
}

export async function POST(req: NextRequest) {
    const { userId: clerkId, has } = await auth();
    if (!clerkId) {
        return Response.json({ message: "Unauthorized" }, { status: 401 });
    }

    const parsedBody = await parseJsonBodyWithSchema(req, GenAiCodeRequestSchema);
    if (!parsedBody.ok) {
        return parsedBody.response;
    }

    const {
        workspaceId = null,
        userId,
        requestId,
        message,
        messages,
        fileData,
        useWebSearch = false,
    } = parsedBody.data;

    let existingWorkspace: {
        id: string;
        version?: number;
        messages: unknown;
        fileData: unknown;
        messageRecords?: StoredWorkspaceMessageRow[];
    } | null = null;

    if (workspaceId) {
        existingWorkspace = await db.workspace.findUnique({
            where: { id_userId: { id: workspaceId, userId } },
            select: {
                id: true,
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
    }

    const priorMessages = existingWorkspace
        ? hydrateWorkspaceMessages(
              existingWorkspace.messages,
              existingWorkspace.messageRecords
          )
        : [];
    const priorMessageCount =
        existingWorkspace?.messageRecords?.length ?? priorMessages.length;

    let authoritativeMessages: Message[] = [];
    if (message && existingWorkspace) {
        authoritativeMessages = [...priorMessages, message];
    } else if (Array.isArray(messages) && messages.length > 0) {
        authoritativeMessages = messages;
    } else if (message) {
        authoritativeMessages = [message];
    }

    const effectiveFileData =
        ((existingWorkspace?.fileData ?? null) as FileData | null) ?? fileData ?? null;

    const lastUserMessage =
        [...authoritativeMessages].reverse().find((m) => m.role === "user")?.content ?? "";

    const arcjetDenial = await checkArcjetProtection({
        req,
        clerkId,
        userId,
        workspaceId,
        promptText: lastUserMessage,
        contextLabel: "api/gen-ai-code",
        extraPayload: { message: lastUserMessage },
    });
    if (arcjetDenial) {
        return arcjetDenial;
    }

    // Reserve credit only after workspace ownership & user authorization checks succeed
    const authRes = await reserveUserCredit({
        clerkId,
        userId,
        has,
        cost: workspaceId && !existingWorkspace ? 0 : undefined,
    });
    if (!authRes.ok) {
        return authRes.response;
    }
    if (workspaceId && !existingWorkspace) {
        return Response.json({ message: "Workspace not found" }, { status: 404 });
    }
    const user = authRes.user;

    const encoder = new TextEncoder();
    const streamAbortController = new AbortController();
    const onRequestAbort = () => streamAbortController.abort();
    if (req.signal.aborted) {
        streamAbortController.abort();
    } else {
        req.signal.addEventListener("abort", onRequestAbort, { once: true });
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
            let activeWorkspaceId = workspaceId;
            const generationStartedAt = Date.now();

            try {
                // Track active request on existing workspace, or create a draft workspace immediately
                // on first prompt so refreshing mid-stream never loses the prompt or attachments.
                if (activeWorkspaceId) {
                    await db.workspace
                        .update({
                            where: { id_userId: { id: activeWorkspaceId, userId } },
                            data: { activeRequestId: requestId ?? null },
                        })
                        .catch(() => null);
                } else if (lastUserMessage.trim()) {
                    try {
                        const draft = await db.workspace.create({
                            data: {
                                userId,
                                title: lastUserMessage.trim().slice(0, 80) || "Zephyre App",
                                messages: authoritativeMessages as never,
                                firstPrompt: lastUserMessage.trim().slice(0, 200),
                                messageCount: authoritativeMessages.length,
                                activeRequestId: requestId ?? null,
                            },
                            select: { id: true },
                        });
                        activeWorkspaceId = draft.id;
                        enqueue(sseEvent("workspace_created", { workspaceId: draft.id }));
                    } catch (draftErr) {
                        console.warn("[gen-ai-code] Draft workspace creation skipped:", draftErr);
                    }
                }
                const isFixRequest = isDiagnosticPrompt(lastUserMessage);
                const hasExistingWorkspaceFiles = Boolean(
                    effectiveFileData?.files &&
                        Object.keys(effectiveFileData.files).length > 0
                );
                const isPythonIntent = hasExistingWorkspaceFiles
                    ? detectWorkspaceStack(effectiveFileData?.files) === "python"
                    : isPythonPromptIntent(lastUserMessage);
                const promptUrls = !isFixRequest
                    ? extractSafePromptUrls(lastUserMessage)
                    : [];
                const runMode = isFixRequest
                    ? "fix"
                    : hasExistingWorkspaceFiles
                    ? "followup"
                    : "generate";
                const traceCollector = new AgentTraceCollector(
                    runMode,
                    createInitialAgentPlan({
                        mode: runMode,
                        hasWebResearch: Boolean(!isFixRequest && (useWebSearch || promptUrls.length > 0)),
                    }),
                    generationStartedAt
                );
                enqueue(sseEvent("plan", { plan: traceCollector.getPlan() }));

                const emitStep = (
                    message: string,
                    kind?: "thought" | "design" | "search" | "read_url" | "file" | "verify" | "repair" | "status",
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

                const preferredModel = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

                let designSpec: DesignSpec | null = null;
                let designGuidance: string | undefined;
                if (!isFixRequest && !hasExistingWorkspaceFiles && !isPythonIntent) {
                    emitStep("Designing palette, typography & layout…", "design");
                    designSpec = await generateDesignSpec({
                        client: ai.models,
                        prompt: lastUserMessage,
                        externalSignal: streamAbortController.signal,
                    });
                    if (designSpec) {
                        designGuidance = formatDesignSpecForPrompt(designSpec);
                        emitStep(`Architected ${designSpec.aestheticDirection}`, "design", {
                            design: {
                                themeMode: designSpec.themeMode,
                                aestheticDirection: designSpec.aestheticDirection,
                                palette: [
                                    designSpec.palette.bg,
                                    designSpec.palette.surface,
                                    designSpec.palette.ink,
                                    designSpec.palette.accent,
                                ],
                                fonts: [
                                    designSpec.typography.displayFont,
                                    designSpec.typography.bodyFont,
                                ],
                                sections: designSpec.sectionStructure,
                            },
                        });
                        emitPlanUpdate(
                            "design",
                            "done",
                            `${designSpec.aestheticDirection} · ${designSpec.themeMode} mode`
                        );
                    } else {
                        emitPlanUpdate("design", "done");
                    }
                } else {
                    emitStep(
                        isFixRequest
                            ? "Auditing compiler & runtime diagnostics…"
                            : "Reviewing existing workspace modules…",
                        "design"
                    );
                    emitPlanUpdate("design", "done");
                }

                let tavilySources: TavilySourceItem[] = [];
                let tavilyContextBlock = "";

                if (!isFixRequest && (useWebSearch || promptUrls.length > 0)) {
                    if (!isTavilyConfigured()) {
                        if (useWebSearch) {
                            enqueue(
                                sseEvent("error", {
                                    message:
                                        "TAVILY_API_KEY is not configured. Add TAVILY_API_KEY to your environment to use Web Search.",
                                })
                            );
                            return;
                        }
                        emitPlanUpdate("search", "done");
                    } else {
                        emitPlanUpdate("search", "running");
                        const cleanQuery = lastUserMessage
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

                        const tavilyRes = await runTavilyResearchBundle({
                            queries: searchQueries,
                            urls: promptUrls,
                            depth: "standard",
                            intentQuery: cleanQuery || lastUserMessage.slice(0, 300),
                            signal: streamAbortController.signal,
                        });
                        tavilySources = tavilyRes.sources;
                        tavilyContextBlock = tavilyRes.evidenceContext;

                        if (tavilySources.length > 0) {
                            emitStep(
                                `Read ${tavilySources.length} verified web source${tavilySources.length === 1 ? "" : "s"}`,
                                "read_url",
                                {
                                    sources: tavilySources.slice(0, 6).map((s) => ({
                                        title: s.title,
                                        url: s.url,
                                        favicon: s.favicon,
                                    })),
                                }
                            );
                        }
                        emitPlanUpdate("search", "done");
                    }
                }

                emitPlanUpdate("generate", "running");
                const contents = await buildContents(
                    authoritativeMessages,
                    effectiveFileData
                );
                if (tavilyContextBlock && contents.length > 0) {
                    const lastTurn = contents[contents.length - 1];
                    if (lastTurn && Array.isArray(lastTurn.parts)) {
                        lastTurn.parts.push({
                            text: `\n\n=== VERIFIED TAVILY WEB RESEARCH ===\n${tavilyContextBlock}`,
                        });
                    }
                }
                const fileExtractor = createStreamingJsonFileExtractor();

                const generationResult = await streamGeminiWithFallback({
                    client: ai.models,
                    preferredModel,
                    contents,
                    config: {
                        systemInstruction: getSystemPrompt(
                            authoritativeMessages,
                            effectiveFileData,
                            designGuidance
                        ),
                        temperature: isFixRequest ? 0.2 : 0.7,
                        maxOutputTokens: 65536,
                        responseMimeType: "application/json",
                        thinkingConfig: {
                            includeThoughts: true,
                        },
                    },
                    externalSignal: streamAbortController.signal,
                    onThoughtLabel: (label) => emitStep(label, "thought"),
                    onThoughtDetail: (heading, text) => {
                        traceCollector.setReasoning(text, heading);
                        enqueue(sseEvent("thought", { heading, text }));
                    },
                    onStatus: (statusMsg) => emitStep(statusMsg, "status"),
                    onTextChunk: (accumulatedText) => {
                        const newlyCompleted = fileExtractor.push(accumulatedText);
                        for (const streamedFile of newlyCompleted) {
                            traceCollector.recordFile(
                                streamedFile.path,
                                streamedFile.code.split("\n").length,
                                isFixRequest ? "repaired" : hasExistingWorkspaceFiles ? "edited" : "created"
                            );
                            enqueue(sseEvent("file", streamedFile));
                        }
                    },
                    canRecoverPartial: (text) => {
                        if (text.trim().length < 150) return false;
                        try {
                            const candidate = parseLlmJson(text);
                            return canAcceptPartialLlmFiles(candidate?.files, {
                                hasExistingWorkspaceFiles,
                                isFixRequest,
                                isPythonIntent,
                            });
                        } catch {
                            return false;
                        }
                    },
                    validateCompletedText: (text) => {
                        if (text.trim().length < 100) return false;
                        try {
                            const candidate = parseLlmJson(text);
                            return canAcceptPartialLlmFiles(candidate?.files, {
                                hasExistingWorkspaceFiles,
                                isFixRequest,
                                isPythonIntent,
                            });
                        } catch {
                            return false;
                        }
                    },
                });

                if (streamAbortController.signal.aborted) {
                    return;
                }

                const accumulated = generationResult.text;
                const activeModel = generationResult.modelUsed;
                if (generationResult.finishReason === "MAX_TOKENS") {
                    console.warn(
                        `[gen-ai-code] ${activeModel} hit MAX_TOKENS limit; relying on structural parser & self-healing compiler gate.`
                    );
                }

                let parsed: ParsedLlmResponse;
                try {
                    parsed = parseLlmJson(accumulated);
                } catch (parseErr) {
                    console.error(
                        "[gen-ai-code] JSON parsing failed:",
                        parseErr,
                        "Raw output snippet:",
                        accumulated.slice(0, 300)
                    );
                    enqueue(
                        sseEvent("error", {
                            message: "AI returned invalid JSON. Please try again.",
                        })
                    );
                    closeStream();
                    return;
                }

                let { assistantMessage } = parsed;
                const { title: aiTitle, files, dependencies } = parsed;

                if (!files || typeof files !== "object") {
                    enqueue(
                        sseEvent("error", {
                            message: "AI response missing files. Please try again.",
                        })
                    );
                    closeStream();
                    return;
                }

                emitPlanUpdate("generate", "done");
                emitPlanUpdate("verify", "running");
                emitStep("Validating packages…", "verify");
                const validatedDeps = await validateDependencies(dependencies ?? {});

                const mergedFiles = applyFileChanges(
                    effectiveFileData?.files || {},
                    files
                );
                const mergedDeps = {
                    ...(effectiveFileData?.dependencies || {}),
                    ...validatedDeps,
                };
                const finalTitle =
                    aiTitle || effectiveFileData?.title || "Zephyre App";

                const healedResult = await verifyAndSelfHealWorkspaceFiles({
                    aiModels: ai.models,
                    preferredModel: activeModel,
                    files: mergedFiles,
                    dependencies: mergedDeps,
                    title: finalTitle,
                    designSpec,
                    designGuidance,
                    userPrompt: lastUserMessage,
                    requireCompleteApp:
                        !isFixRequest && !hasExistingWorkspaceFiles && !isPythonIntent,
                    externalSignal: streamAbortController.signal,
                    contextLabel: "gen-ai-code",
                    onStatus: (statusMsg) =>
                        emitStep(
                            statusMsg,
                            statusMsg.toLowerCase().includes("repair") ? "repair" : "verify"
                        ),
                    onRepairedFile: (repairedPath, repairedCode) => {
                        traceCollector.recordFile(
                            repairedPath,
                            repairedCode.split("\n").length,
                            "repaired"
                        );
                    },
                });

                const missingPythonEntry =
                    isPythonIntent &&
                    !hasExistingWorkspaceFiles &&
                    !healedResult.files["/main.py"]?.code?.trim() &&
                    !healedResult.files["/app.py"]?.code?.trim();

                if (
                    (!hasExistingWorkspaceFiles && !isFixRequest && healedResult.hasCriticalRootStub) ||
                    missingPythonEntry
                ) {
                    console.error(
                        "[gen-ai-code] Refusing to save incomplete stub workspace without usable entrypoint.",
                        { title: finalTitle, fileKeys: Object.keys(healedResult.files) }
                    );
                    enqueue(
                        sseEvent("error", {
                            message:
                                "The AI stream ended before finishing the application UI. Your credit has been refunded — please try again.",
                        })
                    );
                    return;
                }

                if (streamAbortController.signal.aborted) {
                    return;
                }

                const fullFiles = await healBrokenUnsplashUrls(
                    healedResult.files,
                    `${finalTitle} ${lastUserMessage}`
                );
                const fullDeps = healedResult.dependencies;

                if (healedResult.syntaxErrors.length > 0 && isFixRequest) {
                    const remainingSummary = healedResult.syntaxErrors
                        .map((e) => e.path)
                        .join(", ");
                    assistantMessage = `${assistantMessage} (Verification notice: residual syntax issue remains in ${remainingSummary}.)`;
                }

                if (tavilySources.length > 0) {
                    const topSources = tavilySources
                        .slice(0, 4)
                        .map((s) => (s.title ? `[${s.title}](${s.url})` : s.url))
                        .join(" · ");
                    assistantMessage = `${assistantMessage}\n\nSources: ${topSources}`;
                }

                const newFileData: FileData = {
                    files: fullFiles,
                    dependencies: fullDeps,
                    title: finalTitle,
                };

                if (streamAbortController.signal.aborted) {
                    return;
                }

                emitPlanUpdate("verify", "done");
                emitPlanUpdate("save", "running");
                emitStep("Saving…", "status");

                for (const [fPath, fObj] of Object.entries(fullFiles)) {
                    if (files[fPath] || fPath === "/src/App.jsx") {
                        traceCollector.recordFile(
                            fPath,
                            fObj.code.split("\n").length,
                            isFixRequest ? "repaired" : hasExistingWorkspaceFiles ? "edited" : "created"
                        );
                    }
                }

                const agentProcess = traceCollector.finalize({
                    modelUsed: activeModel,
                    thoughtsTokenCount: generationResult.usage?.thoughtsTokenCount,
                    outputTokenCount: generationResult.usage?.responseTokenCount,
                    reasoningText: generationResult.reasoningText,
                });

                const committed = await commitWorkspaceTurn({
                    workspaceId: activeWorkspaceId,
                    userId,
                    existingVersion: existingWorkspace?.version,
                    priorMessageCount,
                    authoritativeMessages,
                    assistantMessage,
                    assistantAgentProcess: agentProcess,
                    newFileData,
                    title: finalTitle,
                    source: "generate",
                    requestId,
                    fallbackCredits: user.credits,
                });
                creditCommitted = true;

                enqueue(
                    sseEvent("done", {
                        workspaceId: committed.workspaceId,
                        version: committed.version,
                        snapshots: committed.snapshots,
                        assistantMessage,
                        agentProcess,
                        fileData: newFileData,
                        creditsRemaining: committed.creditsRemaining,
                        meta: {
                            durationMs: agentProcess.durationMs,
                            modelUsed: activeModel,
                            thoughtsTokenCount: generationResult.usage?.thoughtsTokenCount,
                            outputTokenCount: generationResult.usage?.responseTokenCount,
                        },
                    })
                );
            } catch (err: unknown) {
                if (streamAbortController.signal.aborted) {
                    console.info(
                        "[gen-ai-code] Request aborted by client; skipping save and refunding credit."
                    );
                    return;
                }
                console.error("[gen-ai-code] stream error:", err);

                enqueue(
                    sseEvent("error", {
                        message: formatUserFacingGeminiError(err),
                    })
                );
            } finally {
                req.signal.removeEventListener("abort", onRequestAbort);
                if (!creditCommitted) {
                    if (activeWorkspaceId) {
                        await db.workspace
                            .update({
                                where: { id_userId: { id: activeWorkspaceId, userId } },
                                data: { activeRequestId: null },
                            })
                            .catch(() => null);
                    }
                    await refundReservedCredit(userId, clerkId, "gen-ai-code");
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

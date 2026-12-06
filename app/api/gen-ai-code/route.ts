import { auth } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { db } from "@/lib/prisma";
import { CREDIT_COST_PER_GENERATION } from "@/lib/constants";
import type { Message, FileData } from "@/types/workspace";
import { aj, classifyArcjetDenial, warnIfArcjetUnconfigured } from "@/lib/arcjet";
import { revalidatePath } from "next/cache";
import { parseLlmJson, ensureStandardFiles, applyFileChanges, validateProjectSyntax, createStreamingJsonFileExtractor, type ParsedLlmResponse } from "@/lib/ai-json-parser";
import { DIAGNOSTIC_FIX_SYSTEM_PROMPT, getSystemPrompt, synthesizeDomainBlueprint, buildSyntaxRepairPrompt } from "@/lib/ai-prompts";
import {
    DEFAULT_GEMINI_MODEL,
    formatUserFacingGeminiError,
    generateGeminiContentWithFallback,
    streamGeminiWithFallback,
} from "@/lib/gemini-client";
import { isDiagnosticPrompt, extractDiagnosticSummary } from "@/lib/error-fixer";
import { isSafeExternalUrl } from "@/lib/security";
import { validateDependencies } from "@/lib/npm-validator";
import { resolveAuthorizedUser } from "@/lib/user-sync";
import {
    extractWorkspaceMessageMeta,
    sanitizeMessagesForPersistence,
} from "@/lib/message-sanitizer";
import {
    createPrunedWorkspaceSnapshot,
    hydrateWorkspaceMessages,
    syncWorkspaceMessages,
    type StoredWorkspaceMessageRow,
} from "@/lib/workspace-persistence";



const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });



// ─── SSE helper ───────────────────────────────────────────────────────────────

function sseEvent(type: string, payload: unknown): string {
    return `data: ${JSON.stringify({ type, ...(payload as object) })}\n\n`;
}




// ─── History trimming ─────────────────────────────────────────────────────────

function trimHistory(messages: Message[]): Message[] {
    if (messages.length <= 10) return messages;
    return [messages[0], ...messages.slice(-8)];
}




// Prompt helpers & domain blueprints now live in @/lib/ai-prompts

const MAX_EXTERNAL_ASSET_BYTES = 10 * 1024 * 1024; // 10MB cap for fetched design images/PDFs

async function fetchSafeExternalBinary(
    rawUrl: string,
    fallbackMime: string
): Promise<{ base64: string; mimeType: string } | null> {
    if (!isSafeExternalUrl(rawUrl)) {
        console.warn("[Security SSRF Block] Blocked untrusted URL:", rawUrl);
        return null;
    }

    const res = await fetch(rawUrl, {
        signal: AbortSignal.timeout(5000),
        redirect: "manual",
    });

    // Reject 3xx redirects rather than following into potentially private/metadata hosts
    if (!res.ok) return null;

    const declaredLength = Number(res.headers.get("content-length") || "0");
    if (declaredLength > MAX_EXTERNAL_ASSET_BYTES) {
        console.warn("[Security] Skipped oversized external attachment:", rawUrl);
        return null;
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_EXTERNAL_ASSET_BYTES) {
        console.warn("[Security] Skipped oversized external attachment body:", rawUrl);
        return null;
    }

    return {
        base64: Buffer.from(buf).toString("base64"),
        mimeType: res.headers.get("content-type") || fallbackMime,
    };
}

// ─── Gemini contents builder ──────────────────────────────────────────────────

async function buildContents(messages: Message[], fileData: FileData | null) {
    const trimmed = trimHistory(messages);

    return Promise.all(
        trimmed.map(async (msg, idx) => {
            const role = msg.role === "assistant" ? "model" : "user";

            if (msg.role === "user") {
                const parts: object[] = [];
                let text = msg.content;

                // Process multi-format attached files (Images, PDFs, Markdown, JSON, CSV, code)
                if (msg.attachedFiles && msg.attachedFiles.length > 0) {
                    for (const file of msg.attachedFiles) {
                        const isImage = file.type.startsWith("image/") || /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name);
                        const isPdf = file.type === "application/pdf" || file.name.endsWith(".pdf");

                        if (isImage || isPdf) {
                            let base64Data = file.base64;
                            let mimeType = file.type || (isPdf ? "application/pdf" : "image/png");

                            if (!base64Data && file.url) {
                                try {
                                    const fetched = await fetchSafeExternalBinary(file.url, mimeType);
                                    if (fetched) {
                                        base64Data = fetched.base64;
                                        mimeType = fetched.mimeType;
                                    }
                                } catch (err) {
                                    console.error("Failed to fetch attached binary file:", err);
                                }
                            }

                            if (base64Data) {
                                parts.push({
                                    inlineData: {
                                        data: base64Data,
                                        mimeType,
                                    },
                                });
                            }

                            if (isImage) {
                                const urlHint = file.url ? ` (Asset URL: ${file.url})` : "";
                                text = `[Attached Design Mockup: ${file.name}${urlHint}. Replicate the visual layout, color palette, and component structure.]\n\n` + text;
                            } else {
                                text = `[Attached PDF Specification: ${file.name}. Review all requirements, pages, and components outlined in this document.]\n\n` + text;
                            }
                        } else if (file.content) {
                            const ext = file.name.split(".").pop() || "txt";
                            text = `[Attached Reference File: ${file.name} (${file.type})]\n\`\`\`${ext}\n${file.content}\n\`\`\`\nUse this data, schema, or component logic directly in the generated application.\n\n` + text;
                        }
                    }
                } else if (msg.imageUrl) {
                    text = `[The user has attached an image. Use this URL directly in the generated app where relevant (as img src, background-image, etc.): ${msg.imageUrl}]\n\n${text}`;
                    try {
                        const fetched = await fetchSafeExternalBinary(msg.imageUrl, "image/jpeg");
                        if (fetched) {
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

                const isLast = idx === trimmed.length - 1;
                const brokenPaths = new Set<string>();
                if (!isLast && isDiagnosticPrompt(msg.content)) {
                    const summary = extractDiagnosticSummary(msg.content);
                    text = `[Previous Auto-Fix Diagnostic Request: ${summary.title} — ${summary.message}]`;
                } else if (isLast) {
                    const isFixRequest = isDiagnosticPrompt(msg.content);
                    if (!isFixRequest) {
                        const domainBlueprint = synthesizeDomainBlueprint(text);
                        text = `=== MANDATORY DOMAIN BLUEPRINT (Top 25-30 Features Benchmark) ===\n${domainBlueprint}\n\n` + text;
                    } else if (fileData?.files) {
                        // Server-side @babel/parser AST audit across the entire workspace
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
                                if (typeof brokenCode === "string" && !brokenPaths.has(err.path)) {
                                    brokenPaths.add(err.path);
                                    text += `\n--- ${err.path} (AST Error: ${err.message}) ---\n\`\`\`\n${brokenCode}\n\`\`\`\n`;
                                }
                            }
                        }
                    }

                    if (fileData && fileData.files) {
                        const fileEntries = Object.entries(fileData.files).filter(
                            ([fPath]) => !(fPath === "/App.jsx" && Boolean(fileData.files["/src/App.jsx"]))
                        );
                        const outline = fileEntries
                            .map(([fPath, fObj]) => `- ${fPath} (${(fObj?.code || "").split("\n").length} lines)`)
                            .join("\n");

                        // Avoid duplicating broken files already printed verbatim in the AST audit block
                        const compactFiles: Record<string, { code: string }> = {};
                        for (const [fPath, fObj] of fileEntries) {
                            compactFiles[fPath] = brokenPaths.has(fPath)
                                ? { code: "[omitted — full contents included in AST Audit section above]" }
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
            }

            return { role, parts: [{ text: msg.content }] };
        })
    );
}






export async function POST(req: NextRequest) {
    const { userId: clerkId, has } = await auth();
    if (!clerkId) {
        return Response.json({ message: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { workspaceId, userId, requestId, message, messages, fileData } = body as {
        workspaceId: string | null;
        userId: string;
        requestId?: string;
        message?: Message;
        messages?: Message[];
        fileData?: FileData | null;
    };

    const hasIncomingMessage =
        Boolean(message && typeof message.content === "string" && message.content.trim()) ||
        Boolean(messages?.length);
    if (!hasIncomingMessage) {
        return Response.json({ message: "No messages provided" }, { status: 400 });
    }
    if (!userId || typeof userId !== "string") {
        return Response.json({ message: "Invalid user ID" }, { status: 400 });
    }

    // ── Load authoritative workspace before Arcjet / credit reservation ───────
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
        ? hydrateWorkspaceMessages(existingWorkspace.messages, existingWorkspace.messageRecords)
        : [];
    const priorMessageCount = existingWorkspace?.messageRecords?.length ?? priorMessages.length;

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

    // ── Arcjet: rate limit, prompt injection, sensitive info ──────────────────
    const lastUserMessage =
        [...authoritativeMessages].reverse().find((m) => m.role === "user")?.content ?? "";

    const arcjetReq = new Request(req.url, {
        method: req.method,
        headers: req.headers,
        body: JSON.stringify({
            workspaceId,
            userId,
            message: lastUserMessage,
        }),
    });

    warnIfArcjetUnconfigured("api/gen-ai-code");
    if (process.env.ARCJET_KEY) {
        try {
            const decision = await aj.protect(arcjetReq, {
                requested: 1,
                userId: clerkId,
                detectPromptInjectionMessage: lastUserMessage,
                sensitiveInfoValue: lastUserMessage,
            });

            if (decision.isErrored?.()) {
                console.warn("[api/gen-ai-code] Arcjet errored, failing open:", decision.reason);
            } else if (decision.isDenied()) {
                const denial = classifyArcjetDenial(decision);
                return Response.json(
                    { message: denial.message, reason: denial.reasonType },
                    { status: denial.status }
                );
            }
        } catch (err) {
            console.warn("[api/gen-ai-code] Arcjet protect threw, failing open:", err);
        }
    }

    const user = await resolveAuthorizedUser(clerkId, userId, has);
    if (!user) {
        return Response.json({ message: "User not found" }, { status: 404 });
    }
    if (workspaceId && !existingWorkspace) {
        return Response.json({ message: "Workspace not found" }, { status: 404 });
    }
    if (user.credits < CREDIT_COST_PER_GENERATION) {
        return Response.json({ message: "Insufficient credits" }, { status: 402 });
    }

    // Atomically lock 1 credit up front to prevent concurrent double-spend races
    const lockResult = await db.user.updateMany({
        where: {
            id: userId,
            clerkId,
            credits: { gte: CREDIT_COST_PER_GENERATION },
        },
        data: {
            credits: { decrement: CREDIT_COST_PER_GENERATION },
        },
    });
    if (lockResult.count === 0) {
        return Response.json({ message: "Insufficient credits" }, { status: 402 });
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
                } catch { }
            };

            // Keepalive ping every 2.5s to prevent mobile proxy & cellular timeouts
            const pingInterval = setInterval(() => {
                if (isClosed) return;
                enqueue(": keepalive\n\n");
            }, 2500);

            let creditCommitted = false;

            try {
                const isFixRequest = isDiagnosticPrompt(lastUserMessage);
                const preferredModel = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
                const contents = await buildContents(authoritativeMessages, effectiveFileData);
                const fileExtractor = createStreamingJsonFileExtractor();

                const generationResult = await streamGeminiWithFallback({
                    client: ai.models,
                    preferredModel,
                    contents,
                    config: {
                        systemInstruction: getSystemPrompt(authoritativeMessages, effectiveFileData),
                        temperature: isFixRequest ? 0.2 : 0.7,
                        maxOutputTokens: 65536,
                        responseMimeType: "application/json",
                        // Gemini emits thought chunks before the actual output.
                        thinkingConfig: {
                            includeThoughts: true,
                        },
                    },
                    externalSignal: req.signal,
                    onThoughtLabel: (label) => enqueue(sseEvent("status", { message: label })),
                    onStatus: (message) => enqueue(sseEvent("status", { message })),
                    onTextChunk: (accumulatedText) => {
                        const newlyCompleted = fileExtractor.push(accumulatedText);
                        for (const streamedFile of newlyCompleted) {
                            enqueue(sseEvent("file", streamedFile));
                        }
                    },
                    canRecoverPartial: (text) => {
                        if (text.trim().length < 150) return false;
                        try {
                            const candidate = parseLlmJson(text);
                            return Boolean(candidate?.files && Object.keys(candidate.files).length > 0);
                        } catch {
                            return false;
                        }
                    },
                });

                if (req.signal.aborted) {
                    return;
                }

                const accumulated = generationResult.text;
                const activeModel = generationResult.modelUsed;
                if (generationResult.finishReason === "MAX_TOKENS") {
                    console.warn(`[gen-ai-code] ${activeModel} hit MAX_TOKENS limit; relying on structural parser & self-healing compiler gate.`);
                }

                // ── Parse the complete JSON response ──────────────────────────────────
                let parsed: ParsedLlmResponse;

                try {
                    parsed = parseLlmJson(accumulated);
                } catch (parseErr) {
                    console.error("[gen-ai-code] JSON parsing failed:", parseErr, "Raw output snippet:", accumulated.slice(0, 300));
                    enqueue(
                        sseEvent("error", {
                            message: "AI returned invalid JSON. Please try again.",
                        })
                    );
                    closeStream();
                    return;
                }

                let {
                    assistantMessage,
                } = parsed;
                const {
                    title: aiTitle,
                    files,
                    dependencies,
                } = parsed;

                if (!files || typeof files !== "object") {
                    enqueue(
                        sseEvent("error", {
                            message: "AI response missing files. Please try again.",
                        })
                    );
                    closeStream();
                    return;
                }

                // ── Validate npm packages ──────────────────────────────────────────────
                enqueue(sseEvent("status", { message: "Validating packages…" }));
                const validatedDeps = await validateDependencies(dependencies ?? {});

                // ── Ensure Full Directory & File Hierarchy is Persisted ──────────────
                const mergedFiles = applyFileChanges(
                    effectiveFileData?.files || {},
                    files
                );
                const mergedDeps = {
                    ...(effectiveFileData?.dependencies || {}),
                    ...validatedDeps,
                };
                const finalTitle = aiTitle || effectiveFileData?.title || "Zephyre App";

                let { files: fullFiles, dependencies: fullDeps } = ensureStandardFiles(
                    mergedFiles,
                    mergedDeps,
                    finalTitle
                );

                // ── Pre-Save Babel AST Verification & Self-Healing Gate ────────────────
                enqueue(sseEvent("status", { message: "Verifying build integrity…" }));
                let syntaxErrors = validateProjectSyntax(fullFiles);
                let healAttempts = 0;
                const MAX_HEAL_ATTEMPTS = Number(process.env.GEMINI_MAX_HEAL_ATTEMPTS) || 1;

                while (syntaxErrors.length > 0 && healAttempts < MAX_HEAL_ATTEMPTS) {
                    healAttempts++;
                    enqueue(
                        sseEvent("status", {
                            message: `Auto-repairing syntax (${syntaxErrors.length} file${syntaxErrors.length > 1 ? "s" : ""})…`,
                        })
                    );

                    try {
                        const repairPrompt = buildSyntaxRepairPrompt(syntaxErrors, fullFiles);
                        const repairResult = await generateGeminiContentWithFallback({
                            client: ai.models,
                            preferredModel: activeModel,
                            contents: [{ role: "user", parts: [{ text: repairPrompt }] }],
                            config: {
                                systemInstruction: DIAGNOSTIC_FIX_SYSTEM_PROMPT,
                                temperature: 0.15,
                                maxOutputTokens: 65536,
                                responseMimeType: "application/json",
                            },
                            externalSignal: req.signal,
                        });

                        const repairRaw = repairResult.text || "";
                        if (!repairRaw.trim()) break;

                        const repairedParsed = parseLlmJson(repairRaw);
                        if (!repairedParsed.files || Object.keys(repairedParsed.files).length === 0) {
                            break;
                        }

                        const reapplied = applyFileChanges(fullFiles, repairedParsed.files);
                        const ensured = ensureStandardFiles(reapplied, fullDeps, finalTitle);
                        fullFiles = ensured.files;
                        fullDeps = ensured.dependencies;
                        syntaxErrors = validateProjectSyntax(fullFiles);
                    } catch (healErr) {
                        console.warn(`[gen-ai-code] Self-healing pass ${healAttempts} failed:`, healErr);
                        break;
                    }
                }

                if (syntaxErrors.length > 0 && isFixRequest) {
                    const remainingSummary = syntaxErrors.map((e) => e.path).join(", ");
                    assistantMessage = `${assistantMessage} (Verification notice: residual syntax issue remains in ${remainingSummary}.)`;
                }

                const newFileData: FileData = {
                    files: fullFiles,
                    dependencies: fullDeps,
                    title: finalTitle,
                };

                if (req.signal.aborted) {
                    return;
                }

                // — Save workspace (credit was already locked atomically up front) —
                enqueue(sseEvent("status", { message: "Saving…" }));

                const finalUserMessage = authoritativeMessages[authoritativeMessages.length - 1];
                const updatedMessages: Message[] = sanitizeMessagesForPersistence([
                    ...authoritativeMessages,
                    { role: "assistant", content: assistantMessage },
                ]);
                const messageMeta = extractWorkspaceMessageMeta(updatedMessages);

                let finalWorkspaceId = workspaceId;

                const savedWorkspace = workspaceId
                    ? await db.workspace.update({
                        where: { id_userId: { id: workspaceId, userId } },
                        data: {
                            messages: updatedMessages as never,
                            firstPrompt: messageMeta.firstPrompt,
                            messageCount: messageMeta.messageCount,
                            version: { increment: 1 },
                            activeRequestId: requestId ?? null,
                            fileData: newFileData as never,
                        },
                        select: { id: true, version: true, title: true },
                    })
                    : await db.workspace.create({
                        data: {
                            userId,
                            title: aiTitle ?? finalUserMessage.content.slice(0, 80),
                            messages: updatedMessages as never,
                            firstPrompt: messageMeta.firstPrompt,
                            messageCount: messageMeta.messageCount,
                            activeRequestId: requestId ?? null,
                            fileData: newFileData as never,
                        },
                        select: { id: true, version: true, title: true },
                    });

                finalWorkspaceId = savedWorkspace.id;
                const savedVersion = savedWorkspace.version ?? (existingWorkspace?.version ? existingWorkspace.version + 1 : 1);
                const [, snapshots] = await Promise.all([
                    syncWorkspaceMessages(finalWorkspaceId, updatedMessages, workspaceId ? priorMessageCount : 0),
                    createPrunedWorkspaceSnapshot({
                        workspaceId: finalWorkspaceId,
                        version: savedVersion,
                        source: "generate",
                        summary: assistantMessage,
                        title: savedWorkspace.title ?? finalTitle,
                        fileData: newFileData,
                    }),
                ]);
                creditCommitted = true;

                // Re-fetch updated credit balance
                const updatedUser = await db.user.findUnique({
                    where: { id: userId },
                    select: { credits: true },
                }).catch(() => null);

                try {
                    revalidatePath("/projects");
                } catch {
                    // Safe swallow in streaming context
                }

                // Emit final result done event
                enqueue(
                    sseEvent("done", {
                        workspaceId: finalWorkspaceId,
                        version: savedVersion,
                        snapshots,
                        assistantMessage,
                        fileData: newFileData,
                        creditsRemaining: updatedUser?.credits ?? Math.max(0, user.credits - CREDIT_COST_PER_GENERATION),
                    })
                );
            } catch (err: unknown) {
                if (req.signal.aborted) {
                    console.info("[gen-ai-code] Request aborted by client; skipping save and refunding credit.");
                    return;
                }
                console.error("[gen-ai-code] stream error:", err);

                const errorMessage = formatUserFacingGeminiError(err);

                enqueue(
                    sseEvent("error", {
                        message: errorMessage,
                    })
                );
            } finally {
                if (!creditCommitted) {
                    await db.user.updateMany({
                        where: { id: userId, clerkId },
                        data: { credits: { increment: CREDIT_COST_PER_GENERATION } },
                    }).catch((refundErr) => {
                        console.error("[gen-ai-code] Credit refund failed:", refundErr);
                    });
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
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "X-Content-Type-Options": "nosniff",
        },
    });
}


export const runtime = "nodejs";
export const maxDuration = 300; // Vercel Fluid : 300 sec(5 min) timeout for long generations
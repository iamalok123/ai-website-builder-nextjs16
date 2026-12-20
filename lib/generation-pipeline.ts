import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { CREDIT_COST_PER_GENERATION } from "@/lib/constants";
import type { AgentProcessData, FileData, Message, WorkspaceSnapshotSummary } from "@/types/workspace";
import { validateDependencies } from "@/lib/npm-validator";
import {
    applyFileChanges,
    ensureStandardFiles,
    isEmergencyFallbackAppStub,
    normalizeFilePaths,
    parseLlmJson,
    validateProjectSyntax,
    type FileSyntaxError,
} from "@/lib/ai-json-parser";
import { buildSyntaxRepairPrompt, DIAGNOSTIC_FIX_SYSTEM_PROMPT } from "@/lib/ai-prompts";
import { detectWorkspaceStack } from "@/lib/workspace-paths";
import type { DesignSpec } from "@/lib/design-architect";
import { validateAndHydrateDesignFiles } from "@/lib/design-validator";
import { generateGeminiContentWithFallback, type GeminiModelsClient } from "@/lib/gemini-client";
import {
    extractWorkspaceMessageMeta,
    sanitizeMessagesForPersistence,
} from "@/lib/message-sanitizer";
import {
    createPrunedWorkspaceSnapshot,
    syncWorkspaceMessages,
} from "@/lib/workspace-persistence";

/**
 * Validates newly added dependencies inside a modified `/package.json`, preserving
 * previously approved packages and stripping hallucinated package names before saving.
 */
export async function validateAndSyncPackageJsonDeps(
    mergedFiles: Record<string, { code: string }>,
    previousDeps: Record<string, string>,
    onStatus?: (message: string) => void
): Promise<Record<string, string>> {
    const mergedDeps: Record<string, string> = { ...previousDeps };
    const rawPkg = mergedFiles["/package.json"]?.code;
    if (!rawPkg) return mergedDeps;

    try {
        const pkgParsed = JSON.parse(rawPkg) as {
            dependencies?: Record<string, string>;
        };
        if (!pkgParsed.dependencies || typeof pkgParsed.dependencies !== "object") {
            return mergedDeps;
        }

        const newlyAddedDeps: Record<string, string> = {};
        for (const [pkg, ver] of Object.entries(pkgParsed.dependencies)) {
            if (!(pkg in previousDeps) && typeof ver === "string") {
                newlyAddedDeps[pkg] = ver;
            }
        }

        let validatedNewDeps: Record<string, string> = {};
        if (Object.keys(newlyAddedDeps).length > 0) {
            onStatus?.("Validating packages…");
            validatedNewDeps = await validateDependencies(newlyAddedDeps);
        }

        const sanitizedPkgDeps: Record<string, string> = {};
        let strippedInvalid = false;
        for (const [pkg, ver] of Object.entries(pkgParsed.dependencies)) {
            if (pkg in previousDeps) {
                sanitizedPkgDeps[pkg] = ver;
                mergedDeps[pkg] = ver;
            } else if (pkg in validatedNewDeps) {
                sanitizedPkgDeps[pkg] = validatedNewDeps[pkg];
                mergedDeps[pkg] = validatedNewDeps[pkg];
            } else {
                strippedInvalid = true;
            }
        }

        if (strippedInvalid) {
            pkgParsed.dependencies = sanitizedPkgDeps;
            mergedFiles["/package.json"] = {
                code: JSON.stringify(pkgParsed, null, 2),
            };
        }
    } catch {
        // Malformed JSON is caught immediately afterwards by validateProjectSyntax
    }

    return mergedDeps;
}

export interface VerifyHealOptions {
    aiModels: GeminiModelsClient;
    preferredModel: string;
    files: Record<string, { code: string }>;
    dependencies: Record<string, string>;
    title: string;
    designSpec?: DesignSpec | null;
    designGuidance?: string;
    userPrompt?: string;
    requireCompleteApp?: boolean;
    externalSignal?: AbortSignal;
    contextLabel: string;
    onStatus?: (message: string) => void;
    onRepairedFile?: (path: string, code: string) => void;
}

/**
 * Ensures standard scaffold files, validates syntax & cross-file relative imports via Babel AST,
 * and triggers bounded targeted Gemini repair when actual errors or a missing/stubbed `/src/App.jsx` are detected.
 */
export async function verifyAndSelfHealWorkspaceFiles(options: VerifyHealOptions): Promise<{
    files: Record<string, { code: string }>;
    dependencies: Record<string, string>;
    syntaxErrors: FileSyntaxError[];
    hasCriticalRootStub: boolean;
}> {
    const {
        aiModels,
        preferredModel,
        files,
        dependencies,
        title,
        designSpec,
        designGuidance,
        userPrompt,
        requireCompleteApp = false,
        externalSignal,
        contextLabel,
        onStatus,
        onRepairedFile,
    } = options;

    const normalizedInput = normalizeFilePaths(files);
    const isPython = detectWorkspaceStack(normalizedInput) === "python";
    const incomingAppCode = normalizedInput["/src/App.jsx"]?.code;
    const missingRootBeforeEnsure =
        !isPython &&
        (!incomingAppCode?.trim() ||
            (requireCompleteApp && isEmergencyFallbackAppStub(incomingAppCode)));

    const ensured = ensureStandardFiles(files, dependencies, title);
    let fullFiles = validateAndHydrateDesignFiles(ensured.files, designSpec);
    let fullDeps = { ...ensured.dependencies };
    if (fullFiles["/package.json"]) {
        try {
            const pkg = JSON.parse(fullFiles["/package.json"].code) as {
                dependencies?: Record<string, string>;
            };
            if (pkg.dependencies && typeof pkg.dependencies === "object") {
                fullDeps = { ...fullDeps, ...pkg.dependencies };
            }
        } catch {
            // Invalid JSON handled by validateProjectSyntax right below
        }
    }

    if (onRepairedFile) {
        for (const [hydratedPath, hydratedFile] of Object.entries(fullFiles)) {
            if (ensured.files[hydratedPath]?.code !== hydratedFile.code) {
                onRepairedFile(hydratedPath, hydratedFile.code);
            }
        }
    }

    onStatus?.("Verifying build integrity…");
    let syntaxErrors = validateProjectSyntax(fullFiles);
    if (missingRootBeforeEnsure) {
        syntaxErrors = [
            {
                path: "/src/App.jsx",
                message:
                    "CRITICAL: /src/App.jsx was missing or stubbed. Generate the complete, interactive React 19 UI in /src/App.jsx (and any imported components) using existing design tokens and sibling files.",
            },
            ...syntaxErrors.filter((e) => e.path !== "/src/App.jsx"),
        ];
    }

    let healAttempts = 0;
    const maxHealAttempts = Number(process.env.GEMINI_MAX_HEAL_ATTEMPTS) || 1;

    const healStartedAt = Date.now();
    const maxHealBudgetMs = 90_000;

    while (syntaxErrors.length > 0 && healAttempts < maxHealAttempts) {
        if (externalSignal?.aborted) break;
        if (Date.now() - healStartedAt >= maxHealBudgetMs) {
            console.warn(`[${contextLabel}] Self-healing budget exhausted after ${healAttempts} attempt(s).`);
            break;
        }
        healAttempts++;
        onStatus?.(
            missingRootBeforeEnsure
                ? "Recovering application interface…"
                : `Auto-repairing syntax (${syntaxErrors.length} file${syntaxErrors.length > 1 ? "s" : ""})…`
        );

        try {
            const includeSiblingContext =
                missingRootBeforeEnsure || syntaxErrors.some((e) => e.path === "/src/App.jsx");
            const repairPrompt = buildSyntaxRepairPrompt(syntaxErrors, fullFiles, {
                userPrompt,
                designGuidance,
                includeSiblingContext,
            });
            const repairResult = await generateGeminiContentWithFallback({
                client: aiModels,
                preferredModel,
                contents: [{ role: "user", parts: [{ text: repairPrompt }] }],
                config: {
                    systemInstruction: DIAGNOSTIC_FIX_SYSTEM_PROMPT,
                    temperature: 0.15,
                    maxOutputTokens: 65536,
                    responseMimeType: "application/json",
                },
                externalSignal,
            });

            const repairRaw = repairResult.text || "";
            if (!repairRaw.trim()) break;

            const repairedParsed = parseLlmJson(repairRaw);
            if (!repairedParsed.files || Object.keys(repairedParsed.files).length === 0) {
                break;
            }

            const reapplied = applyFileChanges(fullFiles, repairedParsed.files);
            const reEnsured = ensureStandardFiles(reapplied, fullDeps, title);
            fullFiles = validateAndHydrateDesignFiles(reEnsured.files, designSpec);
            fullDeps = reEnsured.dependencies;

            for (const [repairedPath, repairedObj] of Object.entries(repairedParsed.files)) {
                const code = fullFiles[repairedPath]?.code ?? repairedObj?.code;
                if (typeof code === "string") {
                    onRepairedFile?.(repairedPath, code);
                }
            }

            syntaxErrors = validateProjectSyntax(fullFiles);
            if (!isPython && isEmergencyFallbackAppStub(fullFiles["/src/App.jsx"]?.code)) {
                syntaxErrors = [
                    {
                        path: "/src/App.jsx",
                        message: "CRITICAL: /src/App.jsx is still an empty fallback stub.",
                    },
                    ...syntaxErrors.filter((e) => e.path !== "/src/App.jsx"),
                ];
            }
        } catch (healErr) {
            console.warn(`[${contextLabel}] Self-healing pass ${healAttempts} failed:`, healErr);
            break;
        }
    }

    const hasCriticalRootStub =
        !isPython && isEmergencyFallbackAppStub(fullFiles["/src/App.jsx"]?.code);

    if (syntaxErrors.length > 0) {
        console.warn(
            `[${contextLabel}] Residual syntax issues after verification:`,
            syntaxErrors.map((e) => e.path)
        );
    }

    return {
        files: fullFiles,
        dependencies: fullDeps,
        syntaxErrors,
        hasCriticalRootStub,
    };
}

export interface CommitWorkspaceTurnOptions {
    workspaceId?: string | null;
    userId: string;
    existingVersion?: number;
    priorMessageCount: number;
    authoritativeMessages: Message[];
    assistantMessage: string;
    assistantAgentProcess?: AgentProcessData;
    newFileData: FileData;
    title: string;
    source: "generate" | "improve";
    requestId?: string | null;
    fallbackCredits: number;
}

/**
 * Atomically persists sanitized chat messages, updated codebase, workspace version increment,
 * normalized message records, and a compressed rollback snapshot, then returns summary state.
 */
export async function commitWorkspaceTurn(options: CommitWorkspaceTurnOptions): Promise<{
    workspaceId: string;
    version: number;
    snapshots: WorkspaceSnapshotSummary[];
    creditsRemaining: number;
}> {
    const {
        workspaceId,
        userId,
        existingVersion,
        priorMessageCount,
        authoritativeMessages,
        assistantMessage,
        assistantAgentProcess,
        newFileData,
        title,
        source,
        requestId,
        fallbackCredits,
    } = options;

    const finalUserMessage = authoritativeMessages[authoritativeMessages.length - 1];
    const updatedMessages: Message[] = sanitizeMessagesForPersistence([
        ...authoritativeMessages,
        {
            role: "assistant",
            content: assistantMessage,
            ...(assistantAgentProcess ? { agentProcess: assistantAgentProcess } : {}),
        },
    ]);
    const messageMeta = extractWorkspaceMessageMeta(updatedMessages);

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
                  title: title || finalUserMessage?.content?.slice(0, 80) || "Zephyre App",
                  messages: updatedMessages as never,
                  firstPrompt: messageMeta.firstPrompt,
                  messageCount: messageMeta.messageCount,
                  activeRequestId: requestId ?? null,
                  fileData: newFileData as never,
              },
              select: { id: true, version: true, title: true },
          });

    const finalWorkspaceId = savedWorkspace.id;
    const savedVersion =
        savedWorkspace.version ?? (existingVersion ? existingVersion + 1 : 1);

    // Run secondary writes sequentially to avoid starving the Prisma connection pool.
    // Once the primary workspace row is committed above, log secondary errors without
    // throwing so the caller does not mistakenly refund a credit for saved work.
    try {
        await syncWorkspaceMessages(
            finalWorkspaceId,
            updatedMessages,
            workspaceId ? priorMessageCount : 0
        );
    } catch (syncErr) {
        console.error("[commitWorkspaceTurn] syncWorkspaceMessages failed after workspace commit:", syncErr);
    }

    let snapshots: WorkspaceSnapshotSummary[] = [];
    try {
        snapshots = await createPrunedWorkspaceSnapshot({
            workspaceId: finalWorkspaceId,
            version: savedVersion,
            source,
            summary: assistantMessage,
            title: savedWorkspace.title ?? title,
            fileData: newFileData,
        });
    } catch (snapErr) {
        console.error("[commitWorkspaceTurn] createPrunedWorkspaceSnapshot failed after workspace commit:", snapErr);
    }

    const updatedUser = await db.user
        .findUnique({
            where: { id: userId },
            select: { credits: true },
        })
        .catch(() => null);

    try {
        revalidatePath("/projects");
    } catch {
        // Safe swallow in streaming context
    }

    return {
        workspaceId: finalWorkspaceId,
        version: savedVersion,
        snapshots,
        creditsRemaining:
            updatedUser?.credits ?? Math.max(0, fallbackCredits - CREDIT_COST_PER_GENERATION),
    };
}

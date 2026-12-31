import { revalidatePath } from "next/cache";
import { storable } from "@/lib/storable";
import { db } from "@/lib/prisma";
import { captureReservation } from "@/lib/credits/reservations";
import type { Plan } from "@/lib/plans/catalog";
import { PLAN_LIMITS } from "@/lib/plans/entitlements";
import type { AgentProcessData, FileData, Message, WorkspaceSnapshotSummary } from "@/types/workspace";
import { BUILTIN_SAFE_PACKAGES, validateDependencies } from "@/lib/npm-validator";
import { collectBareImports, runAutofixers, type AutofixChange } from "@/lib/autofix";
import { findUndeclaredNames } from "@/lib/missing-imports";
import { formatPhotosForPrompt } from "@/lib/photo-library";
import { findMissingSeedData, seedRepairContext } from "@/lib/seed-check";
import { ensureStarterKitFiles, STARTER_KIT_DEPENDENCIES } from "@/lib/starter-kit";
import { restoreStarterKitFiles } from "@/lib/kit-enforcer";
import { parseTaggedOutput } from "@/lib/llm-protocol";
import { buildRepairPromptV2, REPAIR_SYSTEM_PROMPT_V2, type RepairIssue } from "@/lib/prompts-v2";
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
    keepCurrentVersion,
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
    /** "tags" repairs with the tagged protocol on a light model; "json" keeps the legacy path. */
    protocol?: "tags" | "json";
    /** Model for routine repairs (defaults to preferredModel). A missing App always uses preferredModel. */
    repairModel?: string;
    /** True when this turn created the app, so the whole starter kit is added. */
    isNewApp?: boolean;
    /** Problems found before verification (e.g. SEARCH blocks that did not apply). */
    extraIssues?: RepairIssue[];
    onAutofix?: (changes: AutofixChange[]) => void;
}

/**
 * Finds packages imported by the code that are neither installed nor declared,
 * checks them against the npm registry, and returns the ones that exist.
 */
export async function inferMissingDependencies(
    files: Record<string, { code: string }>,
    declared: Record<string, string>
): Promise<Record<string, string>> {
    const missing: Record<string, string> = {};
    for (const pkg of collectBareImports(files)) {
        if (pkg in declared || BUILTIN_SAFE_PACKAGES.has(pkg) || pkg in STARTER_KIT_DEPENDENCIES) continue;
        missing[pkg] = "latest";
    }
    if (Object.keys(missing).length === 0) return {};
    return validateDependencies(missing);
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
        protocol = "json",
        repairModel,
        isNewApp = false,
        extraIssues = [],
        onAutofix,
    } = options;

    const normalizedInput = normalizeFilePaths(files);
    const isPython = detectWorkspaceStack(normalizedInput) === "python";
    const incomingAppCode = normalizedInput["/src/App.jsx"]?.code;
    const missingRootBeforeEnsure =
        !isPython &&
        (!incomingAppCode?.trim() ||
            (requireCompleteApp && isEmergencyFallbackAppStub(incomingAppCode)));

    // On a new app, swap model-written copies of kit files back to the kit where provably compatible.
    const restoredKit = !isPython && isNewApp ? restoreStarterKitFiles(normalizedInput) : null;
    if (restoredKit && restoredKit.restored.length > 0) {
        console.info(`[${contextLabel}] Restored starter-kit files: ${restoredKit.restored.join(", ")}`);
    }
    const kitInput = restoredKit ? restoredKit.files : files;
    const withKit = isPython ? { files, added: [] as string[] } : ensureStarterKitFiles(kitInput, { isNewApp });
    const kitDeps: Record<string, string> = {};
    if (withKit.added.length > 0 || isNewApp) {
        for (const [pkg, ver] of Object.entries(STARTER_KIT_DEPENDENCIES)) {
            if (!(pkg in dependencies)) kitDeps[pkg] = ver;
        }
    }
    const ensured = ensureStandardFiles(withKit.files, { ...kitDeps, ...dependencies }, title);
    let fullFiles = validateAndHydrateDesignFiles(ensured.files, designSpec);
    const autofixed = isPython ? { files: fullFiles, changes: [] as AutofixChange[] } : runAutofixers(fullFiles);
    fullFiles = autofixed.files;
    if (autofixed.changes.length > 0) {
        onAutofix?.(autofixed.changes);
    }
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
    for (const issue of extraIssues) {
        syntaxErrors.push({ path: issue.path, message: issue.message, line: issue.line });
    }
    if (!isPython) {
        for (const [path, file] of Object.entries(fullFiles)) {
            if (!/^\/src\/.*\.(jsx|tsx)$/.test(path)) continue;
            const names = findUndeclaredNames(file.code);
            if (names.length === 0) continue;
            syntaxErrors.push({
                path,
                message: `${names.map((name) => `<${name}>`).join(", ")} is used but never imported or defined, which crashes the app. Define it in this file or remove it.`,
            });
        }
    }
    const seedIssues = isNewApp && !isPython && !missingRootBeforeEnsure ? findMissingSeedData(fullFiles) : [];
    syntaxErrors.push(...seedIssues);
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
            const useTags = protocol === "tags" && !isPython;
            let repairPrompt: string;
            if (useTags) {
                repairPrompt = buildRepairPromptV2(syntaxErrors, fullFiles, userPrompt);
                if (missingRootBeforeEnsure && designGuidance) repairPrompt += `\n\n${designGuidance}`;
                if (seedIssues.length > 0) {
                    repairPrompt += `\n\n${[seedRepairContext(fullFiles), formatPhotosForPrompt(designSpec?.photoTopics ?? [])]
                        .filter(Boolean)
                        .join("\n\n")}`;
                }
            } else {
                const includeSiblingContext =
                    missingRootBeforeEnsure || syntaxErrors.some((e) => e.path === "/src/App.jsx");
                repairPrompt = buildSyntaxRepairPrompt(syntaxErrors, fullFiles, {
                    userPrompt,
                    designGuidance,
                    includeSiblingContext,
                });
            }
            const repairResult = await generateGeminiContentWithFallback({
                client: aiModels,
                // Rebuilding a missing App is real generation work; small fixes go to the light model.
                preferredModel: missingRootBeforeEnsure ? preferredModel : repairModel || preferredModel,
                contents: [{ role: "user", parts: [{ text: repairPrompt }] }],
                config: useTags
                    ? {
                          systemInstruction: REPAIR_SYSTEM_PROMPT_V2,
                          temperature: 0.15,
                          maxOutputTokens: 65536,
                      }
                    : {
                          systemInstruction: DIAGNOSTIC_FIX_SYSTEM_PROMPT,
                          temperature: 0.15,
                          maxOutputTokens: 65536,
                          responseMimeType: "application/json",
                      },
                externalSignal,
            });

            const repairRaw = repairResult.text || "";
            if (!repairRaw.trim()) break;

            const repairedParsed = useTags ? parseTaggedOutput(repairRaw) : parseLlmJson(repairRaw);
            if (!repairedParsed.files || Object.keys(repairedParsed.files).length === 0) {
                break;
            }

            const reapplied = applyFileChanges(fullFiles, repairedParsed.files);
            const reEnsured = ensureStandardFiles(reapplied, fullDeps, title);
            fullFiles = validateAndHydrateDesignFiles(reEnsured.files, designSpec);
            if (!isPython) {
                const refixed = runAutofixers(fullFiles);
                fullFiles = refixed.files;
                if (refixed.changes.length > 0) onAutofix?.(refixed.changes);
            }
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
    /** The credits taken for this run. They are spent in the same transaction as the save. */
    reservationId: string;
    plan: Plan;
    fallbackCredits: number;
}

/** The build took minutes, so a database that is away for a moment must not throw it away. */
const SAVE_RETRY_MS = [600, 3_000, 10_000];

async function saveWithRetries<T>(save: () => Promise<T>): Promise<T> {
    for (const wait of SAVE_RETRY_MS) {
        try {
            return await save();
        } catch (err) {
            // The project was deleted meanwhile. Trying again can't bring it back.
            if ((err as { code?: string })?.code === "P2025") throw err;
            console.warn(`[commitWorkspaceTurn] Save failed, trying again in ${wait} ms:`, err);
            await new Promise((resolve) => setTimeout(resolve, wait));
        }
    }
    return save();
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
        source,
        requestId,
        reservationId,
        plan,
        fallbackCredits,
    } = options;

    const newFileData = storable(options.newFileData);
    const title = storable(options.title);
    const finalUserMessage = authoritativeMessages[authoritativeMessages.length - 1];
    const updatedMessages: Message[] = storable(sanitizeMessagesForPersistence([
        ...authoritativeMessages,
        {
            role: "assistant",
            content: assistantMessage,
            ...(assistantAgentProcess ? { agentProcess: assistantAgentProcess } : {}),
        },
    ]));
    const messageMeta = storable(extractWorkspaceMessageMeta(updatedMessages));

    const sharedData = {
        messages: updatedMessages as never,
        firstPrompt: messageMeta.firstPrompt,
        messageCount: messageMeta.messageCount,
        activeRequestId: requestId ?? null,
        fileData: newFileData as never,
    };
    const workspaceSelect = { id: true, version: true, title: true } as const;

    // The project, its chat and the credits are saved together or not at all.
    const save = () =>
        db.$transaction(
            async (tx) => {
                await captureReservation(tx, reservationId);
                const saved = workspaceId
                    ? await tx.workspace.update({
                          where: { id_userId: { id: workspaceId, userId } },
                          data: { ...sharedData, version: { increment: 1 } },
                          select: workspaceSelect,
                      })
                    : await tx.workspace.create({
                          data: {
                              ...sharedData,
                              userId,
                              title: title || finalUserMessage?.content?.slice(0, 80) || "Zephyre App",
                          },
                          select: workspaceSelect,
                      });
                await syncWorkspaceMessages(saved.id, updatedMessages, workspaceId ? priorMessageCount : 0, tx);
                return saved;
            },
            { maxWait: 10_000, timeout: 20_000 }
        );
    if (workspaceId) await keepCurrentVersion(workspaceId, userId, PLAN_LIMITS[plan].versions);
    const savedWorkspace = await saveWithRetries(save);

    const finalWorkspaceId = savedWorkspace.id;
    const savedVersion =
        savedWorkspace.version ?? (existingVersion ? existingVersion + 1 : 1);

    // A missing restore point is not worth failing a saved run.
    let snapshots: WorkspaceSnapshotSummary[] = [];
    try {
        snapshots = await createPrunedWorkspaceSnapshot({
            workspaceId: finalWorkspaceId,
            version: savedVersion,
            source,
            summary: assistantMessage,
            title: savedWorkspace.title ?? title,
            fileData: newFileData,
            keep: PLAN_LIMITS[plan].versions,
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
            updatedUser?.credits ?? fallbackCredits,
    };
}

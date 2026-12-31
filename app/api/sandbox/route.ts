import { getIdentity } from "@/lib/auth/viewer";
import type { Identity } from "@/lib/auth/viewer";
import { emitInngestEvent } from "@/lib/inngest/client";
import { NextRequest, NextResponse } from "next/server";
import {
    createE2bSandbox,
    connectE2bSandbox,
    pauseExtraSandboxes,
    pauseE2bSandbox,
    killE2bSandbox,
    verifySandboxOwnership,
    writeFilesToSandbox,
    startSandboxApp,
    deleteSandboxFiles,
    readSandboxBackendError,
    prewarmSandboxBase,
    captureSandboxScreenshots,
    E2B_SANDBOX_TIMEOUT_MS,
    STANDARD_VITE_CONFIG,
    normalizeClientApiUrls,
    prepareBackendServerFiles,
    buildBackendSupervisorCommand,
    buildViteSupervisorCommand,
    buildPythonSupervisorCommand,
} from "@/lib/e2b";
import { buildSyncNpmInstallCommand, upgradeErrorBridge } from "@/lib/e2b-scripts";
import { db } from "@/lib/prisma";
import { parseJsonBodyWithSchema } from "@/lib/ai-request-schema";
import { withBodyRoom } from "@/lib/body-gate";
import { allowRequest, type RateRule } from "@/lib/rate-limit";
import { sanitizeSandboxPath } from "@/lib/security";
import { toSandboxRelativePath } from "@/lib/workspace-paths";
import type { FileData } from "@/types/workspace";
import { z } from "zod";

export const dynamic = "force-dynamic";

const MAX_SANDBOX_BODY_BYTES = 8 * 1024 * 1024;

const SandboxId = z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/).nullish();
const Files = z
    .record(z.string().max(300), z.object({ code: z.string().max(2_000_000).default("") }).passthrough())
    .refine((files) => Object.keys(files).length <= 300, { message: "Too many files" });

const SandboxRequestSchema = z.object({
    action: z.string().max(40).optional(),
    sandboxId: SandboxId,
    previousSandboxId: SandboxId,
    warmSandboxId: SandboxId,
    workspaceId: z.string().max(128).nullish(),
    fileData: z.object({ files: Files.nullish() }).passthrough().nullish(),
    changedFiles: Files.nullish(),
    deletedPaths: z.array(z.string().max(300)).max(300).nullish(),
});

const MINUTE = 60_000;
/** Per person. New previews use a paid-for allowance the whole site shares, so they are the tightest. */
const CREATE_LIMIT: RateRule[] = [{ max: 12, windowMs: MINUTE }, { max: 90, windowMs: 60 * MINUTE }];
const SCREENSHOT_LIMIT: RateRule[] = [{ max: 10, windowMs: MINUTE }];
const OTHER_LIMIT: RateRule[] = [{ max: 240, windowMs: MINUTE }];
/** Counted before the body is read, because reading it is the expensive part. */
const ANY_LIMIT: RateRule[] = [{ max: 270, windowMs: MINUTE }];

const tooManyRequests = () =>
    NextResponse.json({ error: "Too many preview requests. Wait a minute, then try again." }, { status: 429 });

/** The health check runs often. Tidying up once a minute is enough. */
const TIDY_LIMIT = [{ max: 1, windowMs: 60 * 1000 }];

function withinLimit(userId: string, action: string | undefined): boolean {
    if (action === "start" || action === "warm") return allowRequest(`sandbox-new:${userId}`, CREATE_LIMIT);
    if (action === "screenshot") return allowRequest(`sandbox-shot:${userId}`, SCREENSHOT_LIMIT);
    return allowRequest(`sandbox:${userId}`, OTHER_LIMIT);
}

async function ensureOwnedSandbox(
    sandboxId: string,
    owner: Identity,
    expiredMessage = "Sandbox is not running or has expired. Please re-boot."
): Promise<{ expired: boolean; errorResponse?: NextResponse }> {
    let access = await verifySandboxOwnership(sandboxId, owner);
    if (access === "forbidden") {
        // A preview from before December 2026 carries an older owner label. When it is the one saved
        // on the person's own project, start a fresh preview. The old one is never opened.
        const ownProject = await db.workspace.findFirst({
            where: { userId: owner.userId, sandboxId },
            select: { id: true },
        });
        if (ownProject) access = "not_found";
    }
    if (access === "forbidden") {
        return {
            expired: false,
            errorResponse: NextResponse.json(
                { error: "Forbidden: you do not own this sandbox" },
                { status: 403 }
            ),
        };
    }
    if (access === "not_found") {
        return {
            expired: true,
            errorResponse: NextResponse.json(
                { error: expiredMessage, code: "SANDBOX_EXPIRED" },
                { status: 404 }
            ),
        };
    }
    return { expired: false };
}

function applySandboxCookies(
    response: NextResponse,
    sandboxId: string,
    previewUrl: string,
    trafficAccessToken?: string
) {
    const cookieBase = {
        httpOnly: true,
        sameSite: "lax" as const,
        secure: process.env.NODE_ENV === "production",
        path: "/api/sandbox/proxy",
        maxAge: 3600,
    };

    try {
        const origin = new URL(previewUrl).origin;
        response.cookies.set(`zephyre_e2b_host_${sandboxId}`, origin, cookieBase);
    } catch {
        // Ignore malformed previewUrl when setting host helper cookie
    }

    if (trafficAccessToken) {
        response.cookies.set(`zephyre_e2b_${sandboxId}`, trafficAccessToken, cookieBase);
    }
}

export async function POST(req: NextRequest) {
    const identity = await getIdentity();
    const userId = identity?.userId;
    if (!identity || !userId) {
        return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    }

    if (!allowRequest(`sandbox-any:${userId}`, ANY_LIMIT)) return tooManyRequests();
    const read = await withBodyRoom(req, userId, () =>
        parseJsonBodyWithSchema(req, SandboxRequestSchema, MAX_SANDBOX_BODY_BYTES)
    );
    if (!read.ok) return read.response;
    const parsed = read.value;
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    if (!withinLimit(userId, body.action)) return tooManyRequests();

    try {
        const {
            action,
            sandboxId,
            previousSandboxId,
            warmSandboxId,
            workspaceId,
            fileData,
            changedFiles,
            deletedPaths,
        } = body as {
            action: "start" | "warm" | "sync" | "stop" | "pause" | "health" | "ping" | "screenshot";
            sandboxId?: string;
            previousSandboxId?: string;
            warmSandboxId?: string;
            workspaceId?: string;
            fileData?: FileData;
            changedFiles?: Record<string, { code: string }>;
            deletedPaths?: string[];
        };

        if (action === "warm") {
            let ownedWorkspace: { id: string; sandboxId: string | null } | null = null;
            if (workspaceId) {
                ownedWorkspace = await db.workspace.findFirst({
                    where: {
                        id: workspaceId,
                        userId,
                    },
                    select: { id: true, sandboxId: true },
                });
                if (!ownedWorkspace) {
                    return NextResponse.json(
                        { error: "Forbidden: workspace not found or access denied" },
                        { status: 403 }
                    );
                }
            }

            const oldId = previousSandboxId || sandboxId;
            if (oldId) {
                const access = await ensureOwnedSandbox(oldId, identity);
                if (!access.expired && access.errorResponse) {
                    return access.errorResponse;
                }
                if (!access.expired) {
                    await killE2bSandbox(oldId).catch(() => {});
                }
            }

            if (ownedWorkspace?.sandboxId && ownedWorkspace.sandboxId !== oldId) {
                await killE2bSandbox(ownedWorkspace.sandboxId).catch(() => {});
            }

            const sandbox = await createE2bSandbox(E2B_SANDBOX_TIMEOUT_MS, userId);
            await prewarmSandboxBase?.(sandbox).catch((err) => {
                console.warn("[E2B Sandbox Warm] Pre-warm notice:", err);
            });

            if (ownedWorkspace) {
                await Promise.resolve(
                    db.workspace.update({
                        where: { id: ownedWorkspace.id },
                        data: { sandboxId: sandbox.sandboxId },
                    })
                ).catch((err) =>
                    console.warn("[E2B Sandbox Warm] DB sandboxId save warning:", err)
                );
            }

            return NextResponse.json({
                success: true,
                sandboxId: sandbox.sandboxId,
                warmed: true,
            });
        }

        if (action === "start") {
            if (!fileData || !fileData.files || Object.keys(fileData.files).length === 0) {
                return NextResponse.json(
                    { error: "fileData with files is required to start sandbox" },
                    { status: 400 }
                );
            }

            let ownedWorkspace: { id: string; sandboxId: string | null } | null = null;
            if (workspaceId) {
                ownedWorkspace = await db.workspace.findFirst({
                    where: {
                        id: workspaceId,
                        userId,
                    },
                    select: { id: true, sandboxId: true },
                });
                if (!ownedWorkspace) {
                    return NextResponse.json(
                        { error: "Forbidden: workspace not found or access denied" },
                        { status: 403 }
                    );
                }
            }

            // Clean up previous sandbox only if owned by the requesting user and not being reused as warmSandboxId
            const oldId = previousSandboxId || sandboxId;
            if (oldId && oldId !== warmSandboxId) {
                const access = await ensureOwnedSandbox(oldId, identity);
                if (!access.expired && access.errorResponse) {
                    return access.errorResponse;
                }
                if (!access.expired) {
                    try {
                        await killE2bSandbox(oldId);
                    } catch {
                        // Silently proceed if prior sandbox already expired or was deleted
                    }
                }
            }

            // Also retire any stale workspace-persisted sandbox unless it is our pre-warmed sandbox
            if (
                ownedWorkspace?.sandboxId &&
                ownedWorkspace.sandboxId !== oldId &&
                ownedWorkspace.sandboxId !== warmSandboxId
            ) {
                try {
                    await killE2bSandbox(ownedWorkspace.sandboxId);
                } catch {
                    // Already gone
                }
            }

            // Reuse speculatively pre-warmed sandbox if healthy; fall back to fresh creation otherwise
            const timings: Record<string, number> = {};
            let stageStartedAt = Date.now();
            const lap = (name: string) => {
                const now = Date.now();
                timings[name] = now - stageStartedAt;
                stageStartedAt = now;
            };
            let reusedWarm = false;
            let sandbox;
            if (warmSandboxId) {
                const warmAccess = await ensureOwnedSandbox(warmSandboxId, identity);
                if (!warmAccess.expired && warmAccess.errorResponse) {
                    return warmAccess.errorResponse;
                }
                if (!warmAccess.expired) {
                    try {
                        sandbox = await connectE2bSandbox(warmSandboxId);
                        await sandbox.setTimeout(E2B_SANDBOX_TIMEOUT_MS).catch(() => {});
                        reusedWarm = true;
                    } catch {
                        sandbox = undefined;
                    }
                }
            }

            if (!sandbox) {
                sandbox = await createE2bSandbox(E2B_SANDBOX_TIMEOUT_MS, userId);
            }
            lap(reusedWarm ? "connect" : "create");

            // Write project files to the container filesystem
            const { stack, needsNpmInstall } = await writeFilesToSandbox(sandbox, fileData);
            lap("write");

            // Start dev server and get exposed public URL
            const { previewUrl, trafficAccessToken, isPublic } = await startSandboxApp(
                sandbox,
                stack,
                "/home/user/app",
                { needsNpmInstall }
            );
            lap("boot");
            emitInngestEvent({
                name: "zephyre/sandbox.started",
                data: {
                    userId,
                    workspaceId: ownedWorkspace?.id ?? null,
                    sandboxId: sandbox.sandboxId,
                    reusedWarm,
                    needsNpmInstall,
                    stack,
                    timings,
                },
            });
            console.info(
                `[E2B Sandbox Start] ${sandbox.sandboxId} ready ${JSON.stringify({ ...timings, reusedWarm, needsNpmInstall, stack })}`
            );

            if (ownedWorkspace) {
                await Promise.resolve(
                    db.workspace.update({
                        where: { id: ownedWorkspace.id },
                        data: { sandboxId: sandbox.sandboxId },
                    })
                ).catch((err) =>
                    console.warn("[E2B Sandbox Start] DB sandboxId save warning:", err)
                );
            }

            const proxyUrl = !isPublic ? `/api/sandbox/proxy/${sandbox.sandboxId}/` : undefined;
            const response = NextResponse.json({
                success: true,
                sandboxId: sandbox.sandboxId,
                previewUrl,
                proxyUrl,
                isPublic,
                stack,
                timings,
                reusedWarm,
            });

            applySandboxCookies(
                response,
                sandbox.sandboxId,
                previewUrl,
                !isPublic ? trafficAccessToken : undefined
            );

            return response;
        }

        if (action === "sync") {
            if (!sandboxId) {
                return NextResponse.json({ error: "sandboxId is required to sync" }, { status: 400 });
            }

            const filesToSync = changedFiles || fileData?.files;
            const pathsToDelete = Array.isArray(deletedPaths) ? deletedPaths.filter(Boolean) : [];
            const hasFiles = Boolean(filesToSync && Object.keys(filesToSync).length > 0);
            const hasDeletes = pathsToDelete.length > 0;
            if (!hasFiles && !hasDeletes) {
                return NextResponse.json({ success: true, message: "Nothing to sync" });
            }

            const ownership = await ensureOwnedSandbox(sandboxId, identity);
            if (ownership.errorResponse) {
                if (ownership.expired && workspaceId) {
                    await db.workspace
                        .updateMany({
                            where: { id: workspaceId, sandboxId, userId },
                            data: { sandboxId: null },
                        })
                        .catch(() => {});
                }
                return ownership.errorResponse;
            }

            let sandbox;
            try {
                sandbox = await connectE2bSandbox(sandboxId);
                // Extend sandbox timeout during active editing session
                await sandbox.setTimeout(E2B_SANDBOX_TIMEOUT_MS).catch(() => {});
            } catch (connErr: unknown) {
                console.warn(`[E2B Sandbox Sync] Sandbox ${sandboxId} could not be connected:`, connErr);
                if (workspaceId) {
                    await db.workspace
                        .updateMany({
                            where: { id: workspaceId, sandboxId, userId },
                            data: { sandboxId: null },
                        })
                        .catch(() => {});
                }
                return NextResponse.json(
                    {
                        error: "Sandbox is not running or has expired. Please re-boot.",
                        code: "SANDBOX_EXPIRED",
                    },
                    { status: 404 }
                );
            }

            const baseDir = "/home/user/app";
            const normalizedSync: Record<string, string> = {};
            let hasPackageJsonChange = false;
            let hasServerJsChange = false;
            let hasPythonChange = false;
            let hasRequirementsChange = false;
            let serverIsCjs = false;

            for (const [rawPath, fileObj] of Object.entries(filesToSync ?? {})) {
                const cleanPath = toSandboxRelativePath(rawPath);

                let codeToWrite = fileObj?.code ?? "";
                if (cleanPath.endsWith(".jsx") || cleanPath.endsWith(".tsx") || cleanPath.endsWith(".js") || cleanPath.endsWith(".ts")) {
                    codeToWrite = codeToWrite.replace(/\\\s*(\/?>)/g, " $1");
                    if (cleanPath.startsWith("src/")) {
                        codeToWrite = normalizeClientApiUrls(codeToWrite);
                    }
                }

                if (cleanPath === "index.html") {
                    codeToWrite = upgradeErrorBridge(codeToWrite);
                }

                if (cleanPath.startsWith("vite.config")) {
                    if (
                        !codeToWrite.includes("allowedHosts: true") ||
                        !codeToWrite.includes("usePolling") ||
                        !codeToWrite.includes("database.json") ||
                        !codeToWrite.includes("@tailwindcss/vite")
                    ) {
                        codeToWrite = STANDARD_VITE_CONFIG;
                    }
                }

                if (cleanPath === "server.js") {
                    hasServerJsChange = true;
                    const prepared = prepareBackendServerFiles(codeToWrite);
                    serverIsCjs = prepared.isCjs;
                    Object.assign(normalizedSync, prepared.files);
                } else {
                    if (cleanPath === "package.json") {
                        hasPackageJsonChange = true;
                    }
                    if (cleanPath.endsWith(".py")) {
                        hasPythonChange = true;
                    }
                    if (cleanPath === "requirements.txt") {
                        hasRequirementsChange = true;
                    }
                    normalizedSync[cleanPath] = codeToWrite;
                }
            }

            // Ensure parent directories exist before writing
            const dirsToCreate = new Set<string>();
            const safeSyncFiles: Record<string, string> = {};

            for (const [cleanPath, code] of Object.entries(normalizedSync)) {
                const safePath = sanitizeSandboxPath(cleanPath);
                if (!safePath) continue;
                safeSyncFiles[safePath] = code;

                const lastSlash = safePath.lastIndexOf("/");
                if (lastSlash !== -1) {
                    dirsToCreate.add(`${baseDir}/${safePath.slice(0, lastSlash)}`);
                }
            }

            if (dirsToCreate.size > 0) {
                const dirList = Array.from(dirsToCreate).map((d) => `"${d}"`).join(" ");
                await sandbox.commands.run(`mkdir -p ${dirList}`);
            }

            const promises = Object.entries(safeSyncFiles).map(([safePath, code]) =>
                sandbox.files.write(`${baseDir}/${safePath}`, code)
            );

            await Promise.all(promises);

            let deletedCount = 0;
            if (hasDeletes) {
                deletedCount = await deleteSandboxFiles(sandbox, pathsToDelete, baseDir);
            }

            if (hasPackageJsonChange) {
                await sandbox.commands
                    .run(buildSyncNpmInstallCommand(baseDir), { timeoutMs: 65_000 })
                    .catch((err) => console.warn("[E2B Sandbox Sync] npm install warning:", err));
            }

            if (hasServerJsChange) {
                const cleanupStaleCjs = serverIsCjs ? "" : `rm -f ${baseDir}/server.cjs; `;
                sandbox.commands.run(
                    `(fuser -k 3001/tcp 2>/dev/null || true); ${cleanupStaleCjs}${buildBackendSupervisorCommand(baseDir)}`,
                    { background: true }
                ).catch((err) => console.warn("[E2B Sandbox Sync] Backend restart warning:", err));
            }

            if (hasPythonChange || hasRequirementsChange) {
                const installPrefix = hasRequirementsChange
                    ? `cd ${baseDir} && (pip install -q -r requirements.txt > /tmp/pip-install.log 2>&1 || true) && `
                    : "";
                sandbox.commands.run(
                    `${installPrefix}${buildPythonSupervisorCommand(baseDir)}`,
                    { background: true }
                ).catch((err) => console.warn("[E2B Sandbox Sync] Python restart warning:", err));
            } else {
                // Self-heal: ensure port 3000 is listening; restart Python or Vite depending on sandbox stack
                sandbox.commands.run(
                    `if ! curl -s -f http://127.0.0.1:3000/ > /dev/null 2>&1; then
                        if [ -f ${baseDir}/main.py ] || [ -f ${baseDir}/app.py ]; then
                            ${buildPythonSupervisorCommand(baseDir)}
                        else
                            (fuser -k 3000/tcp 2>/dev/null || true);
                            touch /tmp/dev-server.log;
                            ${buildViteSupervisorCommand(baseDir)}
                        fi
                    fi`,
                    { background: true }
                ).catch(() => {});
            }

            return NextResponse.json({ success: true, syncedCount: promises.length, deletedCount });
        }

        // Opening a paused preview wakes it, so the limit is also kept here and not only at the start.
        if (sandboxId && (action === "health" || action === "ping") && allowRequest(`sandbox-tidy:${userId}`, TIDY_LIMIT)) {
            void pauseExtraSandboxes(userId, sandboxId);
        }

        if (action === "health" || action === "ping") {
            if (!sandboxId) {
                return NextResponse.json({ error: "sandboxId is required" }, { status: 400 });
            }

            const ownership = await ensureOwnedSandbox(
                sandboxId,
                identity,
                "Sandbox is not running or has expired."
            );
            if (ownership.errorResponse) {
                if (ownership.expired && workspaceId) {
                    await db.workspace
                        .updateMany({
                            where: { id: workspaceId, sandboxId, userId },
                            data: { sandboxId: null },
                        })
                        .catch(() => {});
                }
                return ownership.errorResponse;
            }

            let sandbox;
            try {
                sandbox = await connectE2bSandbox(sandboxId);
                // Extend sandbox lifetime
                await sandbox.setTimeout(E2B_SANDBOX_TIMEOUT_MS).catch(() => {});
            } catch {
                if (workspaceId) {
                    await db.workspace
                        .updateMany({
                            where: { id: workspaceId, sandboxId, userId },
                            data: { sandboxId: null },
                        })
                        .catch(() => {});
                }
                return NextResponse.json(
                    { error: "Sandbox is not running or has expired.", code: "SANDBOX_EXPIRED" },
                    { status: 404 }
                );
            }

            // Verify if Vite or Python is responding on port 3000; auto-restart if dead & check backend errors
            const baseDir = "/home/user/app";
            try {
                const checkRes = await sandbox.commands.run(
                    `if ! curl -s -f http://127.0.0.1:3000/ > /dev/null 2>&1; then
                        if [ -f ${baseDir}/main.py ] || [ -f ${baseDir}/app.py ]; then
                            ${buildPythonSupervisorCommand(baseDir)}
                        else
                            (fuser -k 3000/tcp 2>/dev/null || true);
                            touch /tmp/dev-server.log;
                            ${buildViteSupervisorCommand(baseDir)}
                        fi
                        echo "restarted";
                    else
                        echo "alive";
                    fi`
                );
                const host = sandbox.getHost(3000);
                const previewUrl = `https://${host}`;
                const trafficAccessToken = (
                    sandbox as unknown as { trafficAccessToken?: string }
                ).trafficAccessToken;
                const isPublic = !trafficAccessToken;
                const proxyUrl = !isPublic ? `/api/sandbox/proxy/${sandboxId}/` : undefined;
                const backendError = await readSandboxBackendError(sandbox, baseDir);

                const response = NextResponse.json({
                    success: true,
                    healthy: true,
                    previewUrl,
                    proxyUrl,
                    isPublic,
                    status: checkRes.stdout.trim(),
                    backendError,
                });

                applySandboxCookies(
                    response,
                    sandboxId,
                    previewUrl,
                    !isPublic ? trafficAccessToken : undefined
                );

                return response;
            } catch {
                return NextResponse.json({ success: true, healthy: false });
            }
        }

        if (action === "pause") {
            if (!sandboxId) {
                return NextResponse.json({ error: "sandboxId is required to pause" }, { status: 400 });
            }

            const ownership = await ensureOwnedSandbox(sandboxId, identity);
            if (!ownership.expired && ownership.errorResponse) {
                return ownership.errorResponse;
            }
            const paused = ownership.expired ? false : await pauseE2bSandbox(sandboxId);
            return NextResponse.json({ success: true, paused });
        }

        if (action === "screenshot") {
            if (!sandboxId) {
                return NextResponse.json({ error: "sandboxId is required for screenshot" }, { status: 400 });
            }

            const ownership = await ensureOwnedSandbox(sandboxId, identity);
            if (ownership.errorResponse) {
                return ownership.errorResponse;
            }

            const sandbox = await connectE2bSandbox(sandboxId);
            await sandbox.setTimeout(E2B_SANDBOX_TIMEOUT_MS).catch(() => {});
            const shot = await captureSandboxScreenshots(sandbox);
            return NextResponse.json({
                success: true,
                ...shot,
            });
        }

        if (action === "stop") {
            if (!sandboxId) {
                return NextResponse.json({ error: "sandboxId is required to stop" }, { status: 400 });
            }

            const ownership = await ensureOwnedSandbox(sandboxId, identity);
            if (!ownership.expired && ownership.errorResponse) {
                return ownership.errorResponse;
            }
            if (!ownership.expired) {
                await killE2bSandbox(sandboxId);
            }
            if (workspaceId) {
                await db.workspace
                    .updateMany({
                        where: { id: workspaceId, sandboxId, userId },
                        data: { sandboxId: null },
                    })
                    .catch(() => {});
            }
            return NextResponse.json({ success: true, stopped: true });
        }

        return NextResponse.json({ error: "Invalid action. Expected start, sync, stop, health, or screenshot" }, { status: 400 });
    } catch (error: unknown) {
        console.error("[E2B Sandbox API Error]:", error);
        // Output of the person's own app helps them fix it. Our own errors stay in the log.
        const appOutput = (error as { result?: { stderr?: string } })?.result?.stderr?.trim();
        return NextResponse.json(
            { error: appOutput?.slice(-2_000) || "The preview couldn't start. Please try again." },
            { status: 500 }
        );
    }
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sendClientTiming } from "@/lib/client-timing";
import type { FileData } from "@/types/workspace";
import type { ErrorInfo } from "@/lib/error-fixer";

function getSandboxStorageKey(workspaceId: string): string {
    return `zephyre_sandbox_${workspaceId}`;
}

function readSandboxSession(
    workspaceId: string | null | undefined
): { sandboxId: string; previewUrl: string } | null {
    if (!workspaceId || typeof window === "undefined") return null;
    try {
        const raw = sessionStorage.getItem(getSandboxStorageKey(workspaceId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { sandboxId?: unknown; previewUrl?: unknown };
        if (typeof parsed.sandboxId === "string" && typeof parsed.previewUrl === "string") {
            return { sandboxId: parsed.sandboxId, previewUrl: parsed.previewUrl };
        }
    } catch {
        // Ignore storage read errors in restricted iframes
    }
    return null;
}

function persistSandboxSession(
    workspaceId: string | null | undefined,
    sandboxId: string,
    previewUrl: string
): void {
    if (!workspaceId || typeof window === "undefined") return;
    try {
        sessionStorage.setItem(
            getSandboxStorageKey(workspaceId),
            JSON.stringify({ sandboxId, previewUrl })
        );
    } catch {
        // Ignore quota/storage errors
    }
}

function clearSandboxSession(workspaceId: string | null | undefined): void {
    if (!workspaceId || typeof window === "undefined") return;
    try {
        sessionStorage.removeItem(getSandboxStorageKey(workspaceId));
    } catch {
        // Ignore storage cleanup errors
    }
}

export function resolvePreviewUrl(payload: {
    sandboxId?: string;
    previewUrl?: string;
    proxyUrl?: string;
    isPublic?: boolean;
}): string {
    if (payload.isPublic === false) {
        if (payload.proxyUrl) return payload.proxyUrl;
        if (payload.sandboxId) return `/api/sandbox/proxy/${payload.sandboxId}/`;
        if (payload.previewUrl) {
            return `/api/sandbox/proxy?url=${encodeURIComponent(payload.previewUrl)}`;
        }
    }
    return payload.previewUrl || "";
}

interface UseSandboxOptions {
    workspaceId?: string | null;
    workspaceSandboxId?: string | null;
    fileData: FileData | null;
    isGenerating: boolean;
    isImproving: boolean;
    previewError: ErrorInfo | null;
}

export function useSandbox({
    workspaceId,
    workspaceSandboxId,
    fileData,
    isGenerating,
    isImproving,
    previewError,
}: UseSandboxOptions) {
    const [sandboxId, setSandboxId] = useState<string | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [isStartingSandbox, setIsStartingSandbox] = useState(false);
    const [sandboxError, setSandboxError] = useState<string | null>(null);
    const [backendError, setBackendError] = useState<string | null>(null);
    const [isIframeLoading, setIsIframeLoading] = useState(false);
    const [isSyncing, setIsSyncing] = useState(false);

    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const previewErrorRef = useRef<ErrorInfo | null>(previewError);
    const previewUrlRef = useRef<string | null>(previewUrl);
    const pendingFixSyncRef = useRef(false);
    const postFixReloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const fileDataRef = useRef(fileData);
    const sandboxIdRef = useRef<string | null>(sandboxId);
    const workspaceIdRef = useRef<string | null | undefined>(workspaceId);
    const workspaceSandboxIdRef = useRef<string | null | undefined>(workspaceSandboxId);
    const isStartingRef = useRef(false);
    const warmedSandboxIdRef = useRef<string | null>(null);
    const warmPromiseRef = useRef<Promise<string | null> | null>(null);
    const prevWasGeneratingRef = useRef(false);
    const prevFilesRef = useRef<Record<string, { code: string }>>({});
    const restoringSandboxRef = useRef(false);
    const attemptedRestoreKeyRef = useRef<string | null>(null);
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingDirtyFilesRef = useRef<Record<string, { code: string }>>({});
    const startSandboxRef = useRef<(data: FileData, prevId?: string | null) => Promise<void>>(
        () => Promise.resolve()
    );

    useEffect(() => {
        previewErrorRef.current = previewError;
    }, [previewError]);

    useEffect(() => {
        previewUrlRef.current = previewUrl;
    }, [previewUrl]);

    useEffect(() => {
        fileDataRef.current = fileData;
    }, [fileData]);

    useEffect(() => {
        sandboxIdRef.current = sandboxId;
    }, [sandboxId]);

    useEffect(() => {
        workspaceIdRef.current = workspaceId;
    }, [workspaceId]);

    useEffect(() => {
        workspaceSandboxIdRef.current = workspaceSandboxId;
    }, [workspaceSandboxId]);

    useEffect(() => {
        if (workspaceId && sandboxId && previewUrl) {
            persistSandboxSession(workspaceId, sandboxId, previewUrl);
        }
    }, [workspaceId, sandboxId, previewUrl]);

    useEffect(() => {
        return () => {
            if (postFixReloadTimerRef.current) {
                clearTimeout(postFixReloadTimerRef.current);
            }
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
            }
        };
    }, []);

    const clearPostFixReloadTimer = useCallback(() => {
        if (postFixReloadTimerRef.current) {
            clearTimeout(postFixReloadTimerRef.current);
            postFixReloadTimerRef.current = null;
        }
    }, []);

    const startSandbox = useCallback(async (data: FileData, previousId?: string | null) => {
        if (!data.files || Object.keys(data.files).length === 0) {
            setIsStartingSandbox(false);
            return;
        }
        if (isStartingRef.current) return;
        isStartingRef.current = true;
        pendingFixSyncRef.current = false;

        setIsStartingSandbox(true);
        setSandboxError(null);
        setBackendError(null);

        const startCalledAt = Date.now();
        try {
            let warmIdToReuse = warmedSandboxIdRef.current;
            if (!warmIdToReuse && warmPromiseRef.current) {
                warmIdToReuse = await warmPromiseRef.current.catch(() => null);
            }
            warmedSandboxIdRef.current = null;

            const prevOldId =
                previousId ||
                sandboxIdRef.current ||
                workspaceSandboxIdRef.current ||
                undefined;

            const res = await fetch("/api/sandbox", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "start",
                    workspaceId: workspaceIdRef.current || undefined,
                    fileData: data,
                    ...(warmIdToReuse ? { warmSandboxId: warmIdToReuse } : {}),
                    ...(prevOldId && prevOldId !== warmIdToReuse
                        ? { previousSandboxId: prevOldId }
                        : {}),
                }),
            });

            if (!res.ok) {
                let errorMsg = `Sandbox error (${res.status})`;
                try {
                    const errJson = await res.json();
                    errorMsg = errJson.error || errJson.message || errorMsg;
                } catch {
                    const text = await res.text().catch(() => "");
                    if (text) errorMsg = text.slice(0, 150);
                }
                throw new Error(errorMsg);
            }

            const result = await res.json();
            if (!result.success) {
                throw new Error(result.error || "Failed to boot cloud sandbox");
            }

            setSandboxId(result.sandboxId);
            const nextPreviewUrl = resolvePreviewUrl(result);
            setPreviewUrl(nextPreviewUrl);
            persistSandboxSession(workspaceIdRef.current, result.sandboxId, nextPreviewUrl);
            const serverTimings =
                result.timings && typeof result.timings === "object"
                    ? (result.timings as Record<string, number>)
                    : {};
            sendClientTiming(
                {
                    previewStartRoundtrip: Date.now() - startCalledAt,
                    ...Object.fromEntries(
                        Object.entries(serverTimings)
                            .filter(([, v]) => typeof v === "number")
                            .map(([k, v]) => [`sandbox_${k}`, v])
                    ),
                },
                { workspaceId: workspaceIdRef.current }
            );
        } catch (err: unknown) {
            console.error("[useSandbox] Failed to start E2B Sandbox:", err);
            const msg = err instanceof Error ? err.message : "Failed to start sandbox";
            setSandboxError(msg);
        } finally {
            isStartingRef.current = false;
            setIsStartingSandbox(false);
        }
    }, []);

    useEffect(() => {
        startSandboxRef.current = startSandbox;
    }, [startSandbox]);

    const sendFiles = useCallback(
        async (
            id: string,
            changedFiles: Record<string, { code: string }>,
            deletedPaths?: string[]
        ) => {
            try {
                const res = await fetch("/api/sandbox", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        action: "sync",
                        sandboxId: id,
                        workspaceId: workspaceIdRef.current || undefined,
                        changedFiles,
                        deletedPaths: deletedPaths && deletedPaths.length > 0 ? deletedPaths : undefined,
                    }),
                });
                if (!res.ok) {
                    if (res.status === 404 || res.status === 403) {
                        console.warn("[useSandbox] Sandbox expired or unreachable, resetting for re-boot...");
                        clearSandboxSession(workspaceIdRef.current);
                        setSandboxId(null);
                        setPreviewUrl(null);
                        return;
                    }
                    try {
                        const errData = await res.json();
                        if (errData?.code === "SANDBOX_EXPIRED") {
                            clearSandboxSession(workspaceIdRef.current);
                            setSandboxId(null);
                            setPreviewUrl(null);
                        }
                    } catch {
                        // Ignore non-JSON error body
                    }
                    return;
                }
                if (pendingFixSyncRef.current || previewErrorRef.current?.category === "compile") {
                    pendingFixSyncRef.current = false;
                    clearPostFixReloadTimer();
                    postFixReloadTimerRef.current = setTimeout(() => {
                        postFixReloadTimerRef.current = null;
                        const currentUrl = previewUrlRef.current;
                        if (iframeRef.current && currentUrl && previewErrorRef.current) {
                            const sep = currentUrl.includes("?") ? "&" : "?";
                            iframeRef.current.src = `${currentUrl}${sep}_fix=${Date.now()}`;
                        }
                    }, 1200);
                }
            } catch (err) {
                console.warn("[useSandbox] Failed to sync files to sandbox:", err);
            }
        },
        [clearPostFixReloadTimer]
    );

    // One after another, because an older set of files that arrives last would stay on screen.
    const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
    const syncSandboxFiles = useCallback(
        (...args: Parameters<typeof sendFiles>) => (syncQueueRef.current = syncQueueRef.current.then(() => sendFiles(...args))),
        [sendFiles]
    );

    // Speculatively pre-warm an E2B sandbox in parallel while initial AI generation streams
    useEffect(() => {
        const wasGenerating = prevWasGeneratingRef.current;
        prevWasGeneratingRef.current = isGenerating;

        const hasExistingSandbox = Boolean(
            sandboxIdRef.current ||
                workspaceSandboxIdRef.current ||
                readSandboxSession(workspaceIdRef.current)?.sandboxId
        );

        if (isGenerating && !wasGenerating && !hasExistingSandbox && !isStartingRef.current && !warmPromiseRef.current) {
            const promise = (async (): Promise<string | null> => {
                try {
                    const res = await fetch("/api/sandbox", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            action: "warm",
                            workspaceId: workspaceIdRef.current || undefined,
                        }),
                    });
                    if (!res.ok) return null;
                    const data = await res.json();
                    if (data?.success && typeof data.sandboxId === "string") {
                        warmedSandboxIdRef.current = data.sandboxId;
                        return data.sandboxId;
                    }
                } catch {
                    // Best-effort speculative warmup; start will still boot normally on completion
                }
                return null;
            })();
            warmPromiseRef.current = promise;
            promise.finally(() => {
                if (warmPromiseRef.current === promise) {
                    warmPromiseRef.current = null;
                }
            });
            return;
        }

        // If generation aborted or errored before producing files, dispose unused warmed sandbox immediately
        if (!isGenerating && wasGenerating && (!fileDataRef.current?.files || Object.keys(fileDataRef.current.files).length === 0)) {
            const pendingWarm = warmPromiseRef.current;
            const immediateId = warmedSandboxIdRef.current;
            warmedSandboxIdRef.current = null;
            if (immediateId) {
                fetch("/api/sandbox", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    keepalive: true,
                    body: JSON.stringify({
                        action: "stop",
                        sandboxId: immediateId,
                        workspaceId: workspaceIdRef.current || undefined,
                    }),
                }).catch(() => {});
            } else if (pendingWarm) {
                pendingWarm.then((resolvedId) => {
                    if (resolvedId && !fileDataRef.current?.files) {
                        fetch("/api/sandbox", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            keepalive: true,
                            body: JSON.stringify({
                                action: "stop",
                                sandboxId: resolvedId,
                                workspaceId: workspaceIdRef.current || undefined,
                            }),
                        }).catch(() => {});
                    }
                }).catch(() => {});
            }
        }
    }, [isGenerating]);

    // Clear stale manual edit debounce queue whenever AI generation or improve begins
    useEffect(() => {
        if (isGenerating || isImproving) {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
            pendingDirtyFilesRef.current = {};
            queueMicrotask(() => {
                setIsSyncing(false);
            });
        }
    }, [isGenerating, isImproving]);

    // Boot, restore (across same-browser sessionStorage or DB workspaceSandboxId), and diff-sync files
    useEffect(() => {
        if (
            isGenerating ||
            isImproving ||
            !fileData ||
            !fileData.files ||
            Object.keys(fileData.files).length === 0
        ) {
            return;
        }

        const currentFiles = fileData.files;
        if (!sandboxId) {
            // Once it runs, this is called again and sends what has changed since.
            if (restoringSandboxRef.current || isStartingRef.current) return;

            const cached = workspaceId ? readSandboxSession(workspaceId) : null;
            const candidateSandboxId = cached?.sandboxId || workspaceSandboxId || null;
            const restoreKey = workspaceId && candidateSandboxId ? `${workspaceId}:${candidateSandboxId}` : null;

            if (restoreKey && candidateSandboxId && attemptedRestoreKeyRef.current !== restoreKey) {
                attemptedRestoreKeyRef.current = restoreKey;
                restoringSandboxRef.current = true;
                setIsStartingSandbox(true);
                (async () => {
                    try {
                        const res = await fetch("/api/sandbox", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                action: "health",
                                sandboxId: candidateSandboxId,
                                workspaceId: workspaceId || undefined,
                            }),
                        });
                        if (res.ok) {
                            const healthData = await res.json();
                            if (healthData?.healthy !== false) {
                                await syncSandboxFiles(candidateSandboxId, currentFiles);
                                prevFilesRef.current = currentFiles;
                                setSandboxId(candidateSandboxId);
                                const resolvedUrl = resolvePreviewUrl({
                                    sandboxId: candidateSandboxId,
                                    previewUrl: healthData.previewUrl || cached?.previewUrl,
                                    proxyUrl: healthData.proxyUrl,
                                    isPublic: healthData.isPublic,
                                });
                                setPreviewUrl(resolvedUrl);
                                setBackendError(healthData.backendError || null);
                                return;
                            }
                        }
                    } catch {
                        // Fall through to creating a fresh sandbox
                    }
                    clearSandboxSession(workspaceId);
                    prevFilesRef.current = currentFiles;
                    await startSandbox(fileData);
                })().finally(() => {
                    restoringSandboxRef.current = false;
                    setIsStartingSandbox(false);
                });
                return;
            }

            prevFilesRef.current = currentFiles;
            setIsStartingSandbox(true);
            queueMicrotask(() => {
                startSandbox(fileData);
            });
            return;
        }

        const changedFiles: Record<string, { code: string }> = {};
        for (const [path, fileObj] of Object.entries(currentFiles)) {
            if (!prevFilesRef.current[path] || prevFilesRef.current[path].code !== fileObj?.code) {
                changedFiles[path] = fileObj;
            }
        }

        const deletedPaths: string[] = [];
        for (const prevPath of Object.keys(prevFilesRef.current)) {
            if (!Object.prototype.hasOwnProperty.call(currentFiles, prevPath)) {
                deletedPaths.push(prevPath);
            }
        }

        if (Object.keys(changedFiles).length > 0 || deletedPaths.length > 0) {
            prevFilesRef.current = currentFiles;
            // Typing that is still waiting to be sent must not land on top of these.
            for (const path of [...Object.keys(changedFiles), ...deletedPaths]) delete pendingDirtyFilesRef.current[path];
            queueMicrotask(() => {
                syncSandboxFiles(sandboxId, changedFiles, deletedPaths);
            });
        }
    }, [
        fileData,
        isGenerating,
        isImproving,
        sandboxId,
        workspaceId,
        workspaceSandboxId,
        startSandbox,
        syncSandboxFiles,
    ]);

    const lastHealthCheckAtRef = useRef(0);

    // Self-healing preview watchdog & backend crash log reporter
    // Intentionally avoids periodic keepalive pings so idle sandboxes auto-pause to $0 after timeout
    useEffect(() => {
        if (!sandboxId || !previewUrl || isGenerating || isImproving || isStartingSandbox) return;

        let isCancelled = false;
        const checkHealth = async () => {
            if (isCancelled) return;
            lastHealthCheckAtRef.current = Date.now();
            try {
                const res = await fetch("/api/sandbox", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        action: "health",
                        sandboxId,
                        workspaceId: workspaceIdRef.current || undefined,
                    }),
                });
                if (isCancelled) return;

                if (!res.ok) {
                    if (res.status === 404 || res.status === 403) {
                        console.warn("[useSandbox] Sandbox expired during health check, reviving...");
                        clearSandboxSession(workspaceIdRef.current);
                        if (fileDataRef.current) {
                            startSandboxRef.current(fileDataRef.current, null);
                        }
                    } else {
                        try {
                            const errData = await res.json();
                            if (errData?.code === "SANDBOX_EXPIRED" && fileDataRef.current) {
                                clearSandboxSession(workspaceIdRef.current);
                                startSandboxRef.current(fileDataRef.current, null);
                            }
                        } catch {
                            // Ignore non-JSON failure
                        }
                    }
                    return;
                }

                const data = await res.json();
                setBackendError(data.backendError || null);

                if (data.status === "restarted") {
                    console.info("[useSandbox] Dev server revived by supervisor, refreshing preview...");
                    if (iframeRef.current && previewUrl) {
                        const separator = previewUrl.includes("?") ? "&" : "?";
                        iframeRef.current.src = `${previewUrl}${separator}_t=${Date.now()}`;
                    }
                }
            } catch {
                // Keep quiet on transient poll failures
            }
        };

        const timer1 = setTimeout(checkHealth, 3000);
        const timer2 = setTimeout(checkHealth, 10000);
        const handleVisibilityChange = () => {
            if (
                typeof document !== "undefined" &&
                document.visibilityState === "visible" &&
                Date.now() - lastHealthCheckAtRef.current >= 60_000
            ) {
                checkHealth();
            }
        };
        document.addEventListener("visibilitychange", handleVisibilityChange);

        return () => {
            isCancelled = true;
            clearTimeout(timer1);
            clearTimeout(timer2);
            document.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, [sandboxId, previewUrl, isGenerating, isImproving, isStartingSandbox]);

    const scheduleManualSync = useCallback(
        (updatedFiles: Record<string, { code: string }>, targetKey: string, newCode: string) => {
            prevFilesRef.current = updatedFiles;
            pendingDirtyFilesRef.current[targetKey] = { code: newCode };

            setIsSyncing(true);
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
            }

            if (sandboxId) {
                debounceTimerRef.current = setTimeout(async () => {
                    const dirty = { ...pendingDirtyFilesRef.current };
                    pendingDirtyFilesRef.current = {};
                    try {
                        if (Object.keys(dirty).length > 0) {
                            await syncSandboxFiles(sandboxId, dirty);
                        }
                    } finally {
                        setIsSyncing(false);
                    }
                }, 300);
            } else {
                setIsSyncing(false);
            }
        },
        [sandboxId, syncSandboxFiles]
    );

    const flushPendingSync = useCallback(() => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
        setIsSyncing(false);
        const dirty = pendingDirtyFilesRef.current;
        if (sandboxId && Object.keys(dirty).length > 0) {
            pendingDirtyFilesRef.current = {};
            syncSandboxFiles(sandboxId, dirty);
        }
    }, [sandboxId, syncSandboxFiles]);

    const markFixPending = useCallback((pending: boolean) => {
        pendingFixSyncRef.current = pending;
    }, []);

    const clearErrors = useCallback(() => {
        setSandboxError(null);
        setBackendError(null);
    }, []);

    return {
        sandboxId,
        previewUrl,
        isStartingSandbox,
        sandboxError,
        backendError,
        isIframeLoading,
        setIsIframeLoading,
        isSyncing,
        iframeRef,
        startSandbox,
        scheduleManualSync,
        flushPendingSync,
        clearPostFixReloadTimer,
        markFixPending,
        clearErrors,
    };
}

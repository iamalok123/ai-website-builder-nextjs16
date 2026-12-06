"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FileData } from "@/types/workspace";

export interface RevealQueueItem {
    path: string;
    fullCode: string;
    cursor: number;
}

const FRAME_INTERVAL_MS = 32;
const BASE_CHARS_PER_TICK = 120;
const MAX_LINE_SCAN_AHEAD = 140;

/**
 * Finds the start index of the first changed line between previous and next file
 * versions so follow-up edits and Pro Improve patches preserve unchanged lines and
 * stream right from the modified block forward.
 */
export function computeDiffStartIndex(prevCode: string, nextCode: string): number {
    if (!prevCode) return 0;
    if (prevCode === nextCode) return nextCode.length;

    const minLen = Math.min(prevCode.length, nextCode.length);
    let diffIdx = 0;
    while (diffIdx < minLen && prevCode.charCodeAt(diffIdx) === nextCode.charCodeAt(diffIdx)) {
        diffIdx++;
    }

    if (diffIdx === 0) return 0;
    const lineStart = nextCode.lastIndexOf("\n", diffIdx - 1);
    return lineStart === -1 ? 0 : lineStart + 1;
}

/**
 * Computes an adaptive visual cursor advance per animation tick, snapping to line
 * endings when nearby and accelerating cleanly when multiple files are queued or
 * generation has already finalized.
 */
export function computeNextRevealCursor(
    fullCode: string,
    currentCursor: number,
    options: { queueLength: number; isFinalized: boolean }
): number {
    const total = fullCode.length;
    if (currentCursor >= total) return total;

    const remaining = total - currentCursor;
    let multiplier = 1;
    if (options.isFinalized) {
        multiplier = options.queueLength > 2 ? 4 : 2.5;
    } else if (options.queueLength > 2) {
        multiplier = 2;
    }

    const baseTarget = Math.round(BASE_CHARS_PER_TICK * multiplier);
    const minCatchUpStep = options.isFinalized ? Math.ceil(remaining / 16) : 0;
    const targetAdvance = Math.max(baseTarget, minCatchUpStep);

    let nextCursor = Math.min(total, currentCursor + targetAdvance);
    if (nextCursor < total) {
        // Prefer crisp line boundaries so syntax highlighting doesn't flicker mid-token
        const newlineIdx = fullCode.indexOf("\n", nextCursor);
        if (newlineIdx !== -1 && newlineIdx - nextCursor <= MAX_LINE_SCAN_AHEAD) {
            nextCursor = newlineIdx + 1;
        }
    }

    return nextCursor;
}

function cloneFilesMap(
    files?: Record<string, { code: string }> | null
): Record<string, { code: string }> {
    const out: Record<string, { code: string }> = {};
    if (!files) return out;
    for (const [k, v] of Object.entries(files)) {
        if (v && typeof v.code === "string") {
            out[k] = { code: v.code };
        }
    }
    return out;
}

export function useStreamingFileReveal(initialFileData: FileData | null) {
    const [authoritativeFileData, setAuthoritativeFileData] = useState<FileData | null>(
        initialFileData
    );
    const [visualFileData, setVisualFileData] = useState<FileData | null>(initialFileData);
    const [streamingPaths, setStreamingPaths] = useState<Set<string>>(() => new Set());
    const [activeStreamingFile, setActiveStreamingFile] = useState<string | null>(null);
    const [streamRunId, setStreamRunId] = useState(0);

    const authoritativeRef = useRef<FileData | null>(initialFileData);
    const visualFilesRef = useRef<Record<string, { code: string }>>(
        cloneFilesMap(initialFileData?.files)
    );
    const visualMetaRef = useRef<Omit<FileData, "files">>({
        dependencies: initialFileData?.dependencies || {},
        ...(initialFileData?.title ? { title: initialFileData.title } : {}),
    });

    const queueRef = useRef<RevealQueueItem[]>([]);
    const isFinalizedRef = useRef(false);
    const runActiveRef = useRef(false);
    const pauseVisualRepaintsRef = useRef(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const clearTimer = useCallback(() => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => {
            clearTimer();
        };
    }, [clearTimer]);

    const syncStreamingStatus = useCallback(() => {
        const queue = queueRef.current;
        if (queue.length === 0) {
            setStreamingPaths((prev) => (prev.size === 0 ? prev : new Set()));
            setActiveStreamingFile(null);
            return;
        }
        setStreamingPaths(new Set(queue.map((item) => item.path)));
        setActiveStreamingFile(queue[0]?.path ?? null);
    }, []);

    const publishVisualFiles = useCallback(() => {
        setVisualFileData({
            ...visualMetaRef.current,
            files: { ...visualFilesRef.current },
        });
    }, []);

    const stepRevealRef = useRef<() => void>(() => {});

    const scheduleNextTick = useCallback(() => {
        if (timerRef.current || queueRef.current.length === 0) return;
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            stepRevealRef.current();
        }, FRAME_INTERVAL_MS);
    }, []);

    const stepReveal = useCallback(() => {
        const queue = queueRef.current;
        if (queue.length === 0) {
            syncStreamingStatus();
            return;
        }

        const head = queue[0];
        const nextCursor = computeNextRevealCursor(head.fullCode, head.cursor, {
            queueLength: queue.length,
            isFinalized: isFinalizedRef.current,
        });
        head.cursor = nextCursor;
        visualFilesRef.current[head.path] = {
            code: head.fullCode.slice(0, nextCursor),
        };

        let statusChanged = false;
        if (nextCursor >= head.fullCode.length) {
            queue.shift();
            statusChanged = true;
        }

        if (queue.length === 0) {
            clearTimer();
            runActiveRef.current = false;
            if (isFinalizedRef.current && authoritativeRef.current) {
                visualFilesRef.current = cloneFilesMap(authoritativeRef.current.files);
                visualMetaRef.current = {
                    dependencies: authoritativeRef.current.dependencies || {},
                    ...(authoritativeRef.current.title
                        ? { title: authoritativeRef.current.title }
                        : {}),
                };
                setVisualFileData(authoritativeRef.current);
            } else {
                publishVisualFiles();
            }
            syncStreamingStatus();
            return;
        }

        if (!pauseVisualRepaintsRef.current) {
            publishVisualFiles();
        }
        if (statusChanged) {
            syncStreamingStatus();
        }
        scheduleNextTick();
    }, [clearTimer, publishVisualFiles, scheduleNextTick, syncStreamingStatus]);

    useEffect(() => {
        stepRevealRef.current = stepReveal;
    }, [stepReveal]);

    const beginRun = useCallback(
        (baseFileData: FileData | null) => {
            clearTimer();
            queueRef.current = [];
            runActiveRef.current = true;
            isFinalizedRef.current = false;

            authoritativeRef.current = baseFileData;
            visualFilesRef.current = cloneFilesMap(baseFileData?.files);
            visualMetaRef.current = {
                dependencies: baseFileData?.dependencies || {},
                ...(baseFileData?.title ? { title: baseFileData.title } : {}),
            };

            setAuthoritativeFileData(baseFileData);
            setVisualFileData(baseFileData);
            setStreamingPaths(new Set());
            setActiveStreamingFile(null);
            setStreamRunId((prev) => prev + 1);
        },
        [clearTimer]
    );

    const enqueueStreamedFile = useCallback(
        (path: string, fullCode: string) => {
            if (!path || typeof fullCode !== "string") return;
            runActiveRef.current = true;

            const existingQueued = queueRef.current.find((item) => item.path === path);
            if (existingQueued) {
                const prevTarget = existingQueued.fullCode;
                const safeStart = Math.min(
                    existingQueued.cursor,
                    computeDiffStartIndex(prevTarget, fullCode)
                );
                existingQueued.fullCode = fullCode;
                existingQueued.cursor = safeStart;
                visualFilesRef.current[path] = {
                    code: fullCode.slice(0, safeStart),
                };
            } else {
                const prevVisible = visualFilesRef.current[path]?.code ?? "";
                const startCursor = prevVisible ? computeDiffStartIndex(prevVisible, fullCode) : 0;
                visualFilesRef.current[path] = {
                    code: startCursor > 0 ? fullCode.slice(0, startCursor) : "",
                };
                queueRef.current.push({
                    path,
                    fullCode,
                    cursor: startCursor,
                });
            }

            // Always show new file immediately in Explorer tree even when Preview tab is open
            publishVisualFiles();
            syncStreamingStatus();
            scheduleNextTick();
        },
        [publishVisualFiles, scheduleNextTick, syncStreamingStatus]
    );

    const finalizeAuthoritative = useCallback(
        (finalFileData: FileData) => {
            authoritativeRef.current = finalFileData;
            setAuthoritativeFileData(finalFileData);
            isFinalizedRef.current = true;

            visualMetaRef.current = {
                dependencies: finalFileData.dependencies || {},
                ...(finalFileData.title ? { title: finalFileData.title } : {}),
            };

            const finalFiles = finalFileData.files || {};

            // Drop any queued items for paths removed during server normalization (e.g. legacy /App.jsx)
            queueRef.current = queueRef.current.filter((item) => Boolean(finalFiles[item.path]));
            for (const key of Object.keys(visualFilesRef.current)) {
                if (!finalFiles[key]) {
                    delete visualFilesRef.current[key];
                }
            }

            // Reconcile modified or newly scaffolded files with AST-repaired / healed final versions
            for (const [path, fileObj] of Object.entries(finalFiles)) {
                const finalCode = fileObj?.code ?? "";
                const queued = queueRef.current.find((item) => item.path === path);
                if (queued) {
                    if (queued.fullCode !== finalCode) {
                        queued.cursor = Math.min(
                            queued.cursor,
                            computeDiffStartIndex(queued.fullCode, finalCode)
                        );
                        queued.fullCode = finalCode;
                    }
                    continue;
                }

                const visible = visualFilesRef.current[path]?.code;
                if (visible === undefined) {
                    const startCursor = 0;
                    visualFilesRef.current[path] = { code: "" };
                    queueRef.current.push({
                        path,
                        fullCode: finalCode,
                        cursor: startCursor,
                    });
                } else if (visible !== finalCode) {
                    const startCursor = computeDiffStartIndex(visible, finalCode);
                    visualFilesRef.current[path] = {
                        code: startCursor > 0 ? finalCode.slice(0, startCursor) : "",
                    };
                    queueRef.current.push({
                        path,
                        fullCode: finalCode,
                        cursor: startCursor,
                    });
                }
            }

            if (queueRef.current.length === 0) {
                clearTimer();
                runActiveRef.current = false;
                visualFilesRef.current = cloneFilesMap(finalFileData.files);
                setVisualFileData(finalFileData);
                syncStreamingStatus();
                return;
            }

            publishVisualFiles();
            syncStreamingStatus();
            scheduleNextTick();
        },
        [clearTimer, publishVisualFiles, scheduleNextTick, syncStreamingStatus]
    );

    const snapToAuthoritative = useCallback(
        (nextFileData: FileData | null) => {
            clearTimer();
            queueRef.current = [];
            runActiveRef.current = false;
            isFinalizedRef.current = false;

            authoritativeRef.current = nextFileData;
            visualFilesRef.current = cloneFilesMap(nextFileData?.files);
            visualMetaRef.current = {
                dependencies: nextFileData?.dependencies || {},
                ...(nextFileData?.title ? { title: nextFileData.title } : {}),
            };

            setAuthoritativeFileData(nextFileData);
            setVisualFileData(nextFileData);
            setStreamingPaths(new Set());
            setActiveStreamingFile(null);
        },
        [clearTimer]
    );

    const applyManualFilePatch = useCallback(
        (updater: (prev: FileData | null) => FileData | null) => {
            clearTimer();
            queueRef.current = [];
            runActiveRef.current = false;
            isFinalizedRef.current = false;

            const next = updater(authoritativeRef.current);
            authoritativeRef.current = next;
            visualFilesRef.current = cloneFilesMap(next?.files);
            visualMetaRef.current = {
                dependencies: next?.dependencies || {},
                ...(next?.title ? { title: next.title } : {}),
            };

            setAuthoritativeFileData(next);
            setVisualFileData(next);
            setStreamingPaths(new Set());
            setActiveStreamingFile(null);
        },
        [clearTimer]
    );

    const setPauseVisualRepaints = useCallback(
        (paused: boolean) => {
            const wasPaused = pauseVisualRepaintsRef.current;
            pauseVisualRepaintsRef.current = paused;
            if (wasPaused && !paused && queueRef.current.length > 0) {
                publishVisualFiles();
            }
        },
        [publishVisualFiles]
    );

    return {
        authoritativeFileData,
        authoritativeFileDataRef: authoritativeRef,
        visualFileData,
        streamingPaths,
        activeStreamingFile,
        streamRunId,
        beginRun,
        enqueueStreamedFile,
        finalizeAuthoritative,
        snapToAuthoritative,
        cancelRun: snapToAuthoritative,
        applyManualFilePatch,
        setPauseVisualRepaints,
    };
}

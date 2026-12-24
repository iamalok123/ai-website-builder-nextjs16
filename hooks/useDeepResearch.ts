"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { AttachedFile } from "@/types/workspace";

export type ResearchDepth = "standard" | "max";

export interface ResearchProgress {
    latestThought?: string | null;
    searchQueries?: string[];
    fetchedUrls?: string[];
    stepCount?: number;
}

export interface ResearchSource {
    title: string;
    url: string;
}

const BRIEF_MARK = "\n\n=== Research Brief ===";

interface UseDeepResearchOptions {
    userId: string;
    workspaceId: string | null;
    appTitle: string | null;
    workspaceFilePaths?: string[];
    /** Receives the topic with the finished brief below it, ready to review and send. */
    onBrief: (prompt: string) => void;
}

/** Runs one research request at a time and cancels it when the panel goes away. */
export function useDeepResearch({ userId, workspaceId, appTitle, workspaceFilePaths, onBrief }: UseDeepResearchOptions) {
    const [progress, setProgress] = useState<ResearchProgress | null>(null);
    const [sources, setSources] = useState<ResearchSource[]>([]);
    const controllerRef = useRef<AbortController | null>(null);

    const cancel = useCallback(() => {
        controllerRef.current?.abort();
        controllerRef.current = null;
        setProgress(null);
    }, []);

    useEffect(() => () => controllerRef.current?.abort(), []);

    const run = async (topic: string, depth: ResearchDepth, files: AttachedFile[]) => {
        const cleanTopic = topic.split(BRIEF_MARK)[0].trim();
        if (!cleanTopic) return;
        controllerRef.current?.abort();
        const controller = new AbortController();
        controllerRef.current = controller;
        setProgress({
            latestThought: depth === "max" ? "Searching and reading full pages" : "Searching the web",
            searchQueries: [cleanTopic.slice(0, 120)],
        });

        try {
            const response = await fetch("/api/research", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: controller.signal,
                body: JSON.stringify({
                    userId,
                    workspaceId: workspaceId ?? undefined,
                    topic: cleanTopic,
                    depth,
                    ...(files.length > 0 ? { attachedFiles: files.slice(0, 5) } : {}),
                    ...(workspaceFilePaths?.length
                        ? { workspaceContext: { title: appTitle ?? undefined, filePaths: workspaceFilePaths } }
                        : {}),
                }),
            });
            if (!response.ok) {
                const failure = await response.json().catch(() => null);
                if (!controller.signal.aborted) toast.error(failure?.message || "Research request failed");
                return;
            }
            const result = (await response.json()) as {
                status?: string;
                brief?: string | null;
                sources?: ResearchSource[];
                errorMessage?: string;
            };
            if (controller.signal.aborted) return;

            if (result.status === "completed" && result.brief?.trim()) {
                const found = Array.isArray(result.sources) ? result.sources : [];
                setSources(found);
                onBrief(`${cleanTopic}${BRIEF_MARK}\n${result.brief.trim()}`);
                toast.success(
                    `Research added${found.length > 0 ? ` with ${found.length} source${found.length === 1 ? "" : "s"}` : ""}. Review it, then send.`
                );
            } else {
                toast.error(result.errorMessage || "Research did not finish. Try a narrower topic.");
            }
        } catch {
            if (!controller.signal.aborted) toast.error("Research is not available right now.");
        } finally {
            if (controllerRef.current === controller) {
                controllerRef.current = null;
                setProgress(null);
            }
        }
    };

    return { isResearching: progress !== null, progress, sources, clearSources: () => setSources([]), run, cancel };
}

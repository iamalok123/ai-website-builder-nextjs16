'use client'

import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { ChatPanel } from "./ChatPanel";
import { ChatResizer } from "./ChatResizer";
import dynamic from "next/dynamic";

const CodePanel = dynamic(() => import("./CodePanel").then((mod) => mod.CodePanel), {
    ssr: false,
    loading: () => (
        <div className="flex flex-1 flex-col">
            <Skeleton className="h-12 rounded-none" />
        </div>
    ),
});

import { Skeleton } from "@/components/ui/skeleton";
import { MIN_CREDITS_TO_GENERATE } from "@/lib/constants";
import { toast } from "sonner";
import { extractThoughtSectionDetail } from "@/lib/agent-trace";
import type {
    AgentEventKind,
    AgentPlanData,
    AgentProcessData,
    AgentRunMode,
    CodePanelTab,
    Message,
    FileData,
    StatusStep,
    StatusStepMeta,
    WorkspaceData,
    WorkspaceSnapshotSummary,
    AttachedFile,
} from "@/types/workspace";
import {
    revertWorkspaceSnapshot,
    updateWorkspaceFileData,
} from "@/actions/workspace";
import type { UserCreditInfo } from "@/actions/user";
import { buildErrorFixPrompt, formatErrorFixDisplay, parseRawError } from "@/lib/error-fixer";
import { SUBSCRIPTION_UPDATED_EVENT } from "@/lib/subscription-sync";
import { sanitizeMessagesForPersistence } from "@/lib/message-sanitizer";
import { useStreamingFileReveal } from "@/hooks/useStreamingFileReveal";
import { waitForRunOutcome } from "@/lib/run-state";
import { createRunTimer } from "@/lib/client-timing";





export type {
    MessageRole,
    Message,
    FileData,
    StatusStep,
} from "@/types/workspace";

interface WorkspaceClientProps {
    initialPrompt: string | null;
    workspace: WorkspaceData | null;
    userCredits: number;
    userId: string;
    userPlan: string;
}




function parseMessages(raw: unknown): Message[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
        (m): m is Message =>
            typeof m === "object" && m !== null && "role" in m && "content" in m
    );
}



function parseFileData(raw: unknown): FileData | null {
    if (!raw || typeof raw !== "object") return null;
    const f = raw as Record<string, unknown>;
    if (!f.files || !f.dependencies) return null;
    return raw as FileData;
}


export function WorkspaceClient({
    initialPrompt,
    workspace,
    userCredits,
    userId,
    userPlan,
}: WorkspaceClientProps) {
    const [workspaceId, setWorkspaceId] = useState<string | null>(
        workspace?.id ?? null
    );
    const [workspaceSandboxId, setWorkspaceSandboxId] = useState<string | null>(
        workspace?.sandboxId ?? null
    );
    const [messages, setMessages] = useState<Message[]>(
        parseMessages(workspace?.messages)
    );
    const {
        authoritativeFileData: fileData,
        authoritativeFileDataRef: fileDataRef,
        visualFileData,
        streamingPaths,
        activeStreamingFile,
        streamRunId,
        beginRun,
        enqueueStreamedFile,
        finalizeAuthoritative,
        snapToAuthoritative,
        cancelRun,
        applyManualFilePatch,
        setPauseVisualRepaints,
    } = useStreamingFileReveal(parseFileData(workspace?.fileData));
    const [snapshots, setSnapshots] = useState<WorkspaceSnapshotSummary[]>(
        Array.isArray(workspace?.snapshots) ? workspace.snapshots : []
    );
    const [isRevertingSnapshot, setIsRevertingSnapshot] = useState(false);

    const workspaceVersionRef = useRef<number>(workspace?.version ?? 1);
    useEffect(() => {
        workspaceVersionRef.current = workspace?.version ?? 1;
    }, [workspace?.version]);

    const [credits, setCredits] = useState(userCredits);
    const [plan, setPlan] = useState(userPlan);

    const planRef = useRef(plan);
    useEffect(() => {
        planRef.current = plan;
    }, [plan]);

    useEffect(() => {
        const handleSubscriptionUpdated = (event: Event) => {
            const detail = (event as CustomEvent<UserCreditInfo | undefined>).detail;
            if (!detail) return;
            setCredits(detail.credits);
            setPlan(detail.plan);
        };
        window.addEventListener(SUBSCRIPTION_UPDATED_EVENT, handleSubscriptionUpdated);
        return () => {
            window.removeEventListener(SUBSCRIPTION_UPDATED_EVENT, handleSubscriptionUpdated);
        };
    }, []);

    const [isGenerating, setIsGenerating] = useState(false);
    const [statusLog, setStatusLog] = useState<StatusStep[]>([]);
    const [livePlan, setLivePlan] = useState<AgentPlanData | null>(null);
    const [liveReasoning, setLiveReasoning] = useState("");
    const [liveRunMode, setLiveRunMode] = useState<AgentRunMode>("generate");
    const [isImproving, setIsImproving] = useState(false);

    const statusLogRef = useRef<StatusStep[]>([]);
    const livePlanRef = useRef<AgentPlanData | null>(null);
    const liveReasoningRef = useRef("");
    const updateStatusLog = useCallback(
        (updater: React.SetStateAction<StatusStep[]>) => {
            setStatusLog((prev) => {
                const next = typeof updater === "function" ? updater(prev) : updater;
                statusLogRef.current = next;
                return next;
            });
        },
        []
    );
    const updateLivePlan = useCallback((next: AgentPlanData | null) => {
        livePlanRef.current = next;
        setLivePlan(next);
    }, []);
    const updateLiveReasoning = useCallback((next: string) => {
        liveReasoningRef.current = next;
        setLiveReasoning(next);
    }, []);
    const [mobileView, setMobileView] = useState<"chat" | "preview">("chat");
    const [isChatOpen, setIsChatOpen] = useState(true);
    const layoutRef = useRef<HTMLDivElement>(null);
    const chatPaneRef = useRef<HTMLDivElement>(null);
    const [codeTab, setCodeTab] = useState<CodePanelTab>("preview");
    const [selectedTarget, setSelectedTarget] = useState<string | null>(null);

    // AbortController refs — used to cancel in-flight streams
    const generateAbortRef = useRef<AbortController | null>(null);
    const improveAbortRef = useRef<AbortController | null>(null);
    const inFlightRunRef = useRef(false);
    const userStoppedRef = useRef(false);

    // Track whether fileData was modified manually by the user (prevents auto-save spam on mount)
    const isManualEditRef = useRef(false);
    const editRevisionRef = useRef(0);

    // Abort any in-flight SSE streams when navigating away so URL/state never corrupt the next page
    useEffect(() => {
        return () => {
            userStoppedRef.current = true;
            generateAbortRef.current?.abort();
            improveAbortRef.current?.abort();
        };
    }, []);

    // Warn before closing or refreshing the tab while generation/improvement is active
    useEffect(() => {
        if (!isGenerating && !isImproving) return;
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = "";
        };
        window.addEventListener("beforeunload", handleBeforeUnload);
        return () => window.removeEventListener("beforeunload", handleBeforeUnload);
    }, [isGenerating, isImproving]);


    // Refs to avoid stale closures in callbacks
    const messagesRef = useRef<Message[]>(messages);
    useEffect(() => {
        messagesRef.current = messages;
    }, [messages]);

    const workspaceIdRef = useRef<string | null>(workspaceId);
    useEffect(() => {
        workspaceIdRef.current = workspaceId;
    }, [workspaceId]);

    // Auto-save manual edits to the database (only when user actively typed in editor)
    useEffect(() => {
        // If there's no workspaceId, it hasn't been created yet (first prompt pending).
        if (!workspaceId || !fileData) return;
        
        // Skip auto-saving if AI is currently streaming, because the backend
        // route itself handles saving the final result.
        if (isGenerating || isImproving) return;

        // Only save if the user actually made manual edits in the code editor
        if (!isManualEditRef.current) return;

        const saveRevision = editRevisionRef.current;
        const timeout = setTimeout(() => {
            updateWorkspaceFileData(
                workspaceId,
                userId,
                fileData,
                workspaceVersionRef.current
            )
                .then((res) => {
                    if (res?.saved && typeof res.version === "number") {
                        workspaceVersionRef.current = res.version;
                        // Only mark clean if no newer manual edits occurred while this save was in flight
                        if (editRevisionRef.current === saveRevision) {
                            isManualEditRef.current = false;
                        }
                    } else if (res?.conflict) {
                        toast.info("Workspace updated in another session; auto-save skipped to prevent overwrite.");
                    }
                })
                .catch((err) => {
                    console.error("Auto-save failed:", err);
                });
        }, 3000); // 3 seconds of inactivity

        return () => clearTimeout(timeout);
    }, [fileData, workspaceId, userId, isGenerating, isImproving]);



    const pushStep = useCallback(
        (label: string, kind?: AgentEventKind, meta?: StatusStepMeta) => {
            updateStatusLog((prev) => {
                const last = prev[prev.length - 1];
                if (last && last.label === label && last.status === "running") {
                    if (!meta && !kind) return prev;
                    return prev.map((s, i) =>
                        i === prev.length - 1
                            ? {
                                  ...s,
                                  ...(kind ? { kind } : {}),
                                  ...(meta ? { meta: { ...s.meta, ...meta } } : {}),
                              }
                            : s
                    );
                }
                return [
                    ...prev.map((s, i) =>
                        i === prev.length - 1 ? { ...s, status: "done" as const } : s
                    ),
                    {
                        label,
                        status: "running" as const,
                        ...(kind ? { kind } : {}),
                        ...(meta ? { meta } : {}),
                    },
                ];
            });
        },
        [updateStatusLog]
    );

    const appendThoughtDetail = useCallback(
        (heading: string | null, text: string) => {
            const cleanText = text.trim();
            if (!cleanText) return;
            updateLiveReasoning(cleanText);
            updateStatusLog((prev) => {
                if (prev.length === 0) return prev;
                const lastIdx = prev.length - 1;
                const last = prev[lastIdx];
                if (last.status !== "running") return prev;
                if (heading && last.label !== heading && last.kind === "thought") {
                    const sectionDetail = extractThoughtSectionDetail(cleanText, heading);
                    return [
                        ...prev.map((s, i) => (i === lastIdx ? { ...s, status: "done" as const } : s)),
                        {
                            label: heading,
                            status: "running" as const,
                            kind: "thought" as const,
                            ...(sectionDetail ? { meta: { detail: sectionDetail } } : {}),
                        },
                    ];
                }
                const targetHeading = heading || last.label;
                const sectionDetail = extractThoughtSectionDetail(cleanText, targetHeading);
                if (!sectionDetail) return prev;
                return prev.map((s, i) =>
                    i === lastIdx
                        ? {
                              ...s,
                              kind: s.kind ?? "thought",
                              meta: { ...s.meta, detail: sectionDetail },
                          }
                        : s
                );
            });
        },
        [updateLiveReasoning, updateStatusLog]
    );

    const completeSteps = useCallback(() => {
        updateStatusLog((prev) =>
            prev.map((s, i) =>
                i === prev.length - 1 ? { ...s, status: "done" as const } : s
            )
        );
    }, [updateStatusLog]);

    const handleGenerate = useCallback(
        async (
            prompt: string,
            attachmentOrUrl?: AttachedFile[] | string,
            displayContent?: string,
            options?: { useWebSearch?: boolean }
        ) => {
            if (inFlightRunRef.current || isGenerating || isImproving) return;
            if (credits < MIN_CREDITS_TO_GENERATE) {
                toast.error("You're out of credits. Upgrade your plan to keep building.");
                return;
            }
            inFlightRunRef.current = true;

            const isArray = Array.isArray(attachmentOrUrl);
            const attachedFiles = isArray ? attachmentOrUrl : undefined;
            const imageUrl = typeof attachmentOrUrl === "string" ? attachmentOrUrl : undefined;

            const userMessage: Message = {
                role: "user",
                content: prompt,
                ...(displayContent ? { displayContent } : {}),
                ...(imageUrl ? { imageUrl } : {}),
                ...(attachedFiles && attachedFiles.length > 0 ? { attachedFiles } : {}),
            };

            const currentMessages = messagesRef.current;
            const currentWorkspaceId = workspaceIdRef.current;
            const preGenerateFileData = fileDataRef.current;

            setMessages((prev) => [...prev, userMessage]);
            setIsGenerating(true);
            const runMode: AgentRunMode = prompt.startsWith("🚨")
                ? "fix"
                : preGenerateFileData?.files && Object.keys(preGenerateFileData.files).length > 0
                  ? "followup"
                  : "generate";
            setLiveRunMode(runMode);
            updateLivePlan(null);
            updateLiveReasoning("");
            updateStatusLog([{ label: "Thinking…", status: "running", kind: "thought" }]);
            beginRun(preGenerateFileData);

            // Flush any pending manual editor changes so Postgres stays authoritative before generating
            if (currentWorkspaceId && isManualEditRef.current && fileDataRef.current) {
                const flushRevision = editRevisionRef.current;
                const flushed = await updateWorkspaceFileData(
                    currentWorkspaceId,
                    userId,
                    fileDataRef.current,
                    workspaceVersionRef.current
                ).catch(() => null);
                if (flushed?.saved && typeof flushed.version === "number") {
                    workspaceVersionRef.current = flushed.version;
                    if (editRevisionRef.current === flushRevision) {
                        isManualEditRef.current = false;
                    }
                }
            }

            // Create a fresh AbortController and requestId for mobile recovery & stop tracking
            const requestId =
                typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                    ? crypto.randomUUID()
                    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
            userStoppedRef.current = false;
            const abortController = new AbortController();
            generateAbortRef.current = abortController;
            const runTimer = createRunTimer();

            try {
                const useWebSearch = Boolean(options?.useWebSearch);
                const payload = currentWorkspaceId
                    ? {
                          workspaceId: currentWorkspaceId,
                          userId,
                          requestId,
                          message: userMessage,
                          ...(useWebSearch ? { useWebSearch: true } : {}),
                      }
                    : {
                          workspaceId: null,
                          userId,
                          requestId,
                          messages: [...currentMessages, userMessage],
                          fileData: fileDataRef.current,
                          ...(useWebSearch ? { useWebSearch: true } : {}),
                      };

                const res = await fetch("/api/gen-ai-code", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    signal: abortController.signal,
                    body: JSON.stringify(payload),
                });
                runTimer.mark("response");

                if (res.status === 402) {
                    toast.error("You're out of credits. Upgrade your plan to continue generating.");
                    cancelRun(preGenerateFileData);
                    setMessages((prev) => prev.slice(0, -1));
                    return;
                }
                if (res.status === 429) {
                    const errData = await res.json().catch(() => null);
                    toast.error(errData?.message || "Too many requests. Please slow down.");
                    cancelRun(preGenerateFileData);
                    setMessages((prev) => prev.slice(0, -1));
                    return;
                }
                if (!res.ok || !res.body) {
                    let errMsg = "Generation failed";
                    try {
                        const errData = await res.json();
                        errMsg = errData.message || errData.error || errMsg;
                    } catch {
                        const text = await res.text().catch(() => "");
                        if (text) errMsg = text.slice(0, 150);
                    }
                    throw new Error(errMsg);
                }

                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buffer = "";
                let receivedDone = false;
                let receivedError = false;

                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;

                        buffer += decoder.decode(value, { stream: true });
                        const lines = buffer.split("\n\n");
                        buffer = lines.pop() ?? "";
                        // Example buffer after a few chunks might look like:
                        //   "data: {...}\n\ndata: {...}\n\ndata: {inc"
                        // After split:
                        //   ["data: {...}", "data: {...}", "data: {inc"]


                        for (const line of lines) {
                            if (!line.startsWith("data: ")) continue;
                            let event;
                            try {
                                event = JSON.parse(line.slice(6));
                            } catch {
                                continue; // skip malformed SSE lines
                            }
                            runTimer.markOnce("firstEvent");

                            if (event.type === "workspace_created" && typeof event.workspaceId === "string") {
                                workspaceIdRef.current = event.workspaceId;
                                setWorkspaceId(event.workspaceId);
                                window.history.replaceState(
                                    null,
                                    "",
                                    `/workspace?id=${event.workspaceId}`
                                );
                            } else if (event.type === "plan" && event.plan) {
                                updateLivePlan(event.plan as AgentPlanData);
                            } else if (event.type === "status") {
                                // Gemini thought label / structured agent step
                                pushStep(event.message, event.kind, event.meta);
                            } else if (
                                event.type === "thought" &&
                                typeof event.text === "string"
                            ) {
                                appendThoughtDetail(
                                    typeof event.heading === "string" ? event.heading : null,
                                    event.text
                                );
                            } else if (
                                event.type === "file" &&
                                typeof event.path === "string" &&
                                typeof event.code === "string"
                            ) {
                                isManualEditRef.current = false;
                                runTimer.markOnce("firstFile");
                                enqueueStreamedFile(event.path, event.code);
                                pushStep(`Writing ${event.path}`, "file", {
                                    filePath: event.path,
                                    lineCount: event.code.split("\n").length,
                                });
                            } else if (event.type === "done") {
                                receivedDone = true;
                                runTimer.mark("done");
                                runTimer.flush({ workspaceId: event.workspaceId, requestId });
                                try {
                                    sessionStorage.removeItem("zephyre_pending_project");
                                } catch {}
                                completeSteps();
                                isManualEditRef.current = false;
                                setWorkspaceId(event.workspaceId);
                                finalizeAuthoritative(event.fileData);
                                if (typeof event.version === "number") {
                                    workspaceVersionRef.current = event.version;
                                }
                                if (Array.isArray(event.snapshots)) {
                                    setSnapshots(event.snapshots);
                                }
                                setCredits(event.creditsRemaining);
                                window.dispatchEvent(
                                    new CustomEvent<UserCreditInfo>(SUBSCRIPTION_UPDATED_EVENT, {
                                        detail: { credits: event.creditsRemaining, plan: planRef.current },
                                    })
                                );
                                setMobileView("preview");
                                const fallbackProcess: AgentProcessData | undefined =
                                    event.agentProcess ||
                                    (statusLogRef.current.length > 0
                                        ? {
                                              mode: runMode,
                                              ...(livePlanRef.current ? { plan: livePlanRef.current } : {}),
                                              steps: statusLogRef.current.map((s) => ({
                                                  ...s,
                                                  status: "done" as const,
                                              })),
                                              ...(liveReasoningRef.current
                                                  ? { reasoningText: liveReasoningRef.current }
                                                  : {}),
                                          }
                                        : undefined);
                                setMessages((prev) =>
                                    sanitizeMessagesForPersistence([
                                        ...prev,
                                        {
                                            role: "assistant",
                                            content: event.assistantMessage,
                                            ...(fallbackProcess ? { agentProcess: fallbackProcess } : {}),
                                        },
                                    ])
                                );
                                window.history.replaceState(
                                    null,
                                    "",
                                    `/workspace?id=${event.workspaceId}`
                                );
                            } else if (event.type === "error") {
                                receivedError = true;
                                toast.error(event.message);
                                cancelRun(preGenerateFileData);
                                setMessages((prev) => prev.slice(0, -1));
                                return;
                            }
                        }
                    }

                    if (!receivedDone && !receivedError && !userStoppedRef.current) {
                        toast.error("Connection ended before finishing. Please try again.");
                        cancelRun(preGenerateFileData);
                        setMessages((prev) => prev.slice(0, -1));
                        return;
                    }
                } catch (streamErr) {
                    if (receivedDone) {
                        return;
                    }
                    if (streamErr instanceof Error && streamErr.name === "AbortError") {
                        throw streamErr;
                    }
                    // Mobile connection dropped mid-stream: check if the server already saved this requestId
                    if (currentWorkspaceId && !userStoppedRef.current) {
                        try {
                            const recData = await waitForRunOutcome(async () => {
                                const recRes = await fetch(`/api/workspace/${encodeURIComponent(currentWorkspaceId)}`, {
                                    cache: "no-store",
                                });
                                return recRes.ok ? recRes.json() : null;
                            }, requestId);
                            if (recData) {
                                isManualEditRef.current = false;
                                setMessages(sanitizeMessagesForPersistence(parseMessages(recData.workspace.messages)));
                                snapToAuthoritative(parseFileData(recData.workspace.fileData));
                                if (typeof recData.workspace.version === "number") {
                                    workspaceVersionRef.current = recData.workspace.version;
                                }
                                if (Array.isArray(recData.workspace.snapshots)) {
                                    setSnapshots(recData.workspace.snapshots);
                                }
                                if (typeof recData.workspace.sandboxId === "string" || recData.workspace.sandboxId === null) {
                                    setWorkspaceSandboxId(recData.workspace.sandboxId);
                                }
                                if (typeof recData.credits === "number") {
                                    setCredits(recData.credits);
                                }
                                toast.success("Reconnected — your changes were saved.");
                                return;
                            }
                        } catch {
                            // Fall through to standard error recovery message
                        }
                    }
                    console.error("Stream reading error:", streamErr);
                    toast.error("Connection lost, please try again");
                    cancelRun(preGenerateFileData);
                    setMessages((prev) => prev.slice(0, -1));
                    return;
                }
            } catch (err) {
                // User-initiated stop — silently roll back the user message
                if (err instanceof Error && err.name === "AbortError") {
                    cancelRun(preGenerateFileData);
                    setMessages((prev) => prev.slice(0, -1));
                    return;
                }
                console.error(err);
                toast.error(
                    err instanceof Error ? err.message : "Something went wrong."
                );
                cancelRun(preGenerateFileData);
                setMessages((prev) => prev.slice(0, -1));
            } finally {
                inFlightRunRef.current = false;
                generateAbortRef.current = null;
                setIsGenerating(false);
                updateStatusLog([]);
                updateLivePlan(null);
                updateLiveReasoning("");
            }
        },
        [appendThoughtDetail, beginRun, cancelRun, completeSteps, credits, enqueueStreamedFile, finalizeAuthoritative, fileDataRef, isGenerating, isImproving, pushStep, snapToAuthoritative, updateLivePlan, updateLiveReasoning, updateStatusLog, userId]
    );

    const handleImprove = useCallback(
        async (
            userRequest: string,
            options?: { displayContent?: string; useWebSearch?: boolean }
        ) => {
            if (inFlightRunRef.current || isGenerating || isImproving) return;
            if (credits < MIN_CREDITS_TO_GENERATE) {
                toast.error("You're out of credits. Upgrade your plan to use Improve.");
                return;
            }
            if (!workspaceIdRef.current) return;

            // Read fileData from ref — never stale, never causes recreating this fn
            const currentFileData = fileDataRef.current;
            if (!currentFileData) return;

            inFlightRunRef.current = true;
            setIsImproving(true);
            setLiveRunMode("improve");
            updateLivePlan(null);
            updateLiveReasoning("");
            updateStatusLog([{ label: "Zephyre agent starting…", status: "running", kind: "thought" }]);
            beginRun(currentFileData);

            const cleanDisplay = options?.displayContent?.trim();
            setMessages((prev) => [
                ...prev,
                { role: "user", content: cleanDisplay || userRequest },
                { role: "assistant", content: "" }, // placeholder, updated live
            ]);

            if (isManualEditRef.current) {
                const flushRevision = editRevisionRef.current;
                const flushed = await updateWorkspaceFileData(
                    workspaceIdRef.current,
                    userId,
                    currentFileData,
                    workspaceVersionRef.current
                ).catch(() => null);
                if (flushed?.saved && typeof flushed.version === "number") {
                    workspaceVersionRef.current = flushed.version;
                    if (editRevisionRef.current === flushRevision) {
                        isManualEditRef.current = false;
                    }
                }
            }

            const requestId =
                typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                    ? crypto.randomUUID()
                    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
            userStoppedRef.current = false;
            // Create a fresh AbortController for this request
            const abortController = new AbortController();
            improveAbortRef.current = abortController;

            try {
                const res = await fetch("/api/improve", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    signal: abortController.signal,
                    body: JSON.stringify({
                        userId,
                        workspaceId: workspaceIdRef.current,
                        requestId,
                        userRequest,
                        ...(cleanDisplay ? { displayContent: cleanDisplay } : {}),
                        ...(typeof options?.useWebSearch === "boolean"
                            ? { useWebSearch: options.useWebSearch }
                            : {}),
                    }),
                });

                if (res.status === 403) {
                    const errData = await res.json().catch(() => null);
                    const message =
                        errData?.message && errData.message !== "Upgrade required"
                            ? errData.message
                            : "Upgrade to Pro to use Improve with Zephyre Agent.";
                    toast.error(message);
                    cancelRun(currentFileData);
                    setMessages((prev) => prev.slice(0, -2));
                    return;
                }
                if (res.status === 429) {
                    const errData = await res.json().catch(() => null);
                    toast.error(errData?.message || "Too many requests. Please slow down.");
                    cancelRun(currentFileData);
                    setMessages((prev) => prev.slice(0, -2));
                    return;
                }
                if (res.status === 402) {
                    toast.error("Not enough credits.");
                    cancelRun(currentFileData);
                    setMessages((prev) => prev.slice(0, -2));
                    return;
                }
                if (!res.ok || !res.body) {
                    let errMsg = "Improve failed";
                    try {
                        const errData = await res.json();
                        errMsg = errData.message || errData.error || errMsg;
                    } catch {
                        const text = await res.text().catch(() => "");
                        if (text) errMsg = text.slice(0, 150);
                    }
                    throw new Error(errMsg);
                }

                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buffer = "";
                let accumulatedThinking = "";

                let receivedDone = false;
                let receivedError = false;

                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;

                        buffer += decoder.decode(value, { stream: true });
                        const lines = buffer.split("\n\n");
                        buffer = lines.pop() ?? "";

                        for (const line of lines) {
                            if (!line.startsWith("data: ")) continue;
                            let event;
                            try {
                                event = JSON.parse(line.slice(6));
                            } catch {
                                continue; // skip malformed SSE lines
                            }

                            if (event.type === "plan" && event.plan) {
                                updateLivePlan(event.plan as AgentPlanData);
                            } else if (event.type === "status") {
                                pushStep(event.message, event.kind, event.meta);
                            } else if (
                                event.type === "thought" &&
                                typeof event.text === "string"
                            ) {
                                appendThoughtDetail(
                                    typeof event.heading === "string" ? event.heading : null,
                                    event.text
                                );
                            } else if (event.type === "thinking") {
                                // Live reasoning/tool status text from improve agent
                                accumulatedThinking += event.text;
                                setMessages((prev) => {
                                    const updated = [...prev];
                                    updated[updated.length - 1] = {
                                        role: "assistant",
                                        content: accumulatedThinking,
                                    };
                                    return updated;
                                });
                            } else if (
                                event.type === "file_patch" &&
                                typeof event.path === "string" &&
                                typeof event.code === "string"
                            ) {
                                // Stream directly into visual Explorer + Editor while keeping authoritative state isolated
                                enqueueStreamedFile(event.path, event.code);
                                pushStep(`Editing ${event.path}`, "file", {
                                    filePath: event.path,
                                    lineCount: event.code.split("\n").length,
                                    ...(typeof event.reason === "string" ? { detail: event.reason } : {}),
                                });
                            } else if (event.type === "done") {
                                receivedDone = true;
                                completeSteps();
                                // Finalize authoritative files for E2B/ZIP/DB while animation converges cleanly
                                isManualEditRef.current = false;
                                finalizeAuthoritative(event.fileData);
                                if (typeof event.version === "number") {
                                    workspaceVersionRef.current = event.version;
                                }
                                if (Array.isArray(event.snapshots)) {
                                    setSnapshots(event.snapshots);
                                }
                                setCredits(event.creditsRemaining);
                                window.dispatchEvent(
                                    new CustomEvent<UserCreditInfo>(SUBSCRIPTION_UPDATED_EVENT, {
                                        detail: { credits: event.creditsRemaining, plan: planRef.current },
                                    })
                                );
                                const persistedProcess: AgentProcessData | undefined =
                                    event.agentProcess ||
                                    (statusLogRef.current.length > 0
                                        ? {
                                              mode: "improve",
                                              ...(livePlanRef.current ? { plan: livePlanRef.current } : {}),
                                              steps: statusLogRef.current.map((s) => ({
                                                  ...s,
                                                  status: "done" as const,
                                              })),
                                              ...(liveReasoningRef.current
                                                  ? { reasoningText: liveReasoningRef.current }
                                                  : {}),
                                          }
                                        : undefined);
                                // Replace streaming placeholder with final summary + persisted trace
                                setMessages((prev) => {
                                    const updated = [...prev];
                                    updated[updated.length - 1] = {
                                        role: "assistant",
                                        content: event.summary,
                                        ...(persistedProcess ? { agentProcess: persistedProcess } : {}),
                                    };
                                    return sanitizeMessagesForPersistence(updated);
                                });
                            } else if (event.type === "error") {
                                receivedError = true;
                                toast.error(event.message);
                                cancelRun(currentFileData);
                                setMessages((prev) => prev.slice(0, -2));
                                return;
                            }
                        }
                    }

                    if (!receivedDone && !receivedError && !userStoppedRef.current) {
                        toast.error("Connection ended before finishing. Please try again.");
                        cancelRun(currentFileData);
                        setMessages((prev) => prev.slice(0, -2));
                        return;
                    }
                } catch (streamErr) {
                    if (receivedDone) {
                        return;
                    }
                    if (streamErr instanceof Error && streamErr.name === "AbortError") {
                        throw streamErr;
                    }
                    const recoveryWorkspaceId = workspaceIdRef.current;
                    if (recoveryWorkspaceId && !userStoppedRef.current) {
                        try {
                            const recData = await waitForRunOutcome(async () => {
                                const recRes = await fetch(`/api/workspace/${encodeURIComponent(recoveryWorkspaceId)}`, {
                                    cache: "no-store",
                                });
                                return recRes.ok ? recRes.json() : null;
                            }, requestId);
                            if (recData) {
                                isManualEditRef.current = false;
                                setMessages(sanitizeMessagesForPersistence(parseMessages(recData.workspace.messages)));
                                snapToAuthoritative(parseFileData(recData.workspace.fileData));
                                if (typeof recData.workspace.version === "number") {
                                    workspaceVersionRef.current = recData.workspace.version;
                                }
                                if (Array.isArray(recData.workspace.snapshots)) {
                                    setSnapshots(recData.workspace.snapshots);
                                }
                                if (typeof recData.workspace.sandboxId === "string" || recData.workspace.sandboxId === null) {
                                    setWorkspaceSandboxId(recData.workspace.sandboxId);
                                }
                                if (typeof recData.credits === "number") {
                                    setCredits(recData.credits);
                                }
                                toast.success("Reconnected — improvements were saved.");
                                return;
                            }
                        } catch {}
                    }
                    console.error("Stream reading error:", streamErr);
                    toast.error("Connection lost, please try again");
                    cancelRun(currentFileData);
                    setMessages((prev) => prev.slice(0, -2));
                    return;
                }
            } catch (err) {
                // User-initiated stop — silently roll back the user + placeholder messages
                if (err instanceof Error && err.name === "AbortError") {
                    cancelRun(currentFileData);
                    setMessages((prev) => prev.slice(0, -2));
                    return;
                }
                toast.error(err instanceof Error ? err.message : "Improve failed.");
                cancelRun(currentFileData);
                setMessages((prev) => prev.slice(0, -2));
            } finally {
                inFlightRunRef.current = false;
                improveAbortRef.current = null;
                setIsImproving(false);
                updateStatusLog([]);
                updateLivePlan(null);
                updateLiveReasoning("");
            }
        },
        [appendThoughtDetail, beginRun, cancelRun, completeSteps, credits, enqueueStreamedFile, finalizeAuthoritative, fileDataRef, isGenerating, isImproving, pushStep, snapToAuthoritative, updateLivePlan, updateLiveReasoning, updateStatusLog, userId]
    );

    // Cancel whichever stream is currently in-flight
    const handleStop = useCallback(() => {
        userStoppedRef.current = true;
        generateAbortRef.current?.abort();
        improveAbortRef.current?.abort();
    }, []);

    const handleFilePatch = useCallback(
        (patches: FileData, options?: { replaceFiles?: boolean }) => {
            editRevisionRef.current += 1;
            isManualEditRef.current = true;
            applyManualFilePatch((prev) => {
                if (!prev) return patches;
                return {
                    ...prev,
                    ...patches,
                    files: options?.replaceFiles
                        ? { ...(patches.files || {}) }
                        : {
                              ...prev.files,
                              ...(patches.files || {}),
                          },
                    dependencies: {
                        ...prev.dependencies,
                        ...(patches.dependencies || {}),
                    },
                };
            });
        },
        [applyManualFilePatch]
    );


    const handleRevertSnapshot = useCallback(
        async (snapshotId: string) => {
            const currentId = workspaceIdRef.current;
            if (!currentId || isGenerating || isImproving || isRevertingSnapshot) return;
            setIsRevertingSnapshot(true);
            try {
                const res = await revertWorkspaceSnapshot(currentId, snapshotId);
                if (!res.success || !res.fileData) {
                    toast.error(res.error || "Failed to restore snapshot");
                    return;
                }
                isManualEditRef.current = false;
                snapToAuthoritative(res.fileData);
                if (typeof res.version === "number") {
                    workspaceVersionRef.current = res.version;
                }
                if (Array.isArray(res.snapshots)) {
                    setSnapshots(res.snapshots);
                }
                toast.success("Restored version checkpoint and synced preview.");
            } catch {
                toast.error("Failed to restore checkpoint");
            } finally {
                setIsRevertingSnapshot(false);
            }
        },
        [isGenerating, isImproving, isRevertingSnapshot, snapToAuthoritative]
    );

    const toggleMobileView = useCallback(() => {
        setMobileView((prev) => (prev === "chat" ? "preview" : "chat"));
    }, [setMobileView]);

    const openCodePanel = useCallback((tab: CodePanelTab) => {
        setCodeTab(tab);
        setMobileView("preview");
    }, []);

    const lastRun = useMemo(
        () => messages.findLast((message) => message.agentProcess)?.agentProcess ?? null,
        [messages]
    );
    const currentVersion = snapshots.length > 0 ? Math.max(...snapshots.map((s) => s.version)) : undefined;

    const workspaceFilePaths = useMemo(
        () => (fileData?.files ? Object.keys(fileData.files).slice(0, 40) : undefined),
        [fileData]
    );

    return (
        <>
            {/* Workspace — Responsive layout (stacked on mobile, side-by-side on desktop) */}
            <div
                ref={layoutRef}
                className="group/workspace relative flex h-screen max-h-dvh w-full overflow-hidden bg-z-canvas [--chat-default:22rem] has-[[data-dragging]]:cursor-col-resize has-[[data-dragging]]:select-none lg:[--chat-default:25rem] xl:[--chat-default:27rem] [&:has([data-dragging])_iframe]:pointer-events-none"
            >
                <div
                    ref={chatPaneRef}
                    className={`absolute inset-0 z-10 flex w-full flex-col shrink-0 h-full min-h-0 overflow-hidden transition-all duration-300 ease-in-out group-has-[[data-dragging]]/workspace:transition-none md:relative md:z-auto md:translate-x-0 md:flex-col ${
                        mobileView === "chat" ? "translate-x-0" : "-translate-x-full"
                    } ${
                        isChatOpen
                            ? "md:w-[clamp(18rem,var(--chat-width,var(--chat-default)),max(18rem,45%))] md:opacity-100"
                            : "md:invisible md:w-0 md:opacity-0"
                    }`}
                >
                    {/* Never narrower than the smallest chat, so text is not squashed while the pane closes. */}
                    <div className="flex min-h-0 flex-1 flex-col md:min-w-72">
                        <ChatPanel
                            messages={messages}
                            isGenerating={isGenerating}
                            isImproving={isImproving}
                            statusLog={statusLog}
                            livePlan={livePlan}
                            liveReasoning={liveReasoning}
                            liveRunMode={liveRunMode}
                            credits={credits}
                            initialPrompt={initialPrompt}
                            onGenerate={handleGenerate}
                            onStop={handleStop}
                            userId={userId}
                            workspaceId={workspaceId}
                            appTitle={fileData?.title ?? workspace?.title ?? null}
                            onToggleView={toggleMobileView}
                            onToggleCollapse={() => setIsChatOpen(false)}
                            onOpenPreview={() => openCodePanel("preview")}
                            onOpenCode={() => openCodePanel("code")}
                            files={fileData?.files}
                            currentVersion={currentVersion}
                            selectedTarget={selectedTarget}
                            onClearTarget={() => setSelectedTarget(null)}
                            isProUser={plan === "pro"}
                            workspaceFilePaths={workspaceFilePaths}
                        />
                    </div>
                </div>
                
                <ChatResizer
                    containerRef={layoutRef}
                    chatRef={chatPaneRef}
                    isOpen={isChatOpen}
                    onOpenChange={setIsChatOpen}
                />

                <div 
                    className={`absolute inset-0 z-10 flex w-full flex-col h-full min-h-0 min-w-0 flex-1 overflow-hidden transition-transform duration-300 ease-in-out md:relative md:z-auto md:flex-1 md:translate-x-0 md:flex-col ${
                        mobileView === "preview" ? "translate-x-0" : "translate-x-full"
                    }`}
                >
                    <CodePanel
                        activeTab={codeTab}
                        onTabChange={setCodeTab}
                        lastRun={lastRun}
                        currentVersion={currentVersion}
                        workspaceId={workspaceId}
                        workspaceSandboxId={workspaceSandboxId}
                        fileData={visualFileData}
                        authoritativeFileData={fileData}
                        streamingPaths={streamingPaths}
                        activeStreamingFile={activeStreamingFile}
                        streamRunId={streamRunId}
                        onVisualCodeVisibilityChange={(isVisible) => setPauseVisualRepaints(!isVisible)}
                        isGenerating={isGenerating}
                        statusLog={statusLog}
                        onImprove={handleImprove}
                        onFixError={(error, displayMessage) => {
                            const currentFiles = fileDataRef.current || fileData || { files: {}, dependencies: {} };
                            const isPreformatted =
                                error.startsWith("🚨") || Boolean(displayMessage?.startsWith("✨ Polish UI"));
                            const prompt = isPreformatted
                                ? error
                                : buildErrorFixPrompt(error, currentFiles);
                            const display =
                                displayMessage ||
                                (isPreformatted
                                    ? undefined
                                    : formatErrorFixDisplay(parseRawError(error)));
                            return handleGenerate(prompt, undefined, display);
                        }}
                        onFilePatch={handleFilePatch}
                        appTitle={fileData?.title ?? workspace?.title ?? null}
                        isImproving={isImproving}
                        isProUser={plan === "pro"}
                        credits={credits}
                        onToggleView={toggleMobileView}
                        isChatOpen={isChatOpen}
                        onToggleChat={() => setIsChatOpen(true)}
                        onInspectElement={(target) => {
                            setSelectedTarget(target);
                            setMobileView("chat");
                        }}
                        snapshots={snapshots}
                        onRevertSnapshot={handleRevertSnapshot}
                        isRevertingSnapshot={isRevertingSnapshot}
                    />
                </div>
            </div>
        </>
    );
}


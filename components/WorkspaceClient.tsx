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
import { ACTION_COST, FREE_STOPS_PER_DAY, type Plan } from "@/lib/plans/catalog";
import { getUserCreditInfo } from "@/actions/user";
import { publishAccount, useAccount } from "@/lib/account-store";
import { useSession } from "@/components/auth/session-context";
import { explainFailure, sessionEnded } from "@/lib/auth/session-ended";
import { explainRefusal, refuseForCredits } from "@/lib/run-refusal";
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
    SavedVersion,
    AttachedFile,
} from "@/types/workspace";
import {
    goBackToVersion,
    updateWorkspaceFileData,
} from "@/actions/workspace";
import { buildErrorFixPrompt, formatErrorFixDisplay, parseRawError } from "@/lib/error-fixer";
import { sanitizeMessagesForPersistence } from "@/lib/message-sanitizer";
import { AUTO_REPAIR_LABEL, isAutoRepair, recallFreshBuild, rememberFreshBuild, type FreshBuild, type RepairOptions } from "@/lib/auto-repair";
import { useStreamingFileReveal } from "@/hooks/useStreamingFileReveal";
import { pendingRequestId } from "@/lib/run-state";
import { followRun, forgetRun, rememberedRun, rememberRun, stopRun } from "@/lib/run-client";
import type { RunEvent } from "@/lib/run-hub";
import { EditSaver } from "@/lib/edit-saver";
import { chatUpTo, countVersions } from "@/lib/versions";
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
    userPlan: Plan;
    /** Called once a new project is saved and has an id. */
    onProjectCreated: (id: string) => void;
}




const SAVE_TOAST = "unsaved-edit";
const REJOINING = "Rejoining your build…";

interface WatchedRun {
    requestId: string;
    mode: AgentRunMode;
    /** What the person typed, to give it back after a reload. */
    text?: string;
    filesBefore: FileData | null;
    messagesBefore: Message[];
    /** Sends the request. Left out when joining a run that is already going. */
    start?: (signal: AbortSignal) => Promise<Response>;
    /** Nobody asked for this run, so nobody is told when it doesn't work out. */
    isAutomatic?: boolean;
    /** The free repair, but started with the button, so its problems are explained like those of any other run. */
    isClicked?: boolean;
    /** The message of a joined run. */
    onMessage?: (message: Message) => void;
}

const hasFiles = (data: FileData | null) => Boolean(data?.files && Object.keys(data.files).length > 0);

const modeOf = (prompt: string, files: FileData | null): AgentRunMode =>
    !hasFiles(files) ? "generate" : prompt.startsWith("🚨") ? "fix" : "followup";

/** The id lets a request be repeated safely: the server accepts each one once. */
const newRequestId = () =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

/** Whether the code was typed in after the newest version was built. */
const isEditedByHand = (messages: Message[], versions: SavedVersion[] = [], version = 0) =>
    versions.some((saved) => saved.number === countVersions(messages) && saved.version < version);

/** A prompt stays without an answer when its first build was stopped or failed. */
const unanswered = (messages: Message[]) => (messages.at(-1)?.role === "user" ? messages.at(-1)! : null);
const withoutUnanswered = (messages: Message[]) => (unanswered(messages) ? messages.slice(0, -1) : messages);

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
    onProjectCreated,
}: WorkspaceClientProps) {
    const [workspaceId, setWorkspaceId] = useState<string | null>(
        workspace?.id ?? null
    );
    useEffect(() => {
        if (!workspace && workspaceId) onProjectCreated(workspaceId);
    }, [workspace, workspaceId, onProjectCreated]);
    const [workspaceSandboxId, setWorkspaceSandboxId] = useState<string | null>(
        workspace?.sandboxId ?? null
    );
    const isJoining = pendingRequestId(workspace?.activeRequestId) !== null;
    const [messages, setMessages] = useState<Message[]>(() => {
        const saved = parseMessages(workspace?.messages);
        return isJoining ? saved : withoutUnanswered(saved);
    });
    /** A message that never got its answer. The chat puts it back in the box. */
    const [returnedMessage, setReturnedMessage] = useState<Message | null>(() =>
        isJoining ? null : unanswered(parseMessages(workspace?.messages))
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
    const [snapshots, setSnapshots] = useState<SavedVersion[]>(
        Array.isArray(workspace?.snapshots) ? workspace.snapshots : []
    );
    const [isRevertingSnapshot, setIsRevertingSnapshot] = useState(false);
    /** An older version on screen. The project itself stays as it is. */
    const [viewed, setViewed] = useState<{ number: number; fileData: FileData } | null>(null);
    const [openingVersion, setOpeningVersion] = useState<number | null>(null);
    const lookRef = useRef(0);
    const [isEdited, setIsEdited] = useState(() => isEditedByHand(parseMessages(workspace?.messages), workspace?.snapshots, workspace?.version));
    /** When the running build began, in this computer's time. */
    const [runStartedAt, setRunStartedAt] = useState<number | null>(null);


    const { credits = userCredits, plan = userPlan } = useAccount();
    useEffect(() => {
        // What the server just sent is newer than anything loaded earlier in this visit.
        publishAccount({ credits: userCredits, plan: userPlan });
    }, [userCredits, userPlan]);

    const [isGenerating, setIsGenerating] = useState(isJoining);
    const [statusLog, setStatusLog] = useState<StatusStep[]>(() =>
        isJoining ? [{ label: REJOINING, status: "running", kind: "status" }] : []
    );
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

    const activeRunRef = useRef<{ requestId: string; controller: AbortController } | null>(null);
    const inFlightRunRef = useRef(false);
    const hasLeftRef = useRef(false);

    // Track whether fileData was modified manually by the user (prevents auto-save spam on mount)
    const saverRef = useRef(new EditSaver<FileData>(workspace?.version ?? 1));
    const [freshBuild, setFreshBuild] = useState<FreshBuild | null>(null);

    /** Marks the build that may be repaired by itself, or ends that. */
    const markFresh = useCallback((id: string | null) => {
        const build = id ? { workspaceId: id, version: saverRef.current.knownVersion, at: Date.now() } : null;
        rememberFreshBuild(build);
        setFreshBuild(build);
    }, []);

    // Leaving the page stops watching a run, never the run itself.
    useEffect(() => {
        hasLeftRef.current = false;
        return () => {
            hasLeftRef.current = true;
            activeRunRef.current?.controller.abort();
        };
    }, []);

    // Refs to avoid stale closures in callbacks
    const messagesRef = useRef<Message[]>(messages);
    useEffect(() => {
        messagesRef.current = messages;
    }, [messages]);

    const workspaceIdRef = useRef<string | null>(workspaceId);
    useEffect(() => {
        workspaceIdRef.current = workspaceId;
    }, [workspaceId]);

    const flushEdits = useCallback(
        () =>
            saverRef.current.flush({
                read: () => fileDataRef.current,
                save: (data, version) => updateWorkspaceFileData(workspaceIdRef.current ?? "", userId, data, version),
            }),
        [fileDataRef, userId]
    );
    useEffect(() => {
        saverRef.current.setVersion(workspace?.version ?? 1);
    }, [workspace?.version]);
    const [failedSaves, setFailedSaves] = useState(0);

    /** Stores what was typed. Says so when it can't, because the person would lose it otherwise. */
    const saveEdits = useCallback(async (): Promise<boolean> => {
        const outcome = await flushEdits();
        if (outcome === "conflict") {
            toast.error("This project was changed in another tab, so your last edit isn't saved.", {
                id: SAVE_TOAST,
                description: "Copy your edit, then reload to continue with the newest version.",
                duration: Infinity,
                action: { label: "Reload", onClick: () => window.location.reload() },
            });
            return false;
        }
        if (outcome === "signed-out") {
            sessionEnded();
            setFailedSaves((count) => count + 1);
            return false;
        }
        if (outcome === "failed") {
            toast.error("Your last edit isn't saved yet. Keep this tab open, we'll keep trying.", { id: SAVE_TOAST, duration: Infinity });
            setFailedSaves((count) => count + 1);
            return false;
        }
        if (outcome === "saved") {
            toast.dismiss(SAVE_TOAST);
            setFailedSaves(0);
        }
        return true;
    }, [flushEdits]);

    // Signed in again on this page: whatever couldn't be saved goes now, not at the next retry.
    const isSignedIn = useSession().status === "signed-in";
    useEffect(() => {
        if (isSignedIn && saverRef.current.dirty) void saveEdits();
    }, [isSignedIn, saveEdits]);

    // Save hand edits after a short pause in typing. A build saves its own result.
    useEffect(() => {
        if (!workspaceId || !fileData || isGenerating || isImproving || !saverRef.current.dirty) return;
        const timeout = setTimeout(() => void saveEdits(), Math.min(3000 * 2 ** failedSaves, 60_000));
        return () => clearTimeout(timeout);
    }, [fileData, workspaceId, isGenerating, isImproving, failedSaves, saveEdits]);

    // Leaving within that pause must not lose the edit.
    useEffect(() => {
        const saver = saverRef.current;
        const onHide = () => {
            if (document.visibilityState === "hidden" && saver.dirty) void flushEdits();
        };
        const onLeave = (event: BeforeUnloadEvent) => {
            if (!saver.dirty) return;
            void flushEdits();
            event.preventDefault();
        };
        document.addEventListener("visibilitychange", onHide);
        window.addEventListener("beforeunload", onLeave);
        return () => {
            document.removeEventListener("visibilitychange", onHide);
            window.removeEventListener("beforeunload", onLeave);
            toast.dismiss(SAVE_TOAST);
            if (saver.dirty) void flushEdits();
        };
    }, [flushEdits]);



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

    const refreshAccount = useCallback(async () => {
        const account = await getUserCreditInfo().catch(() => null);
        if (account) publishAccount(account);
        return account;
    }, []);

    /** Shows a result that was saved while this page wasn't looking. */
    const showSaved = useCallback(
        async (id: string): Promise<boolean> => {
            for (let attempt = 0; attempt < 5; attempt++) {
                if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
                const res = await fetch(`/api/workspace/${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
                const data = res?.ok ? await res.json().catch(() => null) : null;
                if (!data?.workspace) continue;
                saverRef.current.reset();
                setWorkspaceId(id);
                window.history.replaceState(null, "", `/workspace?id=${id}`);
                setMessages(sanitizeMessagesForPersistence(parseMessages(data.workspace.messages)));
                snapToAuthoritative(parseFileData(data.workspace.fileData));
                if (typeof data.workspace.version === "number") saverRef.current.setVersion(data.workspace.version);
                if (Array.isArray(data.workspace.snapshots)) setSnapshots(data.workspace.snapshots);
                setIsEdited(isEditedByHand(parseMessages(data.workspace.messages), data.workspace.snapshots, data.workspace.version));
                if (typeof data.workspace.sandboxId === "string" || data.workspace.sandboxId === null) {
                    setWorkspaceSandboxId(data.workspace.sandboxId);
                }
                if (typeof data.credits === "number") publishAccount({ credits: data.credits });
                return true;
            }
            return false;
        },
        [snapToAuthoritative]
    );

    /**
     * Shows a run until it ends, whether this page started it or joined it later.
     * Resolves to false when the message was taken back, so whoever typed it can put it in the box again.
     */
    const watchRun = useCallback(
        async (run: WatchedRun): Promise<boolean> => {
            const controller = new AbortController();
            activeRunRef.current = { requestId: run.requestId, controller };
            const timer = createRunTimer();
            let mode = run.mode;
            let thinking = "";
            let { isAutomatic = false } = run;
            markFresh(null);

            const takeBack = () => {
                cancelRun(run.filesBefore);
                setMessages(run.messagesBefore);
            };

            const onEvent = (event: RunEvent) => {
                timer.markOnce("firstEvent");
                if (event.type === "run_started") {
                    if (run.start) return;
                    // Joined later: the project doesn't hold this message until the build is saved.
                    const message = event.message as Message | undefined;
                    mode = event.mode === "improve" ? "improve" : mode;
                    setIsImproving(mode === "improve");
                    setIsGenerating(mode !== "improve");
                    if (!message) return;
                    run.onMessage?.(message);
                    isAutomatic = isAutoRepair(message);
                    if (mode !== "improve") mode = modeOf(message.content, run.filesBefore);
                    setLiveRunMode(mode);
                    setMessages([
                        ...run.messagesBefore,
                        message,
                        ...(mode === "improve" ? [{ role: "assistant" as const, content: "" }] : []),
                    ]);
                } else if (event.type === "workspace_created" && typeof event.workspaceId === "string") {
                    workspaceIdRef.current = event.workspaceId;
                    setWorkspaceId(event.workspaceId);
                    rememberRun({ requestId: run.requestId, workspaceId: event.workspaceId, text: run.text ?? "" });
                    window.history.replaceState(null, "", `/workspace?id=${event.workspaceId}`);
                } else if (event.type === "plan" && event.plan) {
                    updateLivePlan(event.plan as AgentPlanData);
                } else if (event.type === "status") {
                    // Gemini thought label / structured agent step
                    pushStep(String(event.message), event.kind as AgentEventKind, event.meta as StatusStepMeta);
                } else if (event.type === "thought" && typeof event.text === "string") {
                    appendThoughtDetail(typeof event.heading === "string" ? event.heading : null, event.text);
                } else if (event.type === "thinking") {
                    // Live reasoning/tool status text from improve agent
                    thinking += String(event.text ?? "");
                    setMessages((prev) => [...prev.slice(0, -1), { role: "assistant", content: thinking }]);
                } else if (
                    (event.type === "file" || event.type === "file_patch") &&
                    typeof event.path === "string" &&
                    typeof event.code === "string"
                ) {
                    // Shown in Explorer and Editor at once. The saved files stay untouched until the run is done.
                    saverRef.current.reset();
                    timer.markOnce("firstFile");
                    enqueueStreamedFile(event.path, event.code);
                    pushStep(`${event.type === "file" ? "Writing" : "Editing"} ${event.path}`, "file", {
                        filePath: event.path,
                        lineCount: event.code.split("\n").length,
                        ...(typeof event.reason === "string" ? { detail: event.reason } : {}),
                    });
                }
            };

            const showResult = (event: RunEvent) => {
                completeSteps();
                saverRef.current.reset();
                // Finalize authoritative files for E2B/ZIP/DB while animation converges cleanly
                finalizeAuthoritative(event.fileData as FileData);
                if (typeof event.version === "number") saverRef.current.setVersion(event.version);
                if (Array.isArray(event.snapshots)) setSnapshots(event.snapshots);
                setIsEdited(false);
                publishAccount({ credits: event.creditsRemaining as number });
                const agentProcess =
                    (event.agentProcess as AgentProcessData | undefined) ||
                    (statusLogRef.current.length > 0
                        ? {
                              mode,
                              ...(livePlanRef.current ? { plan: livePlanRef.current } : {}),
                              steps: statusLogRef.current.map((s) => ({ ...s, status: "done" as const })),
                              ...(liveReasoningRef.current ? { reasoningText: liveReasoningRef.current } : {}),
                          }
                        : undefined);
                const reply: Message = {
                    role: "assistant",
                    content: String((mode === "improve" ? event.summary : event.assistantMessage) ?? ""),
                    ...(agentProcess ? { agentProcess } : {}),
                };
                // While improving, the last message is a placeholder for the reply.
                setMessages((prev) => sanitizeMessagesForPersistence([...(mode === "improve" ? prev.slice(0, -1) : prev), reply]));
                if (typeof event.workspaceId !== "string") return;
                timer.mark("done");
                timer.flush({ workspaceId: event.workspaceId, requestId: run.requestId });
                setWorkspaceId(event.workspaceId);
                if (!isAutomatic) markFresh(event.workspaceId);
                setMobileView("preview");
                window.history.replaceState(null, "", `/workspace?id=${event.workspaceId}`);
            };

            try {
                const { start } = run;
                const end = await followRun({
                    requestId: run.requestId,
                    ...(start
                        ? {
                              start: async (signal) => {
                                  const response = await start(signal);
                                  timer.markOnce("response");
                                  return response;
                              },
                          }
                        : {}),
                    onEvent,
                    onConnection: (state) =>
                        pushStep(state === "lost" ? "Connection lost. Reconnecting…" : "Connected again", "status"),
                    // The earliest answer is the truest: every delay makes a run look younger.
                    onElapsed: (elapsedMs) => {
                        const began = Date.now() - elapsedMs;
                        setRunStartedAt((known) => (known === null ? began : Math.min(known, began)));
                    },
                    signal: controller.signal,
                });
                // Leaving the page only stops watching. The build goes on and is there on return.
                if (end.type === "left" && hasLeftRef.current) return true;
                if (end.type === "refused") {
                    if (!isAutomatic || run.isClicked) await explainRefusal(end.response, "This can't run right now. Please try again.");
                    takeBack();
                    return false;
                }

                forgetRun();
                if (end.type === "done") {
                    showResult(end.event);
                    return true;
                }
                if (end.type === "saved") {
                    if (await showSaved(end.workspaceId)) {
                        if (isAutoRepair(messagesRef.current.findLast((m) => m.role === "user"))) return true;
                        markFresh(end.workspaceId);
                        toast.success("Your build finished and is saved.");
                        return true;
                    }
                    takeBack();
                    toast.error("Your build is saved, but it can't be loaded right now. Reload the page in a moment.");
                    return true;
                }
                takeBack();
                if (end.type === "left") return true;
                // The error and its button are still there.
                if (isAutomatic && !run.isClicked) return false;
                if (end.type === "error") toast.error(end.message);
                else if (end.type === "lost") {
                    toast.error("The server restarted during this build. Your credits are back and so is your message, so you can send it again.");
                } else toast.info("This build ended before it was finished. Your message is back in the box.");
                // The server settles the credits right after it reports the end.
                window.setTimeout(() => void refreshAccount(), 1500);
                return false;
            } finally {
                activeRunRef.current = null;
                inFlightRunRef.current = false;
                setIsGenerating(false);
                setIsImproving(false);
                setRunStartedAt(null);
                updateStatusLog([]);
                updateLivePlan(null);
                updateLiveReasoning("");
            }
        },
        [appendThoughtDetail, cancelRun, completeSteps, enqueueStreamedFile, finalizeAuthoritative, markFresh, pushStep, refreshAccount, showSaved, updateLivePlan, updateLiveReasoning, updateStatusLog]
    );

    /** Back to the newest version, for good or because a build is about to change it. */
    const closeVersion = useCallback(() => {
        lookRef.current++;
        setOpeningVersion(null);
        setViewed(null);
    }, []);

    const handleGenerate = useCallback(
        async (
            prompt: string,
            attachmentOrUrl?: AttachedFile[] | string,
            displayContent?: string,
            options?: { useWebSearch?: boolean; requestId?: string } & RepairOptions
        ): Promise<boolean> => {
            if (inFlightRunRef.current || isGenerating || isImproving) return false;
            const filesBefore = fileDataRef.current;
            const mode = modeOf(prompt, filesBefore);
            const cost = ACTION_COST[mode === "generate" ? "new_site" : mode === "fix" ? "fix" : "change"];
            if (!options?.automatic && credits < cost) {
                refuseForCredits(cost, credits);
                return false;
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

            const messagesBefore = messagesRef.current;
            const currentWorkspaceId = workspaceIdRef.current;

            closeVersion();
            setMessages([...messagesBefore, userMessage]);
            setIsGenerating(true);
            setRunStartedAt(Date.now());
            setLiveRunMode(mode);
            updateLivePlan(null);
            updateLiveReasoning("");
            updateStatusLog([{ label: "Thinking…", status: "running", kind: "thought" }]);
            beginRun(filesBefore);

            // The server builds on the saved code. Without the last edit it would charge for work on an old version.
            if (currentWorkspaceId && !(await saveEdits())) {
                cancelRun(filesBefore);
                setMessages(messagesBefore);
                inFlightRunRef.current = false;
                setIsGenerating(false);
                updateStatusLog([]);
                return false;
            }

            const requestId = options?.requestId ?? newRequestId();
            const text = displayContent ?? prompt;
            rememberRun({ requestId, workspaceId: currentWorkspaceId, text });
            const body = JSON.stringify({
                requestId,
                ...(currentWorkspaceId
                    ? { workspaceId: currentWorkspaceId, version: saverRef.current.knownVersion, message: userMessage }
                    : { workspaceId: null, messages: [...messagesBefore, userMessage], fileData: filesBefore }),
                ...(options?.useWebSearch ? { useWebSearch: true } : {}),
                ...(options?.automatic ? { automatic: true } : {}),
            });
            return watchRun({
                requestId,
                mode,
                isAutomatic: options?.automatic,
                isClicked: options?.isClicked,
                text,
                filesBefore,
                messagesBefore,
                start: (signal) =>
                    fetch("/api/gen-ai-code", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        signal,
                        body,
                    }),
            });
        },
        [beginRun, cancelRun, closeVersion, credits, fileDataRef, isGenerating, isImproving, saveEdits, updateLivePlan, updateLiveReasoning, updateStatusLog, watchRun]
    );

    const handleImprove = useCallback(
        async (
            userRequest: string,
            options?: { displayContent?: string; useWebSearch?: boolean }
        ): Promise<boolean> => {
            if (inFlightRunRef.current || isGenerating || isImproving) return false;
            if (credits < ACTION_COST.polish) {
                refuseForCredits(ACTION_COST.polish, credits);
                return false;
            }
            const currentWorkspaceId = workspaceIdRef.current;
            // Read fileData from ref — never stale, never causes recreating this fn
            const filesBefore = fileDataRef.current;
            if (!currentWorkspaceId || !filesBefore) return false;

            inFlightRunRef.current = true;
            closeVersion();
            setRunStartedAt(Date.now());
            setIsImproving(true);
            setLiveRunMode("improve");
            updateLivePlan(null);
            updateLiveReasoning("");
            updateStatusLog([{ label: "Zephyre agent starting…", status: "running", kind: "thought" }]);
            beginRun(filesBefore);

            const cleanDisplay = options?.displayContent?.trim();
            const messagesBefore = messagesRef.current;
            setMessages([
                ...messagesBefore,
                { role: "user", content: cleanDisplay || userRequest },
                { role: "assistant", content: "" }, // placeholder, updated live
            ]);

            if (!(await saveEdits())) {
                cancelRun(filesBefore);
                setMessages(messagesBefore);
                inFlightRunRef.current = false;
                setIsImproving(false);
                updateStatusLog([]);
                return false;
            }

            const requestId = newRequestId();
            const text = cleanDisplay || userRequest;
            rememberRun({ requestId, workspaceId: currentWorkspaceId, text });
            const body = JSON.stringify({
                workspaceId: currentWorkspaceId,
                version: saverRef.current.knownVersion,
                requestId,
                userRequest,
                ...(cleanDisplay ? { displayContent: cleanDisplay } : {}),
                ...(typeof options?.useWebSearch === "boolean" ? { useWebSearch: options.useWebSearch } : {}),
            });
            return watchRun({
                requestId,
                mode: "improve",
                text,
                filesBefore,
                messagesBefore,
                start: (signal) =>
                    fetch("/api/improve", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        signal,
                        body,
                    }),
            });
        },
        [beginRun, cancelRun, closeVersion, credits, fileDataRef, isGenerating, isImproving, saveEdits, updateLivePlan, updateLiveReasoning, updateStatusLog, watchRun]
    );

    // Opened while a build is going, for example after a refresh: join it instead of losing sight of it.
    useEffect(() => {
        if (!workspace) return;
        const remembered = rememberedRun(workspace.id);
        const isSaved = remembered?.requestId === workspace.activeRequestId;
        const requestId = pendingRequestId(workspace.activeRequestId) ?? (isSaved ? null : remembered?.requestId);
        if (!requestId) {
            if (remembered) forgetRun();
            const fresh = recallFreshBuild(workspace.id, workspace.version ?? 1);
            const timer = setTimeout(() => setFreshBuild(fresh), 0);
            return () => clearTimeout(timer);
        }
        // One tick later, because React mounts twice in development.
        const timer = setTimeout(async () => {
            if (inFlightRunRef.current) return;
            inFlightRunRef.current = true;
            let message: Message | undefined;
            setIsGenerating(true);
            updateStatusLog([{ label: REJOINING, status: "running", kind: "status" }]);
            beginRun(fileDataRef.current);
            const isGoingWell = await watchRun({
                requestId,
                mode: modeOf("", fileDataRef.current),
                text: remembered?.text,
                filesBefore: fileDataRef.current,
                messagesBefore: withoutUnanswered(messagesRef.current),
                onMessage: (sent) => (message = sent),
            });
            // Someone who typed something gets it back. The report of a repair isn't theirs.
            if (isGoingWell || isAutoRepair(message) || remembered?.text.startsWith(AUTO_REPAIR_LABEL)) return;
            setReturnedMessage(message ?? (remembered?.text ? { role: "user", content: remembered.text } : unanswered(messagesRef.current)));
        }, 0);
        return () => clearTimeout(timer);
        // Only what the page was opened with counts.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Ends the run on the server too, wherever it was started from.
    const handleStop = useCallback(async () => {
        const run = activeRunRef.current;
        if (!run) return;
        run.controller.abort();
        if (!(await stopRun(run.requestId))) {
            toast.error("Stop didn't reach the server, so this build may still finish. Reload the page to see it.");
            return;
        }
        if (inFlightRunRef.current) return;
        const account = await refreshAccount();
        if (account && account.credits < credits) {
            toast.info(`This run was charged. After code appears, ${FREE_STOPS_PER_DAY} stops a day are free.`);
        }
    }, [credits, refreshAccount]);

    const handleFilePatch = useCallback(
        (patches: FileData, options?: { replaceFiles?: boolean }) => {
            saverRef.current.touch();
            setIsEdited(true);
            markFresh(null);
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
        [applyManualFilePatch, markFresh]
    );


    const toggleMobileView = useCallback(() => {
        setMobileView((prev) => (prev === "chat" ? "preview" : "chat"));
    }, [setMobileView]);

    const openCodePanel = useCallback((tab: CodePanelTab) => {
        setCodeTab(tab);
        setMobileView("preview");
    }, []);

    const openVersion = useCallback(
        async (number: number, tab: "preview" | "code") => {
            if (number === countVersions(messagesRef.current)) {
                closeVersion();
                openCodePanel(tab);
                return;
            }
            if (number === viewed?.number) return openCodePanel(tab);
            // Only the version asked for last is shown.
            const look = ++lookRef.current;
            setOpeningVersion(number);
            try {
                const res = await fetch(`/api/workspace/${encodeURIComponent(workspaceIdRef.current ?? "")}/versions/${number}`, { cache: "no-store" });
                if (look !== lookRef.current) return;
                if (res.status === 401) return sessionEnded();
                const data = await res.json();
                if (look !== lookRef.current) return;
                const files = res.ok ? parseFileData(data) : null;
                if (!files) {
                    toast.error(data?.message || "This version can't be opened.");
                    return;
                }
                setViewed({ number, fileData: files });
                openCodePanel(tab);
            } catch {
                if (look === lookRef.current) toast.error("This version couldn't be loaded. Check your connection and try again.");
            } finally {
                if (look === lookRef.current) setOpeningVersion(null);
            }
        },
        [closeVersion, openCodePanel, viewed?.number]
    );

    const handleGoBack = useCallback(
        async (number: number) => {
            const currentId = workspaceIdRef.current;
            if (!currentId || inFlightRunRef.current || isRevertingSnapshot) return;
            setIsRevertingSnapshot(true);
            try {
                if (!(await saveEdits())) return;
                const res = await goBackToVersion(currentId, number, saverRef.current.knownVersion);
                if (res.conflict) {
                    toast.error(res.error, { duration: 10_000, action: { label: "Reload", onClick: () => window.location.reload() } });
                    return;
                }
                if (!res.success || !res.fileData) return explainFailure(res, "Couldn't go back to this version.");
                saverRef.current.reset();
                if (typeof res.version === "number") saverRef.current.setVersion(res.version);
                snapToAuthoritative(res.fileData);
                setSnapshots(res.snapshots ?? []);
                setMessages((chat) => chatUpTo(chat, number) ?? chat);
                setIsEdited(false);
                markFresh(null);
                closeVersion();
                toast.success(`You're on V${number} now.`);
            } catch {
                // The answer got lost, so only the server knows whether it happened.
                if (await showSaved(currentId)) {
                    closeVersion();
                    toast.info("The connection dropped. This is your project as it is saved now.");
                } else toast.error("Zephyre can't be reached. Reload the page to see your project as it is saved.");
            } finally {
                setIsRevertingSnapshot(false);
            }
        },
        [closeVersion, isRevertingSnapshot, markFresh, saveEdits, showSaved, snapToAuthoritative]
    );

    const lastRun = useMemo(
        () => messages.findLast((message) => message.agentProcess)?.agentProcess ?? null,
        [messages]
    );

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
                            returnedMessage={returnedMessage}
                            onGenerate={handleGenerate}
                            onStop={handleStop}
                            workspaceId={workspaceId}
                            instructions={workspace?.instructions}
                            appTitle={fileData?.title ?? workspace?.title ?? null}
                            onToggleView={toggleMobileView}
                            onToggleCollapse={() => setIsChatOpen(false)}
                            files={fileData?.files}
                            runStartedAt={runStartedAt}
                            versions={snapshots}
                            viewedVersion={viewed?.number ?? null}
                            openingVersion={openingVersion}
                            isEdited={isEdited}
                            isGoingBack={isRevertingSnapshot}
                            onOpenVersion={openVersion}
                            onCloseVersion={closeVersion}
                            onGoBack={handleGoBack}
                            selectedTarget={selectedTarget}
                            onClearTarget={() => setSelectedTarget(null)}
                            plan={plan}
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
                        viewedVersion={viewed?.number ?? null}
                        workspaceId={workspaceId}
                        workspaceSandboxId={workspaceSandboxId}
                        fileData={viewed?.fileData ?? visualFileData}
                        authoritativeFileData={viewed?.fileData ?? fileData}
                        streamingPaths={streamingPaths}
                        activeStreamingFile={activeStreamingFile}
                        streamRunId={streamRunId}
                        onVisualCodeVisibilityChange={(isVisible) => setPauseVisualRepaints(!isVisible)}
                        isGenerating={isGenerating}
                        statusLog={statusLog}
                        onImprove={handleImprove}
                        freshBuild={freshBuild}
                        onFixError={(error, displayMessage, options) => {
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
                            return handleGenerate(prompt, undefined, display, options);
                        }}
                        onFilePatch={handleFilePatch}
                        appTitle={fileData?.title ?? workspace?.title ?? null}
                        isImproving={isImproving}
                        plan={plan}
                        credits={credits}
                        onToggleView={toggleMobileView}
                        isChatOpen={isChatOpen}
                        onToggleChat={() => setIsChatOpen(true)}
                        onInspectElement={(target) => {
                            setSelectedTarget(target);
                            setMobileView("chat");
                        }}
                        isRevertingSnapshot={isRevertingSnapshot}
                    />
                </div>
            </div>
        </>
    );
}


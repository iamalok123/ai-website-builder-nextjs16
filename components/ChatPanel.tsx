"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useUser } from "@clerk/nextjs";
import {
    ArrowLeft,
    ArrowUp,
    Loader2,
    X,
    Sparkles,
    Square,
    ExternalLink,
    PanelLeftClose,
    FileCode,
    Crosshair,
    Wrench,
    AlertCircle,
    Globe,
    Compass,
    ChevronDown,
    Check,
} from "lucide-react";
import { ZephyreAuroraOrb } from "@/components/OrbitalRingLoader";
import { AgentProcessCard } from "@/components/ai-elements/agent-process-card";
import { isDiagnosticPrompt } from "@/lib/error-fixer";
import { cn } from "@/lib/utils";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PricingModal } from "@/components/PricingModal";
import { ThemeToggle } from "@/components/ThemeToggle";
import type {
    AgentPlanData,
    AgentRunMode,
    Message,
    StatusStep,
    AttachedFile,
} from "@/types/workspace";
import {
    processFileAttachment,
    validateAttachment,
    formatFileSize,
    MAX_ATTACHMENTS_PER_REQUEST,
} from "@/lib/file-attachments";
import { AttachmentPlusMenu } from "@/components/AttachmentPlusMenu";
import { getSupabaseClient } from "@/lib/supabase-client";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";

interface DiagnosticDetails {
    category: string;
    filePath: string;
    lineCol: string;
    message: string;
}

function getDiagnosticDetails(msg: Message): DiagnosticDetails {
    let rawLoc = "";
    let category = "Runtime";
    let errorMsg = "";

    const content = msg.content || "";
    const displayContent = msg.displayContent || "";

    if (content.includes("Location:") || content.includes("🚨 DIAGNOSTIC ERROR REPORT")) {
        const locM = content.match(/Location:\s*([^\n]+)/i);
        const catM = content.match(/Category:\s*([^\n]+)/i);
        const errM = content.match(/Error Message:\s*([^\n]+)/i);
        if (locM) rawLoc = locM[1].trim();
        if (catM) category = catM[1].trim();
        if (errM) errorMsg = errM[1].trim();
    }

    if ((!rawLoc || !errorMsg) && displayContent.startsWith("🔧 Fix")) {
        const fixPrefix = displayContent.match(/^🔧\s*Fix\s+(?:(compile|runtime)\s+error\s+in\s+)?/i);
        if (fixPrefix) {
            if (fixPrefix[1]) category = fixPrefix[1];
            const rest = displayContent.slice(fixPrefix[0].length);
            const colonIdx = rest.search(/:\s+(?!\d+)/);
            if (colonIdx !== -1) {
                if (!rawLoc) rawLoc = rest.slice(0, colonIdx).trim();
                if (!errorMsg) errorMsg = rest.slice(colonIdx + 1).trim();
            } else {
                const simpleIdx = rest.indexOf(": ");
                if (simpleIdx !== -1) {
                    if (!rawLoc) rawLoc = rest.slice(0, simpleIdx).trim();
                    if (!errorMsg) errorMsg = rest.slice(simpleIdx + 2).trim();
                } else if (!errorMsg) {
                    errorMsg = rest.trim();
                }
            }
        }
    }

    if (!errorMsg && displayContent) {
        errorMsg = displayContent.replace(/^🔧\s*Fix\s+/i, "");
    }

    let filePath = "Application";
    let lineCol = "";
    if (rawLoc) {
        let s = rawLoc.trim();
        // Remove E2B or external host / origin
        s = s.replace(/^https?:\/\/[^\/]+\//, "");
        // Remove container app prefix
        s = s.replace(/^\/?home\/user\/app\//, "");
        s = s.replace(/^\/+/, "");
        // Remove query parameters
        s = s.replace(/\?[a-zA-Z0-9_=&.-]+/, "");

        const parenM = s.match(/\((?:Line\s*(\d+))?(?:,?\s*Column\s*(\d+))?\)/i);
        if (parenM) {
            const l = parenM[1];
            const c = parenM[2];
            if (l && c) lineCol = `L${l}:${c}`;
            else if (l) lineCol = `L${l}`;
            s = s.replace(parenM[0], "").trim();
        } else {
            const colonM = s.match(/:(\d+)(?::(\d+))?$/);
            if (colonM) {
                const l = colonM[1];
                const c = colonM[2];
                if (l && c) lineCol = `L${l}:${c}`;
                else if (l) lineCol = `L${l}`;
                s = s.slice(0, colonM.index).trim();
            }
        }
        s = s.replace(/[:,\s]+$/, "");
        filePath = s || "Application";
    }

    let cleanMsg = errorMsg.replace(/^\[plugin:[^\]]+\]\s*(?:\/home\/user\/app\/|\/)?(?:[^\s:]+:\s*)?/i, "");
    cleanMsg = cleanMsg.replace(/^[%:\s]+/, "").trim();

    return {
        category: category.toLowerCase().includes("compile") ? "Compile Error" : "Runtime Error",
        filePath,
        lineCol,
        message: cleanMsg || errorMsg || "Exception detected during execution",
    };
}

function DiagnosticCard({ msg }: { msg: Message }) {
    const details = getDiagnosticDetails(msg);

    return (
        <div className="w-full min-w-0 overflow-hidden rounded-2xl rounded-br-sm border border-z-bad/30 bg-z-surface backdrop-blur-md shadow-xl text-left">
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-z-bad/15 bg-z-bad/10 px-3.5 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-z-bad/20 text-z-bad">
                        <Wrench className="h-3 w-3" />
                    </span>
                    <span className="text-xs font-semibold tracking-wide text-z-bad truncate">
                        Auto-Fix Request
                    </span>
                </div>
                <span className="shrink-0 rounded-full border border-z-bad/30 bg-z-bad/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-z-bad">
                    {details.category}
                </span>
            </div>

            {/* Content Body */}
            <div className="p-3 sm:p-3.5 space-y-2.5 min-w-0">
                {/* File & Line row */}
                <div className="flex items-center justify-between gap-2 rounded-lg bg-z-sunken border border-z-line px-2.5 py-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <FileCode className="h-3.5 w-3.5 shrink-0 text-z-bad" />
                        <span className="font-mono text-xs text-z-ink truncate" title={details.filePath}>
                            {details.filePath}
                        </span>
                    </div>
                    {details.lineCol && (
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-z-bad bg-z-bad/15 border border-z-bad/25 rounded px-1.5 py-0.5">
                            {details.lineCol}
                        </span>
                    )}
                </div>

                {/* Error message block */}
                <div className="rounded-lg bg-z-sunken border border-z-bad/20 p-2.5 min-w-0">
                    <div className="flex items-start gap-2 min-w-0">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-z-bad mt-0.5" />
                        <p className="font-mono text-[12px] leading-relaxed text-z-bad wrap-break-word select-text min-w-0 flex-1">
                            {details.message}
                        </p>
                    </div>
                </div>

                {/* Status / Footer */}
                <div className="flex items-center justify-between pt-0.5 text-[11px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <span className="relative flex h-2 w-2 shrink-0">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-z-bad opacity-75"></span>
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-z-bad"></span>
                        </span>
                        <span className="text-z-muted truncate">AI auto-repair in progress…</span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] uppercase text-z-bad font-medium">
                        Auto Recovery
                    </span>
                </div>
            </div>
        </div>
    );
}




interface ChatPanelProps {
    messages: Message[];
    isGenerating: boolean;
    isImproving: boolean;
    statusLog: StatusStep[];
    livePlan?: AgentPlanData | null;
    liveReasoning?: string;
    liveRunMode?: AgentRunMode;
    credits: number;
    initialPrompt: string | null;
    onGenerate: (
        prompt: string,
        attachmentOrUrl?: AttachedFile[] | string,
        displayContent?: string,
        options?: { useWebSearch?: boolean }
    ) => Promise<void>;
    onStop: () => void;
    userId: string;
    workspaceId: string | null;
    appTitle: string | null;
    onToggleView: () => void;
    onToggleCollapse?: () => void;
    selectedTarget?: string | null;
    onClearTarget?: () => void;
    isProUser?: boolean;
    workspaceFilePaths?: string[];
}

interface ResearchProgressState {
    latestThought?: string | null;
    searchQueries?: string[];
    fetchedUrls?: string[];
    stepCount?: number;
}

interface ResearchSourceItem {
    title: string;
    url: string;
}

export function ChatPanel({
    messages,
    isGenerating,
    isImproving,
    statusLog,
    livePlan = null,
    liveReasoning = "",
    liveRunMode = "generate",
    credits,
    initialPrompt,
    onGenerate,
    onStop,
    userId,
    workspaceId,
    appTitle,
    onToggleView,
    onToggleCollapse,
    selectedTarget,
    onClearTarget,
    isProUser = false,
    workspaceFilePaths,
}: ChatPanelProps) {
    const { user } = useUser();
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const [input, setInput] = useState("");
    const [pendingFiles, setPendingFiles] = useState<AttachedFile[]>([]);
    const [isUploading, setIsUploading] = useState(false);
    const [webSearchEnabled, setWebSearchEnabled] = useState(false);
    const [isResearching, setIsResearching] = useState(false);
    const [researchDepth, setResearchDepth] = useState<"standard" | "max">("standard");
    const [researchProgress, setResearchProgress] = useState<ResearchProgressState | null>(null);
    const [researchSources, setResearchSources] = useState<ResearchSourceItem[]>([]);
    const researchCancelledRef = useRef(false);
    const researchAbortRef = useRef<AbortController | null>(null);

    const hasAutoSubmittedRef = useRef(false);
    const hasShownNoCreditsToastRef = useRef(false);
    const noCredits = credits <= 0;

    // The last message is the live-streaming assistant placeholder during improve
    const lastMsg = messages[messages.length - 1];
    const isStreamingAssistant = isImproving && lastMsg?.role === "assistant";

    // Auto-resize textarea
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = Math.min(el.scrollHeight, 180) + "px";
    }, [input]);

    // Auto-scroll on new messages or streaming updates
    useEffect(() => {
        const el = scrollContainerRef.current;
        if (!el) return;
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }, [messages, isGenerating, isImproving]);

    useEffect(() => {
        if (hasAutoSubmittedRef.current || messages.length > 0) {
            return;
        }

        let hasPendingStoragePrompt = false;
        let pendingParsed: {
            prompt?: string;
            useWebSearch?: boolean;
            attachedFiles?: AttachedFile[];
        } | null = null;
        try {
            const pendingRaw =
                typeof window !== "undefined"
                    ? sessionStorage.getItem("zephyre_pending_project")
                    : null;
            if (pendingRaw) {
                pendingParsed = JSON.parse(pendingRaw) as {
                    prompt?: string;
                    useWebSearch?: boolean;
                    attachedFiles?: AttachedFile[];
                };
                hasPendingStoragePrompt = Boolean(pendingParsed?.prompt);
            }
        } catch { }

        const urlSearchFlag =
            typeof window !== "undefined" &&
            new URLSearchParams(window.location.search).get("webSearch") === "1";

        if (noCredits) {
            if ((hasPendingStoragePrompt || initialPrompt) && !hasShownNoCreditsToastRef.current) {
                hasShownNoCreditsToastRef.current = true;
                toast.error("You're out of credits. Upgrade your plan to generate this app.");
            }
            return;
        }

        // Check if there are pending files and prompt passed from the home screen.
        // Keep sessionStorage intact until generation completes (`done`) so a refresh mid-stream retains attachments.
        if (pendingParsed?.prompt) {
            hasAutoSubmittedRef.current = true;
            onGenerate(pendingParsed.prompt, pendingParsed.attachedFiles, undefined, {
                useWebSearch: Boolean(pendingParsed.useWebSearch || urlSearchFlag),
            });
            return;
        }

        if (initialPrompt) {
            hasAutoSubmittedRef.current = true;
            onGenerate(initialPrompt, undefined, undefined, {
                useWebSearch: urlSearchFlag,
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [noCredits]);

    useEffect(() => {
        return () => {
            researchCancelledRef.current = true;
            researchAbortRef.current?.abort();
            researchAbortRef.current = null;
        };
    }, []);

    const executeDeepResearchRequest = async (opts: {
        rawTopic: string;
        displayTopic?: string;
        depth: "standard" | "max";
    }) => {
        const cleanTopic = opts.rawTopic.split("\n\n=== Research Brief ===")[0].trim();
        const preservedTopic = (opts.displayTopic || cleanTopic).trim();
        if (!cleanTopic || isGenerating || isImproving || !isProUser) return;

        researchCancelledRef.current = false;
        researchAbortRef.current?.abort();
        const researchController = new AbortController();
        researchAbortRef.current = researchController;
        setIsResearching(true);
        setResearchProgress({
            latestThought:
                opts.depth === "max"
                    ? "Running deep Tavily web search & page extraction…"
                    : "Searching live web sources via Tavily…",
            searchQueries: [cleanTopic.slice(0, 120)],
            fetchedUrls: [],
            stepCount: 1,
        });

        try {
            const startRes = await fetch("/api/research", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: researchController.signal,
                body: JSON.stringify({
                    userId,
                    workspaceId: workspaceId ?? undefined,
                    topic: cleanTopic,
                    depth: opts.depth,
                    ...(pendingFiles.length > 0
                        ? { attachedFiles: pendingFiles.slice(0, 5) }
                        : {}),
                    ...(workspaceFilePaths && workspaceFilePaths.length > 0
                        ? {
                              workspaceContext: {
                                  title: appTitle ?? undefined,
                                  filePaths: workspaceFilePaths,
                              },
                          }
                        : {}),
                }),
            });
            if (!startRes.ok) {
                const err = await startRes.json().catch(() => null);
                toast.error(err?.message || "Research request failed");
                return;
            }
            const current = (await startRes.json()) as {
                status?: string;
                brief?: string | null;
                progress?: ResearchProgressState;
                sources?: ResearchSourceItem[];
                errorMessage?: string;
            };
            if (current.progress) {
                setResearchProgress(current.progress);
            }

            if (researchCancelledRef.current) return;

            if (current.status === "completed" && current.brief?.trim()) {
                const nextSources = Array.isArray(current.sources) ? current.sources : [];
                setResearchSources(nextSources);
                setInput(`${preservedTopic}\n\n=== Research Brief ===\n${current.brief.trim()}`);
                toast.success(
                    `Research brief added${
                        nextSources.length > 0 ? ` (${nextSources.length} cited sources)` : ""
                    } — review or press Enter to build.`
                );
            } else {
                toast.error(
                    current.errorMessage ||
                        "Research did not complete cleanly. Try refining your topic."
                );
            }
        } catch (err) {
            if (!researchCancelledRef.current && !(err instanceof DOMException && err.name === "AbortError")) {
                toast.error("Unable to run deep research right now.");
            }
        } finally {
            if (researchAbortRef.current === researchController) {
                researchAbortRef.current = null;
            }
            setIsResearching(false);
            setResearchProgress(null);
        }
    };

    const handleDeepResearch = async () => {
        if (isResearching) {
            researchCancelledRef.current = true;
            researchAbortRef.current?.abort();
            researchAbortRef.current = null;
            setIsResearching(false);
            setResearchProgress(null);
            return;
        }

        const topic = input.trim();
        if (!topic || isGenerating || isImproving || !isProUser) return;

        await executeDeepResearchRequest({
            rawTopic: topic,
            depth: researchDepth,
        });
    };

    const handleSubmit = async () => {
        const trimmed = input.trim();
        if (!trimmed || isGenerating || isImproving || isResearching) return;
        if (noCredits) {
            toast.error("You're out of credits. Upgrade your plan to keep building.");
            return;
        }
        const toSend = [...pendingFiles];
        const useSearch = webSearchEnabled;
        const finalPrompt = selectedTarget
            ? `[Target Component/Element: ${selectedTarget}]\n${trimmed}`
            : trimmed;
        setInput("");
        setPendingFiles([]);
        onClearTarget?.();
        await onGenerate(finalPrompt, toSend, undefined, {
            useWebSearch: useSearch,
        });
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSubmit();
        }
    };

    const handleFilesSelected = async (files: File[]) => {
        if (!files.length) return;

        if (pendingFiles.length + files.length > MAX_ATTACHMENTS_PER_REQUEST) {
            toast.error(`You can attach up to ${MAX_ATTACHMENTS_PER_REQUEST} files per prompt.`);
            return;
        }

        setIsUploading(true);
        const supabase = getSupabaseClient();

        for (const file of files) {
            const check = validateAttachment(file);
            if (!check.valid) {
                toast.error(check.error);
                continue;
            }

            try {
                const processed = await processFileAttachment(file, {
                    supabaseClient: supabase,
                    userId,
                    workspaceId: workspaceId ?? undefined,
                });
                setPendingFiles((prev) => [...prev, processed]);
            } catch (error) {
                const message = error instanceof Error ? error.message : "Failed to attach file";
                toast.error(message);
            }
        }

        setIsUploading(false);
    };

    const removePendingFile = (idx: number) => {
        setPendingFiles((prev) => prev.filter((_, i) => i !== idx));
    };

    const canSubmit =
        input.trim().length > 0 && !isGenerating && !isImproving && !isResearching && !noCredits;

    return (
        <div className="flex h-full w-full shrink-0 flex-col border-b border-z-line bg-z-canvas md:border-b-0">
            {/* Header */}
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-z-line px-3.5 sm:px-4">
                <div className="flex min-w-0 items-center gap-2">
                    <Link
                        href="/projects"
                        aria-label="Back to your projects"
                        title="Your projects"
                        className="-ml-1.5 grid size-8 shrink-0 place-items-center rounded-lg text-z-muted transition-colors hover:bg-z-sunken hover:text-z-ink"
                    >
                        <ArrowLeft className="size-4" />
                    </Link>
                    <h2 className="truncate font-display text-base font-medium tracking-[-0.01em] text-z-ink">
                        {appTitle || "New project"}
                    </h2>
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    <PricingModal reason={noCredits ? "credits" : "upgrade"}>
                        <span
                            className={cn(
                                "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                                noCredits
                                    ? "bg-z-bad/15 text-z-bad hover:bg-z-bad/25"
                                    : "bg-z-sunken text-z-muted hover:bg-z-sunken hover:text-z-muted"
                            )}
                        >
                            {noCredits
                                ? "No credits · Upgrade"
                                : `${credits} credit${credits !== 1 ? "s" : ""}`}
                        </span>
                    </PricingModal>
                    <ThemeToggle className="size-8" />
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Show preview"
                        onClick={onToggleView}
                        className="h-8 w-8 text-z-ink hover:bg-z-sunken md:hidden"
                    >
                        <ExternalLink className="h-4 w-4" />
                    </Button>
                    {onToggleCollapse && (
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={onToggleCollapse}
                            title="Collapse Chat"
                            className="hidden md:flex h-8 w-8 text-z-muted hover:text-z-ink hover:bg-z-sunken rounded-lg shrink-0 transition-colors"
                        >
                            <PanelLeftClose className="h-4 w-4" />
                        </Button>
                    )}
                </div>
            </div>


            {/* Messages */}
            <div
                ref={scrollContainerRef}
                className="flex-1 min-h-0 overflow-y-auto px-3 py-4 overscroll-contain [-webkit-overflow-scrolling:touch] no-scrollbar scrollbar-none [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
                {messages.length === 0 && !isGenerating && (
                    <div className="flex h-full items-center justify-center">
                        <p className="text-center text-xs text-z-muted">
                            Describe what you want to build…
                        </p>
                    </div>
                )}

                <div className="space-y-4">
                    {messages.map((msg, i) => {
                        const isLast = i === messages.length - 1;
                        // This is the live-streaming assistant bubble during improve
                        const isLiveStream = isLast && isStreamingAssistant;
                        const isDiag = isDiagnosticPrompt(msg.content) || (typeof msg.displayContent === "string" && msg.displayContent.startsWith("🔧 Fix"));

                        return (
                            <div key={i}>
                                {msg.role === "user" ?

                                    // User Chat Interface
                                    (
                                        <div className="flex items-start justify-end gap-2.5">
                                            <div className={cn("space-y-1.5", isDiag ? "w-full min-w-0 max-w-[94%] sm:max-w-[88%]" : "max-w-[85%]")}>
                                                {msg.attachedFiles && msg.attachedFiles.length > 0 && (
                                                    <div className="flex flex-wrap gap-2 mb-1.5 justify-end">
                                                        {msg.attachedFiles.map((file, idx) => {
                                                            const isImageFile =
                                                                file.type.startsWith("image/") ||
                                                                /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name);
                                                            const imgSrc = file.url || (file.base64 ? `data:${file.type};base64,${file.base64}` : null);
                                                            return isImageFile && imgSrc ? (
                                                                // eslint-disable-next-line @next/next/no-img-element
                                                                <img
                                                                    key={idx}
                                                                    src={imgSrc}
                                                                    alt={file.name}
                                                                    className="max-h-36 max-w-xs rounded-lg object-cover border border-z-line"
                                                                />
                                                            ) : (
                                                                <div
                                                                    key={idx}
                                                                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-z-sunken border border-z-line text-xs text-z-ink font-mono"
                                                                >
                                                                    <FileCode className="h-3.5 w-3.5 text-z-accent-text shrink-0" />
                                                                    <span className="truncate max-w-35">{file.name}</span>
                                                                    <span className="text-[10px] text-z-muted">({formatFileSize(file.size)})</span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                                {!msg.attachedFiles?.length && msg.imageUrl && (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={msg.imageUrl}
                                                        alt="uploaded"
                                                        className="max-h-40 w-full rounded-lg object-cover"
                                                    />
                                                )}
                                                {isDiag ? (
                                                    <DiagnosticCard msg={msg} />
                                                ) : (
                                                    <div className="rounded-2xl rounded-br-sm bg-z-sunken px-4 py-3 sm:px-4 sm:py-3">
                                                        <p className="text-[14px] sm:text-[15px] leading-relaxed text-z-ink wrap-break-word">
                                                            {msg.displayContent || msg.content}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                            {user?.imageUrl ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={user.imageUrl}
                                                    alt={user.fullName ?? "You"}
                                                    className="mt-0.5 h-7 w-7 sm:h-7.5 sm:w-7.5 shrink-0 rounded-full"
                                                />
                                            ) : (
                                                <div className="mt-0.5 flex h-7 w-7 sm:h-7.5 sm:w-7.5 shrink-0 items-center justify-center rounded-full bg-z-sunken text-xs font-semibold text-z-muted">
                                                    {user?.firstName?.[0] ?? "U"}
                                                </div>
                                            )}
                                        </div>
                                    ) :

                                    // AI Chat Interface
                                    (
                                        <div className="flex items-start gap-2.5">
                                            <Image
                                                src="/favicon.svg"
                                                alt="Zephyre"
                                                width={28}
                                                height={28}
                                                className="mt-0.5 h-7 w-7 sm:h-7.5 sm:w-7.5 shrink-0 rounded-md"
                                            />
                                            <div className="min-w-0 flex-1 space-y-2.5 rounded-2xl rounded-tl-sm bg-z-surface px-4 py-3 sm:px-4 sm:py-3">
                                                {isLiveStream ? (
                                                    <div className="space-y-2.5">
                                                        <AgentProcessCard
                                                            isStreaming
                                                            processData={{
                                                                mode: "improve",
                                                                ...(livePlan ? { plan: livePlan } : {}),
                                                                steps: statusLog,
                                                                ...(liveReasoning ? { reasoningText: liveReasoning } : {}),
                                                            }}
                                                        />
                                                        {msg.content ? (
                                                            <p className="text-[13px] sm:text-sm leading-relaxed text-z-muted wrap-break-word whitespace-pre-wrap">
                                                                {msg.content}
                                                                <span className="ml-0.5 inline-block h-3.5 w-0.5 animate-[blink_1s_ease-in-out_infinite] bg-z-accent align-middle" />
                                                            </p>
                                                        ) : null}
                                                    </div>
                                                ) : (
                                                    <>
                                                        {msg.agentProcess ? (
                                                            <AgentProcessCard
                                                                processData={msg.agentProcess}
                                                            />
                                                        ) : null}
                                                        <div className="prose prose-sm dark:prose-invert max-w-none wrap-break-word text-[14px] sm:text-[15px] leading-relaxed text-z-ink [&_code]:rounded [&_code]:bg-z-sunken [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-z-ink [&_code]:text-[13px] [&_code]:break-all [&_li]:my-1 [&_p]:my-1.5 [&_pre]:overflow-x-auto! [&_pre]:whitespace-pre-wrap! [&_ul]:my-1.5">
                                                            <ReactMarkdown>{msg.content}</ReactMarkdown>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    )}
                            </div>
                        );
                    })}

                    {/* Live Plan & Chain of Thought — shown during /api/gen-ai-code runs */}
                    {isGenerating && (
                        <div className="flex items-start gap-2.5">
                            <Image
                                src="/favicon.svg"
                                alt="Zephyre"
                                width={28}
                                height={28}
                                className="mt-0.5 h-7 w-7 sm:h-7.5 sm:w-7.5 shrink-0 rounded-md"
                            />
                            <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-z-surface px-3.5 py-3 sm:px-4 sm:py-3.5">
                                <AgentProcessCard
                                    isStreaming
                                    processData={{
                                        mode: liveRunMode,
                                        ...(livePlan ? { plan: livePlan } : {}),
                                        steps: statusLog,
                                        ...(liveReasoning ? { reasoningText: liveReasoning } : {}),
                                    }}
                                />
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* No-credits upgrade banner */}
            {noCredits && (
                <div className="mx-3 mb-2 rounded-xl border border-z-bad/15 bg-z-bad/10 px-4 py-3">
                    <p className="mb-2 text-[12px] font-medium text-z-bad">
                        You&apos;ve used all your credits
                    </p>
                    <PricingModal reason="credits">
                        <span className="inline-flex h-8 items-center gap-1.5 rounded-full text-xs active:scale-95 cursor-pointer bg-z-accent text-z-accent-ink px-3">
                            <Sparkles className="h-3 w-3" />
                            Upgrade plan
                        </span>
                    </PricingModal>
                </div>
            )}

            {/* Input */}
            <div className="border-t border-z-line p-3 sm:p-3.5 shrink-0 bg-z-canvas">

                {/* Target Element Selected Chip */}
                {selectedTarget && (
                    <div className="flex items-center gap-1.5 mb-2.5">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-z-accent/15 border border-z-accent/30 text-xs font-mono text-z-accent-text">
                            <Crosshair className="h-3.5 w-3.5 text-z-accent-text" />
                            <span className="font-semibold text-z-accent-text">Targeting:</span>
                            <span className="max-w-50 truncate">{selectedTarget}</span>
                            <button
                                type="button"
                                onClick={onClearTarget}
                                className="ml-1 p-0.5 rounded hover:bg-z-accent/20 text-z-accent-text hover:text-z-ink transition-colors cursor-pointer"
                                title="Remove target"
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </div>
                    </div>
                )}

                {/* Uploaded Files Preview Row */}
                {pendingFiles.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2.5">
                        {pendingFiles.map((file, idx) => {
                            const isImageFile =
                                file.type.startsWith("image/") ||
                                /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name);
                            const thumbSrc = file.url || (file.base64 ? `data:${file.type};base64,${file.base64}` : null);
                            return (
                                <div
                                    key={idx}
                                    className="relative group flex items-center gap-1.5 p-1.5 pr-2.5 rounded-lg bg-z-sunken border border-z-line text-xs font-mono text-z-ink"
                                >
                                    {isImageFile && thumbSrc ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={thumbSrc}
                                            alt={file.name}
                                            className="h-7 w-7 rounded object-cover"
                                        />
                                    ) : (
                                        <FileCode className="h-4 w-4 text-z-accent-text shrink-0 ml-1" />
                                    )}
                                    <span className="max-w-30 truncate">{file.name}</span>
                                    <span className="text-[10px] text-z-muted">({formatFileSize(file.size)})</span>
                                    <button
                                        type="button"
                                        onClick={() => removePendingFile(idx)}
                                        className="ml-1 p-0.5 rounded text-z-muted hover:text-z-ink hover:bg-z-sunken transition-colors"
                                        title="Remove file"
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}



                {/* Live Deep Research Progress Card */}
                {isResearching && researchProgress && (
                    <div className="mb-2.5 rounded-xl border border-z-accent/25 bg-z-accent/8 px-3 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-z-accent-text font-medium">
                                <ZephyreAuroraOrb size={15} />
                                <span>
                                    {researchDepth === "max" ? "Deep Research Max" : "Deep Research"}
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={handleDeepResearch}
                                className="text-[11px] text-z-accent-text hover:text-z-ink transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                        </div>
                        {researchProgress.latestThought && (
                            <p className="mt-1.5 text-[11px] leading-relaxed text-z-ink line-clamp-2">
                                {researchProgress.latestThought}
                            </p>
                        )}
                        {((researchProgress.searchQueries?.length ?? 0) > 0 ||
                            (researchProgress.fetchedUrls?.length ?? 0) > 0) && (
                                <div className="mt-2 flex flex-wrap gap-1">
                                    {(researchProgress.searchQueries ?? []).slice(-3).map((q, idx) => (
                                        <span
                                            key={idx}
                                            className="inline-flex items-center rounded bg-z-sunken px-1.5 py-0.5 text-[10px] text-z-ink truncate max-w-45"
                                        >
                                            Search: {q}
                                        </span>
                                    ))}
                                    {(researchProgress.fetchedUrls?.length ?? 0) > 0 && (
                                        <span className="inline-flex items-center rounded bg-z-sunken px-1.5 py-0.5 text-[10px] text-z-accent-text">
                                            {researchProgress.fetchedUrls?.length} URLs read
                                        </span>
                                    )}
                                </div>
                            )}
                    </div>
                )}

                {/* Grounded Research Citations Indicator */}
                {researchSources.length > 0 && !isResearching && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-z-line bg-z-surface px-2.5 py-1.5 text-[11px] text-z-ink">
                        <span className="truncate">
                            {researchSources.length} verified source
                            {researchSources.length === 1 ? "" : "s"} attached to prompt
                        </span>
                        <button
                            type="button"
                            onClick={() => setResearchSources([])}
                            className="text-z-muted hover:text-z-ink cursor-pointer shrink-0"
                            title="Clear sources badge"
                        >
                            <X className="h-3 w-3" />
                        </button>
                    </div>
                )}

                {/* Text Input Field */}
                <div
                    className={cn(
                        "rounded-xl border bg-z-surface transition-colors",
                        isGenerating || isImproving
                            ? "border-z-line"
                            : noCredits
                                ? "border-z-line opacity-60"
                                : "border-z-line hover:border-z-ink/30"
                    )}
                >
                    <textarea
                        ref={textareaRef}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={handleKeyDown}
                        disabled={isGenerating || isImproving || isResearching || noCredits}
                        placeholder={
                            noCredits
                                ? "Upgrade to keep building…"
                                : isResearching
                                    ? "Researching live specs…"
                                    : isImproving
                                        ? "Zephyre is improving your app…"
                                        : isGenerating
                                            ? "Generating…"
                                            : "Ask AI to modify…"
                        }
                        rows={1}
                        className="w-full resize-none bg-transparent px-4 pb-2.5 pt-3.5 text-base sm:text-[15px] text-z-ink placeholder:text-z-muted focus:outline-none leading-relaxed overflow-y-auto no-scrollbar scrollbar-none [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
                        style={{ maxHeight: 180, scrollbarWidth: "none", msOverflowStyle: "none" }}
                    />

                    <div className="flex items-center justify-between px-2.5 pb-2.5 gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <AttachmentPlusMenu
                                onSelectFiles={handleFilesSelected}
                                disabled={isGenerating || isImproving || isUploading || isResearching || noCredits}
                                isUploading={isUploading}
                                direction="up"
                            />

                            <button
                                type="button"
                                onClick={() => setWebSearchEnabled((prev) => !prev)}
                                disabled={isGenerating || isImproving || isResearching || noCredits}
                                aria-pressed={webSearchEnabled}
                                title="Ground next generation with live Google Search"
                                className={cn(
                                    "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0 border disabled:opacity-50",
                                    webSearchEnabled
                                        ? "border-z-accent/40 bg-z-accent/15 text-z-accent-text"
                                        : "border-z-line bg-z-surface text-z-muted hover:text-z-ink hover:bg-z-sunken"
                                )}
                            >
                                <Globe className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Search</span>
                            </button>

                            {isProUser && (
                                <div className="inline-flex items-center rounded-lg shrink-0">
                                    <button
                                        type="button"
                                        onClick={handleDeepResearch}
                                        disabled={(!input.trim() && !isResearching) || isGenerating || isImproving || noCredits}
                                        title={
                                            isResearching
                                                ? "Cancel Tavily research"
                                                : `Pro: ${researchDepth === "max" ? "Max deep extract" : "Standard fast search"} via Tavily`
                                        }
                                        className={cn(
                                            "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-l-lg text-xs font-medium transition-colors cursor-pointer border border-r-0 disabled:opacity-40 disabled:pointer-events-none",
                                            isResearching
                                                ? "border-z-accent/40 bg-z-accent/15 text-z-accent-text"
                                                : "border-z-line bg-z-surface text-z-muted hover:text-z-ink hover:bg-z-sunken"
                                        )}
                                    >
                                        {isResearching ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin text-z-accent-text" />
                                        ) : (
                                            <Compass className="h-3.5 w-3.5" />
                                        )}
                                        <span className="hidden sm:inline">
                                            {isResearching
                                                ? "Researching…"
                                                : researchDepth === "max"
                                                    ? "Research Max"
                                                    : "Research"}
                                        </span>
                                    </button>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger
                                            disabled={isResearching || isGenerating || isImproving || noCredits}
                                            aria-label="Research options"
                                            title="Deep Research options"
                                            className={cn(
                                                "inline-flex items-center justify-center h-8 w-6 rounded-r-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none",
                                                isResearching
                                                    ? "border-z-accent/40 bg-z-accent/15 text-z-accent-text"
                                                    : "border-z-line bg-z-surface text-z-muted hover:text-z-ink hover:bg-z-sunken"
                                            )}
                                        >
                                            <ChevronDown className="h-3 w-3" />
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="start" side="top" className="w-56 bg-z-surface border-z-line text-z-ink">
                                            <DropdownMenuLabel className="text-[11px] text-z-muted">
                                                Tavily Web Research
                                            </DropdownMenuLabel>
                                            <DropdownMenuItem
                                                onClick={() => setResearchDepth("standard")}
                                                className="text-xs flex items-center justify-between cursor-pointer"
                                            >
                                                <span>Standard (Fast Search)</span>
                                                {researchDepth === "standard" && <Check className="h-3.5 w-3.5 text-z-accent-text" />}
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onClick={() => setResearchDepth("max")}
                                                className="text-xs flex items-center justify-between cursor-pointer"
                                            >
                                                <span>Max (Deep Extract)</span>
                                                {researchDepth === "max" && <Check className="h-3.5 w-3.5 text-z-accent-text" />}
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            )}
                        </div>

                        {/* Stop button — shown while generating or improving */}
                        {isGenerating || isImproving ? (
                            <Button
                                size="icon"
                                onClick={onStop}
                                aria-label="Stop generation"
                                title="Stop generation"
                                className="h-8 w-8 rounded-lg bg-z-sunken text-z-ink hover:bg-z-line hover:text-z-ink active:scale-95 transition-all"
                            >
                                <Square className="h-3.5 w-3.5 fill-current" />
                            </Button>
                        ) : (
                            <Button
                                size="icon"
                                onClick={handleSubmit}
                                disabled={!canSubmit}
                                aria-label="Send prompt"
                                title="Send prompt"
                                className={cn(
                                    "h-8 w-8 rounded-lg transition-all",
                                    canSubmit
                                        ? "bg-z-accent text-z-accent-ink hover:bg-z-accent-hover active:scale-95"
                                        : "bg-z-sunken text-z-muted shadow-none"
                                )}
                            >
                                <ArrowUp className="h-4 w-4" />
                            </Button>
                        )}
                    </div>
                </div>

                <p className="mt-2 text-center text-[11px] sm:text-xs text-z-muted">
                    {isGenerating || isImproving
                        ? "Click ■ to stop generation"
                        : isResearching
                            ? "Research running — click Research to cancel"
                            : "⏎ to send · Shift+⏎ for new line"}
                </p>
            </div>
        </div>
    );
}

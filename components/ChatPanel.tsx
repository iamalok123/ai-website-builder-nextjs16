"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleAlertIcon, MessageSquareIcon } from "lucide-react";
import { toast } from "sonner";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatHeader } from "@/components/chat/chat-header";
import { AssistantMessage, FixRequest, UserMessage } from "@/components/chat/chat-message";
import { LiveRun } from "@/components/chat/run-activity";
import { PricingModal } from "@/components/PricingModal";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Message as MessageRow, MessageContent } from "@/components/ui/message";
import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { useDeepResearch, type ResearchDepth } from "@/hooks/useDeepResearch";
import { isFixRequestMessage } from "@/lib/diagnostic-message";
import { MAX_ATTACHMENTS_PER_REQUEST, processFileAttachment, validateAttachment } from "@/lib/file-attachments";
import { suggestNextPrompts } from "@/lib/run-activity";
import { getSupabaseClient } from "@/lib/supabase-client";
import type {
    AgentPlanData,
    AgentProcessData,
    AgentRunMode,
    AttachedFile,
    FileData,
    Message,
    StatusStep,
} from "@/types/workspace";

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
    onOpenPreview: () => void;
    onOpenCode: () => void;
    selectedTarget?: string | null;
    onClearTarget?: () => void;
    isProUser?: boolean;
    workspaceFilePaths?: string[];
    files?: FileData["files"];
    /** Newest saved version number, when there is one. */
    currentVersion?: number;
}

interface PendingProject {
    prompt?: string;
    useWebSearch?: boolean;
    attachedFiles?: AttachedFile[];
}

function readPendingProject(): PendingProject | null {
    try {
        const raw = sessionStorage.getItem("zephyre_pending_project");
        return raw ? (JSON.parse(raw) as PendingProject) : null;
    } catch {
        return null;
    }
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
    onOpenPreview,
    onOpenCode,
    selectedTarget,
    onClearTarget,
    isProUser = false,
    workspaceFilePaths,
    files,
    currentVersion,
}: ChatPanelProps) {
    const [input, setInput] = useState("");
    const [pendingFiles, setPendingFiles] = useState<AttachedFile[]>([]);
    const [isUploading, setIsUploading] = useState(false);
    const [webSearch, setWebSearch] = useState(false);
    const [depth, setDepth] = useState<ResearchDepth>("standard");
    const research = useDeepResearch({ userId, workspaceId, appTitle, workspaceFilePaths, onBrief: setInput });

    const hasAutoSubmittedRef = useRef(false);
    const hasShownNoCreditsToastRef = useRef(false);
    const noCredits = credits <= 0;
    const isBusy = isGenerating || isImproving;
    const lastIndex = messages.length - 1;
    // While improving, the last message is a placeholder that fills with the reply.
    const isStreamingReply = isImproving && messages[lastIndex]?.role === "assistant";
    const fileCount = Object.keys(files ?? {}).length;
    const suggestions = useMemo(() => (isBusy ? [] : suggestNextPrompts(files)), [files, isBusy]);

    const liveProcess: AgentProcessData = {
        mode: isImproving ? "improve" : liveRunMode,
        ...(livePlan ? { plan: livePlan } : {}),
        steps: statusLog,
        ...(liveReasoning ? { reasoningText: liveReasoning } : {}),
    };

    useEffect(() => {
        if (hasAutoSubmittedRef.current || messages.length > 0) return;
        const pending = readPendingProject();
        const searchFromUrl = new URLSearchParams(window.location.search).get("webSearch") === "1";

        if (noCredits) {
            if ((pending?.prompt || initialPrompt) && !hasShownNoCreditsToastRef.current) {
                hasShownNoCreditsToastRef.current = true;
                toast.error("You're out of credits. Upgrade your plan to generate this app.");
            }
            return;
        }

        // The stored prompt stays until generation completes, so a refresh mid-run keeps its attachments.
        const prompt = pending?.prompt || initialPrompt;
        if (!prompt) return;

        // Wait one tick: in development React mounts twice, and the first unmount aborts any run
        // already started, which would leave the prompt marked as sent but never answered.
        const timer = setTimeout(() => {
            hasAutoSubmittedRef.current = true;
            onGenerate(prompt, pending?.prompt ? pending.attachedFiles : undefined, undefined, {
                useWebSearch: Boolean((pending?.prompt && pending.useWebSearch) || searchFromUrl),
            });
        }, 0);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [noCredits]);

    const handleSubmit = async () => {
        const trimmed = input.trim();
        if (!trimmed || isBusy || research.isResearching || isUploading) return;
        if (noCredits) {
            toast.error("You're out of credits. Upgrade your plan to keep building.");
            return;
        }
        const attachments = [...pendingFiles];
        const prompt = selectedTarget ? `[Target Component/Element: ${selectedTarget}]\n${trimmed}` : trimmed;
        setInput("");
        setPendingFiles([]);
        research.clearSources();
        onClearTarget?.();
        await onGenerate(prompt, attachments, undefined, { useWebSearch: webSearch });
    };

    const handleToggleResearch = () => {
        if (research.isResearching) {
            research.cancel();
        } else if (input.trim() && !isBusy && isProUser) {
            void research.run(input, depth, pendingFiles);
        }
    };

    const handleFilesSelected = async (selected: File[]) => {
        if (selected.length === 0) return;
        if (pendingFiles.length + selected.length > MAX_ATTACHMENTS_PER_REQUEST) {
            toast.error(`You can attach up to ${MAX_ATTACHMENTS_PER_REQUEST} files per prompt.`);
            return;
        }
        setIsUploading(true);
        const supabase = getSupabaseClient();
        for (const file of selected) {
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
                setPendingFiles((previous) => [...previous, processed]);
            } catch (error) {
                toast.error(error instanceof Error ? error.message : "Failed to attach file");
            }
        }
        setIsUploading(false);
    };

    const liveRun = (
        <MessageRow>
            <MessageContent className="gap-3">
                <LiveRun process={liveProcess} />
                {isStreamingReply && messages[lastIndex].content ? (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap wrap-break-word">{messages[lastIndex].content}</p>
                ) : null}
            </MessageContent>
        </MessageRow>
    );

    return (
        <section aria-label="Chat" className="@container/chat flex h-full w-full shrink-0 flex-col bg-background">
            <ChatHeader title={appTitle} credits={credits} onShowPreview={onToggleView} onCollapse={onToggleCollapse} />

            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
                <MessageScroller className="flex-1">
                    <MessageScrollerViewport>
                        <MessageScrollerContent className="gap-6 px-3 py-4 @md/chat:px-4">
                            {messages.length === 0 && !isBusy ? (
                                <Empty className="p-6">
                                    <EmptyHeader>
                                        <EmptyMedia variant="icon">
                                            <MessageSquareIcon />
                                        </EmptyMedia>
                                        <EmptyTitle>What should we build?</EmptyTitle>
                                        <EmptyDescription>Describe the app, who uses it and how it should feel.</EmptyDescription>
                                    </EmptyHeader>
                                </Empty>
                            ) : null}

                            {messages.map((message, index) => {
                                const isLast = index === lastIndex;
                                if (message.role === "user") {
                                    return (
                                        <MessageScrollerItem key={index} messageId={`m-${index}`} scrollAnchor>
                                            {isFixRequestMessage(message) ? (
                                                <FixRequest message={message} active={isLast && isGenerating} />
                                            ) : (
                                                <UserMessage message={message} />
                                            )}
                                        </MessageScrollerItem>
                                    );
                                }
                                return (
                                    <MessageScrollerItem key={index} messageId={`m-${index}`}>
                                        {isLast && isStreamingReply ? (
                                            liveRun
                                        ) : (
                                            <AssistantMessage
                                                message={message}
                                                version={
                                                    isLast && !isBusy && currentVersion && fileCount > 0
                                                        ? { version: currentVersion, fileCount }
                                                        : null
                                                }
                                                onOpenPreview={onOpenPreview}
                                                onOpenCode={onOpenCode}
                                            />
                                        )}
                                    </MessageScrollerItem>
                                );
                            })}

                            {isBusy && !isStreamingReply ? (
                                <MessageScrollerItem messageId="live-run">{liveRun}</MessageScrollerItem>
                            ) : null}
                        </MessageScrollerContent>
                    </MessageScrollerViewport>
                    <MessageScrollerButton />
                </MessageScroller>
            </MessageScrollerProvider>

            <div className="@container/composer flex shrink-0 flex-col gap-2 px-3 pt-1 pb-3">
                {noCredits ? (
                    <Alert variant="destructive">
                        <CircleAlertIcon />
                        <AlertTitle>You have used all your credits</AlertTitle>
                        <AlertDescription className="flex flex-col items-start gap-2">
                            Your project stays here. Upgrade to keep changing it.
                            <PricingModal reason="credits">
                                <span className={buttonVariants({ size: "sm" })}>See plans</span>
                            </PricingModal>
                        </AlertDescription>
                    </Alert>
                ) : null}
                {suggestions.length > 0 && !input && !noCredits && !research.isResearching ? (
                    <div
                        role="group"
                        aria-label="Suggested next steps"
                        className="flex scroll-fade-x scrollbar-none gap-1.5 overflow-x-auto py-0.5"
                    >
                        {suggestions.map((text) => (
                            <Button key={text} variant="outline" size="sm" className="font-normal" onClick={() => setInput(text)}>
                                {text}
                            </Button>
                        ))}
                    </div>
                ) : null}
                <ChatComposer
                    value={input}
                    onChange={setInput}
                    onSubmit={handleSubmit}
                    onStop={onStop}
                    isBusy={isBusy}
                    noCredits={noCredits}
                    hasApp={fileCount > 0}
                    files={pendingFiles}
                    onSelectFiles={handleFilesSelected}
                    onRemoveFile={(index) => setPendingFiles((previous) => previous.filter((_, i) => i !== index))}
                    isUploading={isUploading}
                    target={selectedTarget}
                    onClearTarget={onClearTarget}
                    webSearch={webSearch}
                    onWebSearchChange={setWebSearch}
                    canResearch={isProUser}
                    research={research}
                    depth={depth}
                    onDepthChange={setDepth}
                    onToggleResearch={handleToggleResearch}
                />
            </div>
        </section>
    );
}

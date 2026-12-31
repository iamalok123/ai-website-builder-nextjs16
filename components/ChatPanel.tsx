"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleAlertIcon, MessageSquareIcon } from "lucide-react";
import { toast } from "sonner";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatHeader } from "@/components/chat/chat-header";
import { AssistantMessage, FixRequest, UserMessage } from "@/components/chat/chat-message";
import { GoBackDialog, type GoBackPlan } from "@/components/chat/go-back-dialog";
import { LiveRun } from "@/components/chat/run-activity";
import { VersionRow, type VersionInfo } from "@/components/chat/version-row";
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
import { isImageOrPdf, MAX_ATTACHMENTS_PER_REQUEST, processFileAttachment, validateAttachment } from "@/lib/file-attachments";
import { suggestNextPrompts } from "@/lib/run-activity";
import { ACTION_COST, LOW_CREDIT_THRESHOLD, type Plan } from "@/lib/plans/catalog";
import { hasFeature } from "@/lib/plans/entitlements";
import { openPricing } from "@/lib/pricing-dialog";
import { PENDING_PROJECT_KEY } from "@/lib/run-client";
import { refuseForCredits } from "@/lib/run-refusal";
import { countVersions, versionLabel } from "@/lib/versions";
import type {
    AgentPlanData,
    AgentProcessData,
    AgentRunMode,
    AttachedFile,
    FileData,
    Message,
    SavedVersion,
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
    /** A message whose build ended without a result, to put back in the box. */
    returnedMessage?: Message | null;
    onGenerate: (
        prompt: string,
        attachmentOrUrl?: AttachedFile[] | string,
        displayContent?: string,
        options?: { useWebSearch?: boolean; requestId?: string }
    ) => Promise<boolean>;
    onStop: () => void;
    workspaceId: string | null;
    instructions?: string | null;
    appTitle: string | null;
    onToggleView: () => void;
    onToggleCollapse?: () => void;
    selectedTarget?: string | null;
    onClearTarget?: () => void;
    plan: Plan;
    workspaceFilePaths?: string[];
    files?: FileData["files"];
    /** When the running build began, in this computer's time. Null until the server has said so. */
    runStartedAt: number | null;
    /** The versions that can still be opened. */
    versions: SavedVersion[];
    /** The older version on screen, if any. */
    viewedVersion: number | null;
    openingVersion: number | null;
    /** The current version was changed by hand since it was built. */
    isEdited: boolean;
    isGoingBack: boolean;
    onOpenVersion: (number: number, tab: "preview" | "code") => void;
    onCloseVersion: () => void;
    onGoBack: (number: number) => Promise<void>;
}

const LOW_CREDIT_KEY = "zephyre_low_credit_reminder";

interface PendingProject {
    /** Stays the same across refreshes, so the server builds this prompt only once. */
    requestId?: string;
    prompt?: string;
    useWebSearch?: boolean;
    attachedFiles?: AttachedFile[];
}

function readPendingProject(): PendingProject | null {
    try {
        const raw = sessionStorage.getItem(PENDING_PROJECT_KEY);
        if (!raw) return null;
        const pending = JSON.parse(raw) as PendingProject;
        if (pending.requestId) return pending;
        const withId = { ...pending, requestId: crypto.randomUUID() };
        try {
            sessionStorage.setItem(PENDING_PROJECT_KEY, JSON.stringify(withId));
        } catch {}
        return withId;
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
    returnedMessage,
    onGenerate,
    onStop,
    workspaceId,
    instructions,
    appTitle,
    onToggleView,
    onToggleCollapse,
    selectedTarget,
    onClearTarget,
    plan,
    workspaceFilePaths,
    files,
    runStartedAt,
    versions,
    viewedVersion,
    openingVersion,
    isEdited,
    isGoingBack,
    onOpenVersion,
    onCloseVersion,
    onGoBack,
}: ChatPanelProps) {
    const [input, setInput] = useState("");
    const [pendingFiles, setPendingFiles] = useState<AttachedFile[]>([]);
    const [isUploading, setIsUploading] = useState(false);
    const [webSearch, setWebSearch] = useState(false);
    const [depth, setDepth] = useState<ResearchDepth>("standard");
    const research = useDeepResearch({ workspaceId, appTitle, workspaceFilePaths, onBrief: setInput });

    /** Sends a message, and puts it back in the box when the run was refused or lost. */
    const send = async (prompt: string, typed: string, attachments: AttachedFile[], useWebSearch: boolean, requestId?: string) => {
        if (await onGenerate(prompt, attachments, undefined, { useWebSearch, requestId })) return;
        setInput((current) => current || typed);
        setPendingFiles((current) => (current.length > 0 ? current : attachments));
    };

    const hasAutoSubmittedRef = useRef(false);
    const hasShownNoCreditsToastRef = useRef(false);
    const isBusy = isGenerating || isImproving;
    const lastIndex = messages.length - 1;
    // While improving, the last message is a placeholder that fills with the reply.
    const isStreamingReply = isImproving && messages[lastIndex]?.role === "assistant";
    const fileCount = Object.keys(files ?? {}).length;
    const [goBackPlan, setGoBackPlan] = useState<GoBackPlan | null>(null);
    const latestVersion = countVersions(isStreamingReply ? messages.slice(0, -1) : messages);
    const askToGoBack = (number: number) => setGoBackPlan({ number, latest: latestVersion });
    const versionOf = (index: number): VersionInfo => {
        const number = countVersions(messages.slice(0, index + 1));
        return {
            number,
            label: versionLabel(number, messages[index]),
            isCurrent: number === latestVersion,
            isViewed: number === viewedVersion,
            isOpening: number === openingVersion,
            isKept: versions.some((version) => version.number === number),
            isEdited: isEdited && number === latestVersion,
        };
    };
    // The server sets the real price. This only avoids sending something that will be refused.
    const nextCost = fileCount > 0 ? ACTION_COST.change : ACTION_COST.new_site;
    const noCredits = credits < nextCost;
    const canUploadImages = hasFeature(plan, "image_uploads");
    const suggestions = useMemo(() => (isBusy ? [] : suggestNextPrompts(files)), [files, isBusy]);

    const liveProcess: AgentProcessData = {
        mode: isImproving ? "improve" : liveRunMode,
        ...(livePlan ? { plan: livePlan } : {}),
        steps: statusLog,
        ...(liveReasoning ? { reasoningText: liveReasoning } : {}),
    };

    useEffect(() => {
        // A stored prompt is for a new project, never for one that is already open.
        if (hasAutoSubmittedRef.current || workspaceId || messages.length > 0) return;
        const pending = readPendingProject();
        const searchFromUrl = new URLSearchParams(window.location.search).get("webSearch") === "1";

        if (noCredits) {
            if ((pending?.prompt || initialPrompt) && !hasShownNoCreditsToastRef.current) {
                hasShownNoCreditsToastRef.current = true;
                refuseForCredits(nextCost, credits);
            }
            return;
        }

        // The stored prompt stays until the run ends, so a refresh before the project exists joins the same run.
        const prompt = pending?.prompt;
        if (!prompt) {
            // Only the address holds a prompt, and anyone can send such a link. Its reader decides to spend credits.
            if (!initialPrompt) return;
            const fill = setTimeout(() => {
                setInput(initialPrompt);
                setWebSearch(searchFromUrl);
            }, 0);
            return () => clearTimeout(fill);
        }

        // Wait one tick: in development React mounts twice, and the first unmount stops watching any run
        // already started, which would leave the prompt marked as sent but never answered.
        const timer = setTimeout(() => {
            hasAutoSubmittedRef.current = true;
            void send(prompt, prompt, pending.attachedFiles ?? [], Boolean(pending.useWebSearch || searchFromUrl), pending.requestId);
        }, 0);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [noCredits]);

    // Written this way because the message can come back at any time, also after the page was reloaded.
    const [lastReturned, setLastReturned] = useState<Message | null>(null);
    if (returnedMessage && returnedMessage !== lastReturned) {
        setLastReturned(returnedMessage);
        setInput((current) => current || returnedMessage.displayContent || returnedMessage.content);
        const files = returnedMessage.attachedFiles?.filter((file) => file.url || file.content) ?? [];
        setPendingFiles((current) => (current.length > 0 ? current : files));
    }

    // One quiet reminder per visit, while there is still enough to finish something.
    useEffect(() => {
        if (noCredits || isBusy || credits >= LOW_CREDIT_THRESHOLD) return;
        try {
            if (sessionStorage.getItem(LOW_CREDIT_KEY)) return;
            sessionStorage.setItem(LOW_CREDIT_KEY, "1");
        } catch {
            return;
        }
        toast.info(`${credits} credits left`, { action: { label: "Add credits", onClick: () => openPricing("credits") } });
    }, [credits, isBusy, noCredits]);

    const handleSubmit = async () => {
        const trimmed = input.trim();
        if (!trimmed || isBusy || research.isResearching || isUploading) return;
        if (noCredits) {
            refuseForCredits(nextCost, credits);
            return;
        }
        const attachments = [...pendingFiles];
        const prompt = selectedTarget ? `[Target Component/Element: ${selectedTarget}]\n${trimmed}` : trimmed;
        setInput("");
        setPendingFiles([]);
        research.clearSources();
        onClearTarget?.();
        await send(prompt, trimmed, attachments, webSearch);
    };

    const handleToggleResearch = () => {
        if (research.isResearching) {
            research.cancel();
        } else if (input.trim() && !isBusy && hasFeature(plan, "deep_research")) {
            void research.run(input, depth, pendingFiles);
        }
    };

    const handleFilesSelected = async (selected: File[]) => {
        if (selected.length === 0) return;
        if (!canUploadImages && selected.some(isImageOrPdf)) {
            openPricing("image_uploads");
            return;
        }
        if (pendingFiles.length + selected.length > MAX_ATTACHMENTS_PER_REQUEST) {
            toast.error(`You can attach up to ${MAX_ATTACHMENTS_PER_REQUEST} files per prompt.`);
            return;
        }
        setIsUploading(true);
        for (const file of selected) {
            const check = validateAttachment(file);
            if (!check.valid) {
                toast.error(check.error);
                continue;
            }
            try {
                const processed = await processFileAttachment(file, { upload: true, workspaceId });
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
                <LiveRun process={liveProcess} startedAt={runStartedAt} />
                {isStreamingReply && messages[lastIndex].content ? (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap wrap-break-word">{messages[lastIndex].content}</p>
                ) : null}
            </MessageContent>
        </MessageRow>
    );

    return (
        <section aria-label="Chat" className="@container/chat flex h-full w-full shrink-0 flex-col bg-background">
            <ChatHeader
                key={workspaceId ?? "new"}
                title={appTitle}
                credits={credits}
                plan={plan}
                isShort={noCredits}
                workspaceId={workspaceId}
                instructions={instructions ?? ""}
                onShowPreview={onToggleView} onCollapse={onToggleCollapse} />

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
                                            <AssistantMessage message={message}>
                                                {fileCount > 0 ? (
                                                    <VersionRow
                                                        version={versionOf(index)}
                                                        disabled={isBusy || isGoingBack}
                                                        onOpen={onOpenVersion}
                                                        onGoBack={askToGoBack}
                                                    />
                                                ) : null}
                                            </AssistantMessage>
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
                        <AlertTitle>
                            {credits > 0
                                ? `This needs ${nextCost} credits and you have ${credits}`
                                : "You have used all your credits"}
                        </AlertTitle>
                        <AlertDescription className="flex flex-col items-start gap-2">
                            Your project stays here. Add credits or upgrade to keep building.
                            <PricingModal reason="credits">
                                <span className={buttonVariants({ size: "sm" })}>Add credits</span>
                            </PricingModal>
                        </AlertDescription>
                    </Alert>
                ) : null}
                {viewedVersion !== null && !isBusy ? (
                    <div
                        role="status"
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-md border bg-card py-1.5 pr-1.5 pl-3 text-[13px]"
                    >
                        <p>
                            <span className="font-medium">Viewing V{viewedVersion}.</span>{" "}
                            <span className="text-muted-foreground">New changes build on V{latestVersion}.</span>
                        </p>
                        <div className="flex gap-1">
                            <Button variant="ghost" size="sm" disabled={isGoingBack} onClick={onCloseVersion}>
                                Back to V{latestVersion}
                            </Button>
                            <Button variant="outline" size="sm" disabled={isGoingBack} onClick={() => askToGoBack(viewedVersion)}>
                                Go to V{viewedVersion}
                            </Button>
                        </div>
                    </div>
                ) : null}
                {suggestions.length > 0 && viewedVersion === null && !input && !noCredits && !research.isResearching ? (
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
                    canResearch={hasFeature(plan, "deep_research")}
                    canUploadImages={canUploadImages}
                    research={research}
                    depth={depth}
                    onDepthChange={setDepth}
                    onToggleResearch={handleToggleResearch}
                />
            </div>
            <GoBackDialog
                plan={goBackPlan}
                isWorking={isGoingBack}
                onClose={() => setGoBackPlan(null)}
                onConfirm={async () => {
                    if (goBackPlan) await onGoBack(goBackPlan.number);
                    setGoBackPlan(null);
                }}
            />
        </section>
    );
}

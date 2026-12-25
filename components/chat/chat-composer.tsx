"use client";

import type { KeyboardEvent } from "react";
import { ArrowUpIcon, ChevronDownIcon, CompassIcon, CrosshairIcon, FileCodeIcon, GlobeIcon, SquareIcon, XIcon } from "lucide-react";
import { AttachmentPlusMenu } from "@/components/AttachmentPlusMenu";
import { attachmentSrc, isImageAttachment } from "@/components/chat/chat-message";
import { SourceLink } from "@/components/chat/run-activity";
import { PlanBadge } from "@/components/PlanBadge";
import { TooltipButton } from "@/components/TooltipButton";
import {
    Attachment,
    AttachmentAction,
    AttachmentActions,
    AttachmentContent,
    AttachmentDescription,
    AttachmentGroup,
    AttachmentMedia,
    AttachmentTitle,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Trace, TraceDescription, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import type { ResearchDepth, ResearchProgress, ResearchSource } from "@/hooks/useDeepResearch";
import { formatFileSize } from "@/lib/file-attachments";
import { FEATURES } from "@/lib/plans/entitlements";
import { openPricing } from "@/lib/pricing-dialog";
import type { AttachedFile } from "@/types/workspace";

interface ChatComposerProps {
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    onStop: () => void;
    /** An app run is in progress. A next request can be drafted meanwhile. */
    isBusy: boolean;
    noCredits: boolean;
    hasApp: boolean;
    files: AttachedFile[];
    onSelectFiles: (files: File[]) => Promise<void>;
    onRemoveFile: (index: number) => void;
    isUploading: boolean;
    target?: string | null;
    onClearTarget?: () => void;
    webSearch: boolean;
    onWebSearchChange: (on: boolean) => void;
    canResearch: boolean;
    canUploadImages: boolean;
    research: {
        isResearching: boolean;
        progress: ResearchProgress | null;
        sources: ResearchSource[];
        clearSources: () => void;
    };
    depth: ResearchDepth;
    onDepthChange: (depth: ResearchDepth) => void;
    onToggleResearch: () => void;
}

export function ChatComposer({
    value,
    onChange,
    onSubmit,
    onStop,
    isBusy,
    noCredits,
    hasApp,
    files,
    onSelectFiles,
    onRemoveFile,
    isUploading,
    target,
    onClearTarget,
    webSearch,
    onWebSearchChange,
    canResearch,
    canUploadImages,
    research,
    depth,
    onDepthChange,
    onToggleResearch,
}: ChatComposerProps) {
    const { isResearching, progress, sources, clearSources } = research;
    const hasText = value.trim().length > 0;
    const locked = isBusy || isResearching || noCredits;
    const showContext = Boolean(target) || files.length > 0 || isUploading || (sources.length > 0 && !isResearching);

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onSubmit();
        }
    };

    const placeholder = noCredits
        ? "Add credits to keep building"
        : isResearching
          ? "Researching your topic"
          : isBusy
            ? "Draft your next change"
            : hasApp
              ? "Ask for a change"
              : "Describe the app you want";

    return (
        <div className="flex min-w-0 flex-col gap-2">
            {isResearching && progress ? (
                <Trace className="px-1">
                    <TraceLine status="running">
                        <TraceIcon>
                            <Spinner />
                        </TraceIcon>
                        <TraceTitle>{progress.latestThought || "Searching the web"}</TraceTitle>
                    </TraceLine>
                    {progress.searchQueries?.slice(-1).map((query) => (
                        <TraceLine key={query} className="pl-6 text-xs">
                            <TraceDescription className="shrink">{query}</TraceDescription>
                        </TraceLine>
                    ))}
                </Trace>
            ) : null}

            <InputGroup className="rounded-xl bg-card">
                {showContext ? (
                    <InputGroupAddon align="block-start" className="flex-wrap">
                        {target ? (
                            <Attachment size="xs">
                                <AttachmentMedia>
                                    <CrosshairIcon />
                                </AttachmentMedia>
                                <AttachmentContent>
                                    <AttachmentTitle title={target}>{target}</AttachmentTitle>
                                </AttachmentContent>
                                <AttachmentActions>
                                    <AttachmentAction aria-label="Remove selected element" onClick={onClearTarget}>
                                        <XIcon />
                                    </AttachmentAction>
                                </AttachmentActions>
                            </Attachment>
                        ) : null}
                        {files.length > 0 || isUploading ? (
                            <AttachmentGroup className="max-w-full gap-2 py-0">
                                {files.map((file, index) => {
                                    const src = isImageAttachment(file) ? attachmentSrc(file) : null;
                                    return (
                                        <Attachment key={`${file.name}-${index}`} size="sm" className="max-w-56">
                                            <AttachmentMedia variant={src ? "image" : "icon"}>
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                {src ? <img src={src} alt="" /> : <FileCodeIcon />}
                                            </AttachmentMedia>
                                            <AttachmentContent>
                                                <AttachmentTitle title={file.name}>{file.name}</AttachmentTitle>
                                                <AttachmentDescription>{formatFileSize(file.size)}</AttachmentDescription>
                                            </AttachmentContent>
                                            <AttachmentActions>
                                                <AttachmentAction aria-label={`Remove ${file.name}`} onClick={() => onRemoveFile(index)}>
                                                    <XIcon />
                                                </AttachmentAction>
                                            </AttachmentActions>
                                        </Attachment>
                                    );
                                })}
                                {isUploading ? (
                                    <Attachment size="sm" state="uploading">
                                        <AttachmentMedia>
                                            <Spinner />
                                        </AttachmentMedia>
                                        <AttachmentContent>
                                            <AttachmentTitle>Adding file</AttachmentTitle>
                                        </AttachmentContent>
                                    </Attachment>
                                ) : null}
                            </AttachmentGroup>
                        ) : null}
                        {sources.length > 0 && !isResearching ? (
                            <Popover>
                                <PopoverTrigger
                                    render={
                                        <Button variant="secondary" size="xs">
                                            <GlobeIcon data-icon="inline-start" />
                                            {sources.length} research source{sources.length === 1 ? "" : "s"}
                                        </Button>
                                    }
                                />
                                <PopoverContent align="start" side="top" className="w-80 max-w-[calc(100vw-2rem)]">
                                    <PopoverHeader>
                                        <PopoverTitle>Research sources</PopoverTitle>
                                    </PopoverHeader>
                                    <Trace className="max-h-60 overflow-y-auto scrollbar-thin">
                                        {sources.map((source) => (
                                            <SourceLink key={source.url} source={source} />
                                        ))}
                                    </Trace>
                                    <Button variant="outline" size="sm" onClick={clearSources}>
                                        Clear list
                                    </Button>
                                </PopoverContent>
                            </Popover>
                        ) : null}
                    </InputGroupAddon>
                ) : null}

                <InputGroupTextarea
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    onKeyDown={handleKeyDown}
                    disabled={isResearching || noCredits}
                    aria-label="Message Zephyre"
                    placeholder={placeholder}
                    rows={2}
                    className="max-h-48 min-h-14 scrollbar-thin overflow-y-auto px-3 pt-3 text-base leading-relaxed md:text-sm"
                />

                <InputGroupAddon align="block-end" className="gap-1.5">
                    <AttachmentPlusMenu
                        onSelectFiles={onSelectFiles}
                        disabled={locked || isUploading}
                        isUploading={isUploading}
                        canUploadImages={canUploadImages}
                        direction="up"
                    />
                    <Tooltip>
                        <TooltipTrigger
                            render={
                                <Toggle
                                    size="sm"
                                    variant="outline"
                                    pressed={webSearch}
                                    onPressedChange={onWebSearchChange}
                                    disabled={locked}
                                    aria-label="Search the web"
                                    className="aria-pressed:border-z-accent/50 aria-pressed:bg-z-accent/15 aria-pressed:text-z-accent-text"
                                />
                            }
                        >
                            <GlobeIcon data-icon="inline-start" />
                            <span className="@max-[19rem]/composer:hidden">Search</span>
                        </TooltipTrigger>
                        <TooltipContent>Look up current facts before building</TooltipContent>
                    </Tooltip>
                    {canResearch ? (
                        <ButtonGroup>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={onToggleResearch}
                                disabled={(!hasText && !isResearching) || isBusy || noCredits}
                                aria-label={isResearching ? "Cancel research" : "Research this topic"}
                            >
                                {isResearching ? <Spinner data-icon="inline-start" /> : <CompassIcon data-icon="inline-start" />}
                                <span className="@max-[24rem]/composer:hidden">{isResearching ? "Cancel" : "Research"}</span>
                            </Button>
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    render={<Button variant="outline" size="icon-sm" disabled={locked} aria-label="Research depth" />}
                                >
                                    <ChevronDownIcon />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" side="top" className="w-60">
                                    <DropdownMenuGroup>
                                        <DropdownMenuLabel>Research depth</DropdownMenuLabel>
                                        <DropdownMenuRadioGroup value={depth} onValueChange={(next) => onDepthChange(next as ResearchDepth)}>
                                            <DropdownMenuRadioItem value="standard">Quick, search results</DropdownMenuRadioItem>
                                            <DropdownMenuRadioItem value="max">Deep, reads full pages</DropdownMenuRadioItem>
                                        </DropdownMenuRadioGroup>
                                    </DropdownMenuGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </ButtonGroup>
                    ) : (
                        <TooltipButton
                            label="Deep research, part of Pro"
                            side="top"
                            variant="outline"
                            size="sm"
                            onClick={() => openPricing("deep_research")}
                        >
                            <CompassIcon data-icon="inline-start" />
                            <PlanBadge plan={FEATURES.deep_research.requires} className="@max-[19rem]/composer:hidden" />
                        </TooltipButton>
                    )}

                    {isBusy ? (
                        <TooltipButton
                            label="Stop generation"
                            side="top"
                            variant="secondary"
                            size="icon-sm"
                            className="ml-auto"
                            onClick={onStop}
                        >
                            <SquareIcon className="size-3.5 fill-current" />
                        </TooltipButton>
                    ) : (
                        <TooltipButton
                            label="Send prompt"
                            shortcut="Enter"
                            side="top"
                            variant="default"
                            size="icon-sm"
                            className="ml-auto"
                            disabled={!hasText || locked}
                            onClick={onSubmit}
                        >
                            <ArrowUpIcon />
                        </TooltipButton>
                    )}
                </InputGroupAddon>
            </InputGroup>
        </div>
    );
}

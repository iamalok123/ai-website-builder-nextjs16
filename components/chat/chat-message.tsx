"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { CheckIcon, Code2Icon, CopyIcon, EyeIcon, FileCodeIcon, GaugeIcon, GlobeIcon, LayersIcon, WrenchIcon } from "lucide-react";
import { toast } from "sonner";
import { FinishedRun, SourceLink } from "@/components/chat/run-activity";
import { RunBreakdown } from "@/components/chat/run-breakdown";
import { TooltipButton } from "@/components/TooltipButton";
import {
    Attachment,
    AttachmentContent,
    AttachmentDescription,
    AttachmentMedia,
    AttachmentTitle,
} from "@/components/ui/attachment";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Message, MessageContent } from "@/components/ui/message";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import {
    Trace,
    TraceCollapsible,
    TraceCollapsibleContent,
    TraceCollapsibleTrigger,
    TraceDescription,
    TraceIcon,
    TraceLine,
    TraceTitle,
} from "@/components/ui/trace";
import { getDiagnosticDetails } from "@/lib/diagnostic-message";
import { formatFileSize } from "@/lib/file-attachments";
import { stripSourcesLine } from "@/lib/run-activity";
import type { AttachedFile, Message as ChatMessage } from "@/types/workspace";

const PROSE =
    "min-w-0 max-w-none text-sm leading-relaxed text-foreground wrap-break-word [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] [&_code]:break-all [&_h1]:mt-4 [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:font-semibold [&_li]:my-1 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_pre]:overflow-x-auto [&_pre]:whitespace-pre-wrap [&_strong]:font-semibold [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5";

const LONG_PROMPT = 420;

export function isImageAttachment(file: AttachedFile): boolean {
    return file.type.startsWith("image/") || /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name);
}

export function attachmentSrc(file: AttachedFile): string | null {
    return file.url || (file.base64 ? `data:${file.type};base64,${file.base64}` : null);
}

function SentAttachment({ file }: { file: AttachedFile }) {
    const src = isImageAttachment(file) ? attachmentSrc(file) : null;
    return (
        <Attachment size="sm">
            <AttachmentMedia variant={src ? "image" : "icon"}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {src ? <img src={src} alt={file.name} /> : <FileCodeIcon />}
            </AttachmentMedia>
            <AttachmentContent>
                <AttachmentTitle>{file.name}</AttachmentTitle>
                <AttachmentDescription>{formatFileSize(file.size)}</AttachmentDescription>
            </AttachmentContent>
        </Attachment>
    );
}

export function UserMessage({ message }: { message: ChatMessage }) {
    const text = message.displayContent || message.content;
    const isLong = text.length > LONG_PROMPT;
    const [expanded, setExpanded] = useState(false);
    const files: AttachedFile[] = message.attachedFiles ?? [];

    return (
        <Message align="end">
            <MessageContent className="gap-2">
                {files.length > 0 ? (
                    <div className="flex max-w-full flex-wrap justify-end gap-2">
                        {files.map((file, i) => (
                            <SentAttachment key={`${file.name}-${i}`} file={file} />
                        ))}
                    </div>
                ) : message.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={message.imageUrl} alt="Attached reference" className="max-h-40 max-w-full self-end rounded-xl border object-cover" />
                ) : null}
                <Bubble variant="secondary" align="end" className="max-w-[88%]">
                    <BubbleContent className="px-3.5 py-2.5">
                        <p className={isLong && !expanded ? "line-clamp-6 whitespace-pre-wrap" : "whitespace-pre-wrap"}>{text}</p>
                        {isLong ? (
                            <Button
                                variant="link"
                                size="xs"
                                className="mt-1 px-0"
                                aria-expanded={expanded}
                                onClick={() => setExpanded((value) => !value)}
                            >
                                {expanded ? "Show less" : "Show all"}
                            </Button>
                        ) : null}
                    </BubbleContent>
                </Bubble>
            </MessageContent>
        </Message>
    );
}

/** A repair the app asked for. It is an event in the thread, not something the person wrote. */
export function FixRequest({ message, active }: { message: ChatMessage; active: boolean }) {
    const details = getDiagnosticDetails(message);
    const where = `${details.filePath}${details.lineCol ? ` ${details.lineCol}` : ""}`;
    return (
        <Trace>
            <TraceCollapsible defaultOpen={active}>
                <TraceCollapsibleTrigger>
                    <TraceLine>
                        <TraceIcon>
                            <WrenchIcon />
                        </TraceIcon>
                        <TraceTitle>Asked for a {details.category.toLowerCase()} fix</TraceTitle>
                    </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent className="flex flex-col gap-2">
                    <span className="font-mono text-xs wrap-anywhere text-foreground">{where}</span>
                    <CodeBlock size="sm" variant="destructive">
                        <CodeBlockContent wrap className="max-h-40">
                            {details.message}
                        </CodeBlockContent>
                    </CodeBlock>
                </TraceCollapsibleContent>
            </TraceCollapsible>
        </Trace>
    );
}

function CopyReply({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <TooltipButton
            label="Copy reply"
            size="icon-xs"
            onClick={async () => {
                try {
                    await navigator.clipboard.writeText(text);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                } catch {
                    toast.error("Could not copy the reply");
                }
            }}
        >
            {copied ? <CheckIcon /> : <CopyIcon />}
        </TooltipButton>
    );
}

export interface VersionSummary {
    version: number;
    fileCount: number;
}

interface AssistantMessageProps {
    message: ChatMessage;
    /** Set on the newest reply only, where the version matches what is on screen. */
    version?: VersionSummary | null;
    onOpenPreview: () => void;
    onOpenCode: () => void;
}

export function AssistantMessage({ message, version, onOpenPreview, onOpenCode }: AssistantMessageProps) {
    const process = message.agentProcess;
    const sources = process?.sources ?? [];
    const text = stripSourcesLine(message.content, sources.length > 0);

    return (
        <Message>
            <MessageContent className="gap-3">
                {process ? <FinishedRun process={process} /> : null}
                {text ? (
                    <div className={PROSE}>
                        {/* An image would load by itself and could carry project text to another site. */}
                        <ReactMarkdown disallowedElements={["img"]}>{text}</ReactMarkdown>
                    </div>
                ) : null}
                {sources.length > 0 ? (
                    <Trace>
                        <TraceCollapsible>
                            <TraceCollapsibleTrigger>
                                <TraceLine>
                                    <TraceIcon>
                                        <GlobeIcon />
                                    </TraceIcon>
                                    <TraceTitle>
                                        Used {sources.length} source{sources.length === 1 ? "" : "s"}
                                    </TraceTitle>
                                    <TraceDescription />
                                </TraceLine>
                            </TraceCollapsibleTrigger>
                            <TraceCollapsibleContent>
                                <Trace>
                                    {sources.map((source) => (
                                        <SourceLink key={source.url} source={source} />
                                    ))}
                                </Trace>
                            </TraceCollapsibleContent>
                        </TraceCollapsible>
                    </Trace>
                ) : null}
                {version ? (
                    <Item variant="outline" size="xs" className="flex-nowrap bg-card">
                        <ItemMedia variant="icon">
                            <LayersIcon />
                        </ItemMedia>
                        <ItemContent className="min-w-0">
                            <ItemTitle>Version {version.version}</ItemTitle>
                            <ItemDescription className="line-clamp-1">
                                {version.fileCount} file{version.fileCount === 1 ? "" : "s"}, current
                            </ItemDescription>
                        </ItemContent>
                        <ItemActions className="gap-1">
                            <Button size="sm" variant="ghost" onClick={onOpenCode}>
                                <Code2Icon data-icon="inline-start" />
                                Code
                            </Button>
                            <Button size="sm" variant="outline" onClick={onOpenPreview}>
                                <EyeIcon data-icon="inline-start" />
                                Preview
                            </Button>
                        </ItemActions>
                    </Item>
                ) : null}
                <div className="-ml-1 flex items-center gap-0.5 p-1 text-muted-foreground">
                    <CopyReply text={text} />
                    {process?.stages || process?.modelUsed || process?.durationMs ? (
                        <Popover>
                            <PopoverTrigger
                                render={
                                    <Button variant="ghost" size="xs">
                                        <GaugeIcon data-icon="inline-start" />
                                        Run details
                                    </Button>
                                }
                            />
                            <PopoverContent align="start" side="top" className="w-80 max-w-[calc(100vw-2rem)]">
                                <PopoverHeader>
                                    <PopoverTitle>Run details</PopoverTitle>
                                </PopoverHeader>
                                <RunBreakdown process={process} />
                            </PopoverContent>
                        </Popover>
                    ) : null}
                </div>
            </MessageContent>
        </Message>
    );
}

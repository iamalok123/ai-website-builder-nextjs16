"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
    ArrowUpRightIcon,
    BrainIcon,
    CircleAlertIcon,
    CircleCheckIcon,
    CircleDashedIcon,
    CpuIcon,
    FilePenIcon,
    GlobeIcon,
    HammerIcon,
    InfoIcon,
    PaletteIcon,
    ShieldCheckIcon,
    WrenchIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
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
import {
    buildPhases,
    countDone,
    formatDuration,
    groupSteps,
    sourceLabel,
    summarizeRun,
    type ActivityKind,
    type ActivityPhase,
    type ActivityRow,
} from "@/lib/run-activity";
import { cn } from "@/lib/utils";
import type { AgentProcessData } from "@/types/workspace";

const ICONS: Record<ActivityKind, typeof BrainIcon> = {
    thought: BrainIcon,
    design: PaletteIcon,
    search: GlobeIcon,
    file: FilePenIcon,
    verify: ShieldCheckIcon,
    repair: WrenchIcon,
    model: CpuIcon,
    status: InfoIcon,
};

const DETAIL_TEXT = "max-h-56 overflow-y-auto scrollbar-thin text-[13px] leading-relaxed whitespace-pre-wrap wrap-break-word";
/** Titles wrap to two lines instead of being cut off after a few words. */
const WRAP = "line-clamp-2 whitespace-normal";

function rowDetails(row: ActivityRow): ReactNode {
    switch (row.kind) {
        case "thought": {
            const withDetail = (row.thoughts ?? []).filter((t) => t.detail || (row.thoughts?.length ?? 0) > 1);
            if (withDetail.length === 0) return null;
            return (
                <div className="flex flex-col gap-3">
                    {withDetail.map((thought, i) => (
                        <div key={i} className="flex flex-col gap-1">
                            {row.thoughts!.length > 1 ? (
                                <p className="text-[13px] font-medium text-foreground">{thought.title}</p>
                            ) : null}
                            {thought.detail ? <p className={DETAIL_TEXT}>{thought.detail}</p> : null}
                        </div>
                    ))}
                </div>
            );
        }
        case "design":
            return row.design ? (
                <div className="flex flex-col gap-2 text-[13px]">
                    <div className="flex items-center gap-2">
                        <span className="flex overflow-hidden rounded-md border">
                            {row.design.palette.map((hex, i) => (
                                <span key={i} title={hex} className="size-5" style={{ backgroundColor: hex }} />
                            ))}
                        </span>
                        <span className="text-foreground">{row.design.fonts.join(" with ")}</span>
                        <Badge variant="outline" className="capitalize">
                            {row.design.themeMode}
                        </Badge>
                    </div>
                    {row.design.sections.length > 0 ? (
                        <ul className="flex list-disc flex-col gap-1 pl-4">
                            {row.design.sections.map((section) => (
                                <li key={section}>{section}</li>
                            ))}
                        </ul>
                    ) : null}
                </div>
            ) : null;
        case "search":
            if (!row.queries?.length && !row.sources?.length) return null;
            return (
                <Trace>
                    {row.queries?.map((query) => (
                        <TraceLine key={query} className="text-[13px]">
                            <TraceTitle className={WRAP}>&ldquo;{query}&rdquo;</TraceTitle>
                        </TraceLine>
                    ))}
                    {row.sources?.map((source) => (
                        <SourceLink key={source.url} source={source} />
                    ))}
                </Trace>
            );
        case "file":
            return (
                <Trace className="gap-1.5">
                    {row.files?.map((file) => (
                        <TraceLine key={file.path} className="w-full justify-between text-[13px]">
                            <TraceTitle className="font-mono text-xs" title={file.path}>
                                {file.path.replace(/^\//, "")}
                            </TraceTitle>
                            {file.lineCount ? (
                                <TraceDescription className="text-xs">{file.lineCount} lines</TraceDescription>
                            ) : null}
                        </TraceLine>
                    ))}
                </Trace>
            );
        default: {
            const lines = row.lines ?? [];
            if (lines.length === 0 || (lines.length === 1 && lines[0] === row.title)) return null;
            return (
                <ul className="flex flex-col gap-1 text-[13px]">
                    {lines.map((line, i) => (
                        <li key={i}>{line}</li>
                    ))}
                </ul>
            );
        }
    }
}

export function SourceLink({ source }: { source: { title?: string; url: string } }) {
    return (
        <a href={source.url} target="_blank" rel="noopener noreferrer">
            <TraceLine className="text-[13px]">
                <TraceIcon>
                    <GlobeIcon />
                </TraceIcon>
                <TraceTitle>
                    {sourceLabel(source)}
                    <span className="sr-only"> (opens in a new tab)</span>
                </TraceTitle>
                <TraceIcon>
                    <ArrowUpRightIcon />
                </TraceIcon>
            </TraceLine>
        </a>
    );
}

function Row({ row }: { row: ActivityRow }) {
    const Icon = ICONS[row.kind];
    const details = rowDetails(row);
    const line = (
        <TraceLine status={row.running ? "running" : undefined} className="items-start text-[13px]">
            <TraceIcon className="mt-0.5">{row.running ? <Spinner /> : <Icon />}</TraceIcon>
            <TraceTitle className={row.running ? undefined : WRAP}>{row.title}</TraceTitle>
            {row.note ? <TraceDescription className="mt-px text-xs">{row.note}</TraceDescription> : null}
        </TraceLine>
    );
    if (!details) return line;
    return (
        <TraceCollapsible>
            <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent>{details}</TraceCollapsibleContent>
        </TraceCollapsible>
    );
}

function Phase({ phase }: { phase: ActivityPhase }) {
    // Follows the run until the reader opens or closes it.
    const [open, setOpen] = useState<boolean>();
    const running = phase.status === "running";
    const line = (
        <TraceLine
            status={running ? "running" : phase.status === "error" ? "error" : phase.status === "pending" ? "pending" : undefined}
        >
            <TraceIcon>
                {running ? (
                    <Spinner />
                ) : phase.status === "error" ? (
                    <CircleAlertIcon />
                ) : phase.status === "pending" ? (
                    <CircleDashedIcon />
                ) : (
                    <CircleCheckIcon className="text-z-good" />
                )}
            </TraceIcon>
            <TraceTitle className={cn("font-medium", phase.status !== "pending" && "text-foreground")}>{phase.title}</TraceTitle>
        </TraceLine>
    );
    if (phase.rows.length === 0) return line;
    return (
        <TraceCollapsible open={open ?? running} onOpenChange={setOpen}>
            <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
                <Trace>
                    {phase.rows.map((row) => (
                        <Row key={row.id} row={row} />
                    ))}
                </Trace>
            </TraceCollapsibleContent>
        </TraceCollapsible>
    );
}

/** Counts from when the run really began, so a refresh or a second tab shows the same time. */
function Elapsed({ since }: { since: number }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);
    const seconds = Math.max(0, Math.floor((now - since) / 1000));
    return <span className="tabular-nums">{formatDuration(seconds * 1000) ?? "0s"}</span>;
}

const LIVE_TITLES: Record<AgentProcessData["mode"], string> = {
    generate: "Building your app",
    followup: "Updating your app",
    improve: "Improving your app",
    fix: "Fixing the error",
    research: "Researching",
};

/** The to-do list shown while Zephyre works. Work appears under the step it belongs to. */
export function LiveRun({ process, startedAt }: { process: AgentProcessData; startedAt: number | null }) {
    const { phases, loose } = buildPhases(process, true);
    const { done, total } = countDone(process);
    return (
        <div data-slot="live-run" className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                    <span role="status" className="shimmer font-medium text-foreground motion-reduce:shimmer-none">
                        {LIVE_TITLES[process.mode]}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                        {total > 0 ? `${Math.min(done + 1, total)} of ${total}` : null}
                        {total > 0 && startedAt !== null ? " · " : null}
                        {startedAt !== null ? <Elapsed since={startedAt} /> : null}
                    </span>
                </div>
                {total > 0 ? <Progress value={(done / total) * 100} aria-label="Build progress" /> : null}
            </div>
            <Trace className="gap-2.5">
                {phases.map((phase) => (
                    <Phase key={phase.id} phase={phase} />
                ))}
                {loose.map((row) => (
                    <Row key={row.id} row={row} />
                ))}
                {phases.length === 0 && loose.length === 0 ? (
                    <TraceLine status="running">
                        <TraceIcon>
                            <Spinner />
                        </TraceIcon>
                        <TraceTitle>Reading your request</TraceTitle>
                    </TraceLine>
                ) : null}
            </Trace>
        </div>
    );
}

/** A finished run: one line, opened only by readers who want to see the work. */
export function FinishedRun({ process }: { process: AgentProcessData }) {
    const rows = groupSteps(process.steps ?? [], { mode: process.mode });
    const hasThought = rows.some((row) => row.kind === "thought" && row.thoughts?.some((t) => t.detail));
    const reasoning = hasThought ? undefined : process.reasoningText?.trim();
    const duration = formatDuration(process.durationMs);
    const line = (
        <TraceLine>
            <TraceIcon>
                <HammerIcon />
            </TraceIcon>
            <TraceTitle>{summarizeRun(process)}</TraceTitle>
            {duration ? <TraceDescription className="text-xs">in {duration}</TraceDescription> : null}
        </TraceLine>
    );
    if (rows.length === 0 && !reasoning) return <Trace>{line}</Trace>;
    return (
        <Trace>
            <TraceCollapsible>
                <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                    <Trace>
                        {reasoning ? (
                            <Row
                                row={{
                                    id: "reasoning",
                                    kind: "thought",
                                    title: "Thought it through",
                                    running: false,
                                    thoughts: [{ title: "Thought it through", detail: reasoning }],
                                }}
                            />
                        ) : null}
                        {rows.map((row) => (
                            <Row key={row.id} row={row} />
                        ))}
                    </Trace>
                </TraceCollapsibleContent>
            </TraceCollapsible>
        </Trace>
    );
}

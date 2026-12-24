"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CopyIcon, PackageIcon, TerminalIcon, TimerIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { RunBreakdown } from "@/components/chat/run-breakdown";
import { TooltipButton } from "@/components/TooltipButton";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { PreviewLogEntry } from "@/lib/preview-log";
import { cn } from "@/lib/utils";
import type { AgentProcessData, StatusStep } from "@/types/workspace";

type LogFilter = "all" | "run" | "console" | "errors";

interface LogsPaneProps {
    steps: StatusStep[];
    isRunning: boolean;
    entries: PreviewLogEntry[];
    onClear: () => void;
    lastRun?: AgentProcessData | null;
    dependencies: Record<string, string>;
}

interface Line {
    id: string;
    tag: string;
    time?: string;
    text: string;
    tone: "plain" | "warn" | "error" | "running";
}

function Section({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
    return (
        <section className="flex min-w-0 flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-medium [&_svg]:size-4 [&_svg]:text-muted-foreground">
                {icon}
                {title}
            </h3>
            {children}
        </section>
    );
}

/** What the builder did, what the running app printed, and what the app is made of. */
export function LogsPane({ steps, isRunning, entries, onClear, lastRun, dependencies }: LogsPaneProps) {
    const [filter, setFilter] = useState<LogFilter>("all");
    const endRef = useRef<HTMLDivElement>(null);

    const lines: Line[] = [
        ...(filter === "all" || filter === "run"
            ? steps.map((step, i): Line => ({
                  id: `s${i}`,
                  tag: step.kind ?? "status",
                  text: step.label,
                  tone: isRunning && step.status === "running" && i === steps.length - 1 ? "running" : "plain",
              }))
            : []),
        ...(filter === "run"
            ? []
            : entries
                  .filter((entry) => filter !== "errors" || entry.level === "error")
                  .map((entry): Line => ({
                      id: `e${entry.id}`,
                      tag: entry.level,
                      time: new Date(entry.at).toLocaleTimeString([], { hour12: false }),
                      text: entry.text,
                      tone: entry.level === "error" ? "error" : entry.level === "warn" ? "warn" : "plain",
                  }))),
    ];

    useEffect(() => {
        endRef.current?.scrollIntoView({ block: "nearest" });
    }, [lines.length]);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(
                lines.map((line) => [line.time, line.tag, line.text].filter(Boolean).join("  ")).join("\n")
            );
            toast.success("Logs copied");
        } catch {
            toast.error("Could not copy the logs");
        }
    };

    const packages = Object.entries(dependencies).sort(([a], [b]) => a.localeCompare(b));

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto @3xl:flex-row @3xl:overflow-hidden">
            <div className="flex min-h-80 min-w-0 flex-1 shrink-0 flex-col @3xl:min-h-0 @3xl:shrink">
                <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-3">
                    <ToggleGroup
                        size="sm"
                        value={[filter]}
                        onValueChange={(value) => value[0] && setFilter(value[0] as LogFilter)}
                        aria-label="Filter logs"
                    >
                        <ToggleGroupItem value="all">All</ToggleGroupItem>
                        <ToggleGroupItem value="run">Build</ToggleGroupItem>
                        <ToggleGroupItem value="console">Console</ToggleGroupItem>
                        <ToggleGroupItem value="errors">Errors</ToggleGroupItem>
                    </ToggleGroup>
                    <div className="flex items-center gap-0.5">
                        <TooltipButton label="Copy logs" size="icon-sm" onClick={copy} disabled={lines.length === 0}>
                            <CopyIcon />
                        </TooltipButton>
                        <TooltipButton label="Clear console" size="icon-sm" onClick={onClear} disabled={entries.length === 0}>
                            <Trash2Icon />
                        </TooltipButton>
                    </div>
                </div>
                {lines.length > 0 ? (
                    <div role="log" aria-label="Logs" className="min-h-0 flex-1 overflow-y-auto scrollbar-thin py-2 font-mono text-xs">
                        {lines.map((line) => (
                            <div
                                key={line.id}
                                className={cn(
                                    "grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 px-3 py-1 leading-relaxed @xl:grid-cols-[4.5rem_4.5rem_minmax(0,1fr)]",
                                    line.tone === "error" && "bg-destructive/10 text-destructive",
                                    line.tone === "warn" && "bg-z-accent/10"
                                )}
                            >
                                <span className="hidden text-muted-foreground tabular-nums @xl:inline">{line.time ?? "build"}</span>
                                <span className={cn(line.tone !== "error" && "text-muted-foreground")}>{line.tag}</span>
                                <span
                                    className={cn(
                                        "whitespace-pre-wrap wrap-anywhere",
                                        line.tone === "running" && "shimmer motion-reduce:shimmer-none"
                                    )}
                                >
                                    {line.text}
                                </span>
                            </div>
                        ))}
                        <div ref={endRef} />
                    </div>
                ) : (
                    <Empty className="p-6">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <TerminalIcon />
                            </EmptyMedia>
                            <EmptyTitle>{filter === "errors" ? "No errors" : "Nothing logged yet"}</EmptyTitle>
                            <EmptyDescription>
                                Build steps and the console output of your running app appear here.
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                )}
            </div>

            <aside className="flex shrink-0 flex-col gap-6 border-t p-4 scrollbar-thin @3xl:w-80 @3xl:overflow-y-auto @3xl:border-t-0 @3xl:border-l">
                {lastRun ? (
                    <Section title="Last run" icon={<TimerIcon />}>
                        <RunBreakdown process={lastRun} />
                    </Section>
                ) : null}
                <Section title={`Packages (${packages.length})`} icon={<PackageIcon />}>
                    {packages.length > 0 ? (
                        <ul className="flex flex-col gap-1.5 font-mono text-xs">
                            {packages.map(([name, version]) => (
                                <li key={name} className="flex items-baseline justify-between gap-3">
                                    <a
                                        href={`https://www.npmjs.com/package/${name}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="truncate underline-offset-4 hover:underline"
                                    >
                                        {name}
                                    </a>
                                    <span className="shrink-0 text-muted-foreground">{version}</span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-sm text-muted-foreground">Only the built-in starter packages are used.</p>
                    )}
                </Section>
            </aside>
        </div>
    );
}

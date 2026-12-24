"use client";

import type { ReactNode } from "react";
import { BoxIcon, CircleAlertIcon, CpuIcon, FilesIcon, LayersIcon, PackageIcon, TimerIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { formatDuration } from "@/lib/run-activity";
import { cn } from "@/lib/utils";
import type { AgentProcessData } from "@/types/workspace";

export type StripTone = "working" | "live" | "error" | "idle";

export interface StripState {
    tone: StripTone;
    label: string;
}

interface StatusStripProps {
    state: StripState;
    errorCount: number;
    version?: number;
    fileCount: number;
    lineCount: number;
    packageCount: number;
    stack: string | null;
    sandboxId: string | null;
    lastRun?: AgentProcessData | null;
    onOpenCode: () => void;
    onOpenLogs: () => void;
}

const number = new Intl.NumberFormat("en-US");

function Fact({
    icon,
    children,
    onClick,
    label,
    className,
}: {
    icon?: ReactNode;
    children: ReactNode;
    onClick?: () => void;
    label: string;
    className?: string;
}) {
    if (!onClick) {
        return (
            <span title={label} className={cn("inline-flex shrink-0 items-center gap-1 px-1.5 [&_svg]:size-3", className)}>
                {icon}
                {children}
            </span>
        );
    }
    return (
        <Button variant="ghost" size="xs" title={label} onClick={onClick} className={cn("px-1.5 font-normal", className)}>
            {icon}
            {children}
        </Button>
    );
}

/** One line of facts about the app: what it is doing, what it contains and how the last run went. */
export function StatusStrip({
    state,
    errorCount,
    version,
    fileCount,
    lineCount,
    packageCount,
    stack,
    sandboxId,
    lastRun,
    onOpenCode,
    onOpenLogs,
}: StatusStripProps) {
    const duration = formatDuration(lastRun?.durationMs);
    return (
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b px-2 text-xs text-muted-foreground tabular-nums">
            <div className="flex min-w-0 items-center gap-1">
                <span role="status" className="inline-flex min-w-0 items-center gap-1.5 px-1.5 font-medium text-foreground">
                    {state.tone === "working" ? (
                        <Spinner aria-hidden className="size-3 shrink-0" />
                    ) : (
                        <span
                            aria-hidden
                            className={cn(
                                "size-2 shrink-0 rounded-full",
                                state.tone === "live" ? "bg-z-good" : state.tone === "error" ? "bg-destructive" : "bg-muted-foreground/50"
                            )}
                        />
                    )}
                    <span className="truncate">{state.label}</span>
                </span>
                {errorCount > 0 ? (
                    <Fact
                        icon={<CircleAlertIcon />}
                        label="Open the logs"
                        onClick={onOpenLogs}
                        className="text-destructive hover:text-destructive"
                    >
                        {errorCount} error{errorCount === 1 ? "" : "s"}
                    </Fact>
                ) : null}
            </div>
            <div className="flex shrink-0 items-center">
                {version ? (
                    <Fact icon={<LayersIcon />} label="Saved version">
                        v{version}
                    </Fact>
                ) : null}
                {fileCount > 0 ? (
                    <>
                        <Fact icon={<FilesIcon />} label="Open the code" onClick={onOpenCode}>
                            <span>
                                {fileCount} file{fileCount === 1 ? "" : "s"}
                                <span className="hidden @2xl:inline">, {number.format(lineCount)} lines</span>
                            </span>
                        </Fact>
                        {packageCount > 0 ? (
                            <Fact icon={<PackageIcon />} label="See the packages" onClick={onOpenLogs} className="hidden @xl:inline-flex">
                                {packageCount} package{packageCount === 1 ? "" : "s"}
                            </Fact>
                        ) : null}
                    </>
                ) : null}
                {stack ? (
                    <Fact label="Project type" className="hidden @3xl:inline-flex">
                        {stack}
                    </Fact>
                ) : null}
                {sandboxId ? (
                    <Fact
                        icon={<BoxIcon />}
                        label="Copy the sandbox ID"
                        className="hidden @4xl:inline-flex"
                        onClick={async () => {
                            try {
                                await navigator.clipboard.writeText(sandboxId);
                                toast.success("Sandbox ID copied");
                            } catch {
                                toast.error("Could not copy the sandbox ID");
                            }
                        }}
                    >
                        <span className="font-mono">{sandboxId.slice(0, 8)}</span>
                    </Fact>
                ) : null}
                {duration ? (
                    <>
                        <Separator orientation="vertical" className="mx-1 hidden h-3.5 self-center @3xl:block" />
                        <Fact icon={<TimerIcon />} label="See the last run" onClick={onOpenLogs} className="hidden @3xl:inline-flex">
                            {duration}
                        </Fact>
                    </>
                ) : null}
                {lastRun?.modelUsed ? (
                    <Fact icon={<CpuIcon />} label="Model of the last run" className="hidden @5xl:inline-flex">
                        {lastRun.modelUsed}
                    </Fact>
                ) : null}
            </div>
        </div>
    );
}

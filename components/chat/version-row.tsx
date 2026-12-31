"use client";

import { Code2Icon, EyeIcon, HistoryIcon, Undo2Icon } from "lucide-react";
import { TooltipButton } from "@/components/TooltipButton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export interface VersionInfo {
    number: number;
    label: string;
    isCurrent: boolean;
    /** Shown in the code panel right now, although it isn't the current one. */
    isViewed: boolean;
    isOpening: boolean;
    /** Older versions are only kept up to the number the plan includes. */
    isKept: boolean;
    /** The current code was changed by hand after this version was built. */
    isEdited: boolean;
}

interface VersionRowProps {
    version: VersionInfo;
    /** While something is being built or restored. */
    disabled: boolean;
    onOpen: (number: number, tab: "preview" | "code") => void;
    onGoBack: (number: number) => void;
}

const BUTTON = "text-muted-foreground hover:text-foreground pointer-coarse:size-9";

/** The version a reply made, with the ways to look at it and to go back to it. */
export function VersionRow({ version, disabled, onOpen, onGoBack }: VersionRowProps) {
    const { number, label, isCurrent, isViewed, isOpening, isKept, isEdited } = version;
    const name = `V${number}`;
    const state = isViewed ? "Viewing" : isCurrent ? (isEdited ? "Current, edited" : "Current") : isKept ? null : "No longer saved";
    const canOpen = isCurrent || isKept;

    return (
        <div
            role="group"
            aria-label={`Version ${number}`}
            className={cn(
                "flex min-h-9 items-center justify-between gap-2 rounded-md border bg-card py-1 pr-1 pl-2.5 text-[13px]",
                isViewed && "border-z-accent"
            )}
        >
            <p className="flex min-w-0 items-baseline gap-1.5">
                <span className={cn("font-medium tabular-nums", !canOpen && "text-muted-foreground")}>{name}</span>
                <span className="truncate text-muted-foreground">{label}</span>
                {state ? (
                    <span className={cn("shrink-0 text-xs", isViewed ? "text-z-accent-text" : "text-muted-foreground")}>· {state}</span>
                ) : null}
            </p>
            {canOpen ? (
                <div className="flex shrink-0 items-center gap-0.5">
                    <TooltipButton
                        label={`Preview ${name}`}
                        side="top"
                        size="icon-sm"
                        className={BUTTON}
                        disabled={disabled}
                        onClick={() => onOpen(number, "preview")}
                    >
                        {isOpening ? <Spinner /> : <EyeIcon />}
                    </TooltipButton>
                    <TooltipButton
                        label={`View ${name} code`}
                        side="top"
                        size="icon-sm"
                        className={BUTTON}
                        disabled={disabled}
                        onClick={() => onOpen(number, "code")}
                    >
                        <Code2Icon />
                    </TooltipButton>
                    {!isCurrent || (isEdited && isKept) ? (
                        <TooltipButton
                            label={isCurrent ? "Undo hand edits" : `Go to ${name}`}
                            side="top"
                            size="icon-sm"
                            className={BUTTON}
                            disabled={disabled}
                            onClick={() => onGoBack(number)}
                        >
                            {isCurrent ? <Undo2Icon /> : <HistoryIcon />}
                        </TooltipButton>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

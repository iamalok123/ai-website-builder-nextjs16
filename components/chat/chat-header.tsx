"use client";

import { useState } from "react";
import { ChevronDownIcon, FolderIcon, MonitorIcon, PanelLeftCloseIcon, PlusIcon, ScrollTextIcon } from "lucide-react";
import Link from "next/link";
import { ProjectInstructions } from "@/components/chat/project-instructions";
import { PlanBadge } from "@/components/PlanBadge";
import { PricingModal } from "@/components/PricingModal";
import { ThemeToggle } from "@/components/ThemeToggle";
import { TooltipButton } from "@/components/TooltipButton";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Plan } from "@/lib/plans/catalog";
import { FEATURES, hasFeature } from "@/lib/plans/entitlements";
import { formatCredits } from "@/lib/plans/pricing-content";
import { openPricing } from "@/lib/pricing-dialog";
import { cn } from "@/lib/utils";

interface ChatHeaderProps {
    title: string | null;
    credits: number;
    plan: Plan;
    /** True when the balance does not cover the next request. */
    isShort: boolean;
    workspaceId: string | null;
    instructions: string;
    onShowPreview: () => void;
    onCollapse?: () => void;
}

export function ChatHeader({
    title,
    credits,
    plan,
    isShort,
    workspaceId,
    instructions: savedInstructions,
    onShowPreview,
    onCollapse,
}: ChatHeaderProps) {
    const [instructions, setInstructions] = useState(savedInstructions);
    const [isEditing, setIsEditing] = useState(false);
    const canInstruct = hasFeature(plan, "project_instructions");

    return (
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-2">
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="min-w-0 shrink" />}>
                    <h2 className="truncate font-display text-base font-medium tracking-[-0.01em]">{title || "New project"}</h2>
                    <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                    <DropdownMenuGroup>
                        <DropdownMenuItem render={<Link href="/projects" />}>
                            <FolderIcon />
                            Your projects
                        </DropdownMenuItem>
                        <DropdownMenuItem render={<Link href="/" />}>
                            <PlusIcon />
                            New project
                        </DropdownMenuItem>
                        {workspaceId ? (
                            <DropdownMenuItem
                                onClick={() => (canInstruct ? setIsEditing(true) : openPricing("project_instructions"))}
                            >
                                <ScrollTextIcon />
                                Project instructions
                                {canInstruct ? null : (
                                    <PlanBadge plan={FEATURES.project_instructions.requires} className="ml-auto" />
                                )}
                            </DropdownMenuItem>
                        ) : null}
                    </DropdownMenuGroup>
                </DropdownMenuContent>
            </DropdownMenu>
            <div className="flex shrink-0 items-center gap-0.5">
                <PricingModal reason={isShort ? "credits" : "upgrade"}>
                    <span
                        className={cn(
                            "mr-1 inline-flex h-7 items-center gap-1.5 rounded-md pr-1 pl-2 text-xs whitespace-nowrap font-medium tabular-nums transition-colors",
                            isShort ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground hover:text-foreground"
                        )}
                    >
                        {credits <= 0 ? "No credits" : `${formatCredits(credits)} credit${credits === 1 ? "" : "s"}`}
                        <PlanBadge plan={plan} className={plan === "free" ? "bg-background" : undefined} />
                    </span>
                </PricingModal>
                <ThemeToggle className="size-8" />
                <TooltipButton label="Show preview" size="icon-sm" onClick={onShowPreview} className="md:hidden">
                    <MonitorIcon />
                </TooltipButton>
                {onCollapse ? (
                    <TooltipButton label="Hide chat" size="icon-sm" onClick={onCollapse} className="hidden md:inline-flex">
                        <PanelLeftCloseIcon />
                    </TooltipButton>
                ) : null}
            </div>
            {workspaceId && isEditing ? (
                <ProjectInstructions
                    open
                    onOpenChange={setIsEditing}
                    workspaceId={workspaceId}
                    value={instructions}
                    onSaved={setInstructions}
                />
            ) : null}
        </header>
    );
}

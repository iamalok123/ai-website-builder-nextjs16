"use client";

import { ChevronDownIcon, FolderIcon, MonitorIcon, PanelLeftCloseIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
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
import { cn } from "@/lib/utils";

interface ChatHeaderProps {
    title: string | null;
    credits: number;
    onShowPreview: () => void;
    onCollapse?: () => void;
}

export function ChatHeader({ title, credits, onShowPreview, onCollapse }: ChatHeaderProps) {
    const empty = credits <= 0;
    return (
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-2">
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="min-w-0 shrink" />}>
                    <h2 className="truncate font-display text-base font-medium tracking-[-0.01em]">{title || "New project"}</h2>
                    <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-52">
                    <DropdownMenuGroup>
                        <DropdownMenuItem render={<Link href="/projects" />}>
                            <FolderIcon />
                            Your projects
                        </DropdownMenuItem>
                        <DropdownMenuItem render={<Link href="/" />}>
                            <PlusIcon />
                            New project
                        </DropdownMenuItem>
                    </DropdownMenuGroup>
                </DropdownMenuContent>
            </DropdownMenu>
            <div className="flex shrink-0 items-center gap-0.5">
                <PricingModal reason={empty ? "credits" : "upgrade"}>
                    <span
                        className={cn(
                            "mr-1 inline-flex h-7 items-center rounded-md px-2 text-xs font-medium tabular-nums transition-colors",
                            empty ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground hover:text-foreground"
                        )}
                    >
                        {empty ? "No credits" : `${credits} credit${credits === 1 ? "" : "s"}`}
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
        </header>
    );
}

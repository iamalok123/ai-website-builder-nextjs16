"use client";

import {
    CheckIcon,
    Code2Icon,
    CopyIcon,
    DownloadIcon,
    EllipsisIcon,
    ExternalLinkIcon,
    EyeIcon,
    HistoryIcon,
    MessageSquareIcon,
    MonitorIcon,
    MousePointerClickIcon,
    PanelLeftOpenIcon,
    PowerIcon,
    RefreshCwIcon,
    SmartphoneIcon,
    SparklesIcon,
    TabletIcon,
    TerminalIcon,
} from "lucide-react";
import type { Viewport } from "@/components/code-panel/PreviewPane";
import { TooltipButton } from "@/components/TooltipButton";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PLANS, type Plan } from "@/lib/plans/catalog";
import { PLAN_LIMITS } from "@/lib/plans/entitlements";
import type { CodePanelTab, WorkspaceSnapshotSummary } from "@/types/workspace";

const VIEWPORTS: Array<{ value: Viewport; label: string; icon: typeof MonitorIcon }> = [
    { value: "desktop", label: "Full width", icon: MonitorIcon },
    { value: "tablet", label: "Tablet, 768 px", icon: TabletIcon },
    { value: "mobile", label: "Phone, 375 px", icon: SmartphoneIcon },
];

const TABS: Array<{ value: CodePanelTab; label: string; icon: typeof EyeIcon }> = [
    { value: "preview", label: "Preview", icon: EyeIcon },
    { value: "code", label: "Code", icon: Code2Icon },
    { value: "logs", label: "Logs", icon: TerminalIcon },
];

function snapshotTime(createdAt: Date | string): string {
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime())) return "";
    const sameDay = date.toDateString() === new Date().toDateString();
    return sameDay
        ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : date.toLocaleDateString([], { day: "numeric", month: "short" });
}

interface CodeToolbarProps {
    activeTab: CodePanelTab;
    isChatOpen?: boolean;
    onOpenChat?: () => void;
    onShowChatOnPhone: () => void;
    previewUrl: string | null;
    onReload: () => void;
    copied: boolean;
    onCopyUrl: () => void;
    viewport: Viewport;
    onViewportChange: (viewport: Viewport) => void;
    isInspecting: boolean;
    onToggleInspect: () => void;
    canPolish: boolean;
    isPolishing: boolean;
    onPolish: () => void;
    onRestart: () => void;
    isBusy: boolean;
    plan: Plan;
    snapshots: WorkspaceSnapshotSummary[];
    onRevert?: (id: string) => void;
    isReverting: boolean;
    canExport: boolean;
    isExporting: boolean;
    onExport: () => void;
}

export function CodeToolbar({
    activeTab,
    isChatOpen,
    onOpenChat,
    onShowChatOnPhone,
    previewUrl,
    onReload,
    copied,
    onCopyUrl,
    viewport,
    onViewportChange,
    isInspecting,
    onToggleInspect,
    canPolish,
    isPolishing,
    onPolish,
    onRestart,
    isBusy,
    plan,
    snapshots,
    onRevert,
    isReverting,
    canExport,
    isExporting,
    onExport,
}: CodeToolbarProps) {
    const showPreviewTools = activeTab === "preview" && Boolean(previewUrl);

    return (
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-card px-2">
            <div className="flex shrink-0 items-center gap-1">
                {onOpenChat && !isChatOpen ? (
                    <TooltipButton label="Show chat" size="icon-sm" onClick={onOpenChat} className="hidden md:inline-flex">
                        <PanelLeftOpenIcon />
                    </TooltipButton>
                ) : null}
                <TooltipButton label="Back to chat" size="icon-sm" onClick={onShowChatOnPhone} className="md:hidden">
                    <MessageSquareIcon />
                </TooltipButton>
                <TabsList className="h-8!">
                    {TABS.map(({ value, label, icon: Icon }) => (
                        <TabsTrigger key={value} value={value} aria-label={label} className="px-2.5 text-[13px]">
                            <Icon />
                            <span className="hidden @lg:inline">{label}</span>
                        </TabsTrigger>
                    ))}
                </TabsList>
            </div>

            {showPreviewTools ? (
                <InputGroup className="hidden h-8 max-w-md min-w-0 flex-1 @4xl:flex">
                    <InputGroupAddon>
                        <InputGroupButton size="icon-xs" aria-label="Reload preview" title="Reload preview" onClick={onReload}>
                            <RefreshCwIcon />
                        </InputGroupButton>
                    </InputGroupAddon>
                    <InputGroupInput
                        readOnly
                        aria-label="Preview address"
                        value={(previewUrl ?? "").replace(/^https?:\/\//, "")}
                        onFocus={(event) => event.currentTarget.select()}
                        className="h-7 min-w-0 truncate font-mono text-xs text-muted-foreground md:text-xs"
                    />
                    <InputGroupAddon align="inline-end" className="gap-0.5">
                        <InputGroupButton size="icon-xs" aria-label="Copy link" title="Copy link" onClick={onCopyUrl}>
                            {copied ? <CheckIcon className="text-z-good" /> : <CopyIcon />}
                        </InputGroupButton>
                        <InputGroupButton
                            size="icon-xs"
                            aria-label="Open in new tab"
                            title="Open in new tab"
                            nativeButton={false}
                            render={<a href={previewUrl ?? undefined} target="_blank" rel="noopener noreferrer" />}
                        >
                            <ExternalLinkIcon />
                        </InputGroupButton>
                    </InputGroupAddon>
                </InputGroup>
            ) : null}

            <div className="flex shrink-0 items-center gap-1">
                {showPreviewTools ? (
                    <>
                        <ToggleGroup
                            variant="outline"
                            size="sm"
                            spacing={0}
                            value={[viewport]}
                            onValueChange={(value) => value[0] && onViewportChange(value[0] as Viewport)}
                            aria-label="Preview width"
                            className="mr-1 hidden @3xl:flex"
                        >
                            {VIEWPORTS.map(({ value, label, icon: Icon }) => (
                                <ToggleGroupItem key={value} value={value} aria-label={label} title={label}>
                                    <Icon />
                                </ToggleGroupItem>
                            ))}
                        </ToggleGroup>
                        <Tooltip>
                            <TooltipTrigger
                                render={
                                    <Toggle
                                        size="sm"
                                        pressed={isInspecting}
                                        onPressedChange={onToggleInspect}
                                        aria-label="Select an element"
                                        className="hidden aria-pressed:bg-z-accent/15 aria-pressed:text-z-accent-text @md:inline-flex"
                                    />
                                }
                            >
                                <MousePointerClickIcon />
                            </TooltipTrigger>
                            <TooltipContent side="bottom">Pick an element to change it from the chat</TooltipContent>
                        </Tooltip>
                    </>
                ) : null}

                {canPolish ? (
                    <TooltipButton
                        label="Polish UI"
                        hint="Check the layout at desktop and phone size, then fix what is off"
                        size="sm"
                        onClick={onPolish}
                        disabled={isBusy}
                    >
                        {isPolishing ? <Spinner data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />}
                        <span className="hidden @5xl:inline">{isPolishing ? "Checking" : "Polish"}</span>
                    </TooltipButton>
                ) : null}

                {snapshots.length > 0 && onRevert ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            disabled={isBusy}
                            render={<Button variant="ghost" size="sm" aria-label="History" title="Version history" />}
                        >
                            {isReverting ? <Spinner data-icon="inline-start" /> : <HistoryIcon data-icon="inline-start" />}
                            <span className="hidden @5xl:inline">History</span>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-1rem)]">
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>
                                    Restore a saved version
                                    <span className="block font-normal text-muted-foreground">
                                        {PLANS[plan].label} keeps your last {PLAN_LIMITS[plan].versions}
                                    </span>
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                {snapshots.map((snapshot) => (
                                    <DropdownMenuItem
                                        key={snapshot.id}
                                        onClick={() => onRevert(snapshot.id)}
                                        className="flex-col items-start gap-0.5"
                                    >
                                        <span className="flex w-full items-center justify-between gap-3">
                                            <span className="font-medium">
                                                v{snapshot.version} · {snapshot.source}
                                            </span>
                                            <span className="text-xs text-muted-foreground tabular-nums">
                                                {snapshotTime(snapshot.createdAt)}
                                            </span>
                                        </span>
                                        {snapshot.summary ? (
                                            <span className="line-clamp-2 text-xs text-muted-foreground">{snapshot.summary}</span>
                                        ) : null}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : null}

                {previewUrl ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={<Button variant="ghost" size="icon-sm" aria-label="Preview actions" title="Preview actions" />}
                        >
                            <EllipsisIcon />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuGroup>
                                <DropdownMenuItem
                                    render={<a href={previewUrl} target="_blank" rel="noopener noreferrer" />}
                                >
                                    <ExternalLinkIcon />
                                    Open in new tab
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={onCopyUrl}>
                                    <CopyIcon />
                                    Copy preview link
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={onReload}>
                                    <RefreshCwIcon />
                                    Reload preview
                                </DropdownMenuItem>
                                {activeTab === "preview" ? (
                                    <DropdownMenuItem onClick={onToggleInspect}>
                                        <MousePointerClickIcon />
                                        {isInspecting ? "Stop selecting" : "Select an element"}
                                    </DropdownMenuItem>
                                ) : null}
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                                <DropdownMenuItem onClick={onRestart} disabled={isBusy}>
                                    <PowerIcon />
                                    Restart sandbox
                                </DropdownMenuItem>
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : null}

                <TooltipButton
                    label="Export ZIP"
                    variant="outline"
                    size="sm"
                    onClick={onExport}
                    disabled={isExporting || !canExport}
                >
                    {isExporting ? <Spinner data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}
                    <span className="hidden @3xl:inline">Export</span>
                </TooltipButton>
            </div>
        </div>
    );
}

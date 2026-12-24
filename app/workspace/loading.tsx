import Image from "next/image";
import {
    Code2,
    Download,
    Eye,
    MessageSquare,
    PanelLeftClose,
    Plus,
    Square,
} from "lucide-react";
import { ZephyreAuroraOrb, ZephyreProcessLoader } from "@/components/OrbitalRingLoader";

export default function WorkspaceLoading() {
    return (
        <div className="relative flex h-screen max-h-dvh w-full overflow-hidden bg-z-canvas text-z-ink">
            {/* Left Column: Monochrome Chat Panel Matching Workspace ChatPanel */}
            <div className="hidden md:flex md:w-87.5 lg:w-95 shrink-0 flex-col h-full min-h-0 bg-z-canvas">
                {/* Chat Header */}
                <div className="flex h-12 shrink-0 items-center justify-between border-b border-z-line px-3.5 sm:px-4">
                    <div className="h-4 w-32 rounded bg-z-line animate-pulse" />
                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <div className="h-6 w-20 rounded-full bg-z-sunken animate-pulse" />
                        <div className="hidden md:flex h-8 w-8 items-center justify-center rounded-lg text-z-muted">
                            <PanelLeftClose className="h-4 w-4" />
                        </div>
                    </div>
                </div>

                {/* Chat Messages Preview Skeleton */}
                <div className="flex-1 min-h-0 px-3 py-4 space-y-4 overflow-hidden">
                    {/* User Message Bubble Placeholder */}
                    <div className="flex items-start justify-end gap-2.5">
                        <div className="w-[78%] rounded-2xl rounded-br-sm bg-z-sunken px-4 py-3 space-y-2 animate-pulse">
                            <div className="h-3 w-full rounded bg-z-line" />
                            <div className="h-3 w-5/6 rounded bg-z-sunken" />
                            <div className="h-3 w-2/3 rounded bg-z-sunken" />
                        </div>
                        <div className="h-7 w-7 rounded-full bg-z-sunken shrink-0 animate-pulse" />
                    </div>

                    {/* Zephyre Assistant Thinking Pill */}
                    <div className="flex items-start gap-2.5">
                        <Image
                            src="/favicon.svg"
                            alt="Zephyre"
                            width={28}
                            height={28}
                            className="mt-0.5 h-7 w-7 sm:h-7.5 sm:w-7.5 shrink-0 rounded-md"
                            priority
                        />
                        <div className="rounded-2xl rounded-tl-sm bg-z-surface px-4 py-3.5">
                            <div className="flex items-center gap-2.5">
                                <ZephyreAuroraOrb size={15} />
                                <span className="text-[13px] sm:text-sm text-z-ink">
                                    Loading workspace...
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Bottom Chat Input Bar */}
                <div className="border-t border-z-line p-3 sm:p-3.5 shrink-0 bg-z-canvas">
                    <div className="rounded-xl border border-z-line bg-z-surface">
                        <div className="px-4 pb-2.5 pt-3.5 text-sm sm:text-[15px] text-z-muted leading-relaxed">
                            Loading...
                        </div>
                        <div className="flex items-center justify-between px-2.5 pb-2.5">
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-z-sunken text-z-muted">
                                <Plus className="h-4 w-4" />
                            </div>
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-z-sunken text-z-ink">
                                <Square className="h-3.5 w-3.5 fill-current" />
                            </div>
                        </div>
                    </div>
                    <p className="mt-2 text-center text-[11px] sm:text-xs text-z-muted">
                        Preparing your project workspace…
                    </p>
                </div>
            </div>

            {/* Desktop Vertical Divider */}
            <div className="hidden md:block w-px shrink-0 bg-z-line" />

            {/* Right Column: Monochrome Preview / Code Panel */}
            <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden bg-z-canvas">
                {/* Top Toolbar */}
                <div className="flex h-12 shrink-0 items-center justify-between border-b border-z-line bg-z-surface px-2 sm:px-4 gap-1.5 sm:gap-2">
                    <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                        <div className="h-8 gap-1 px-2 text-xs font-semibold text-z-muted flex items-center md:hidden">
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span className="hidden xs:inline">Chat</span>
                        </div>
                        <div className="h-8 bg-z-sunken p-0.5 border border-z-line rounded-lg inline-flex items-center gap-0.5">
                            <div className="inline-flex h-7 items-center gap-1.5 rounded-md border border-z-line bg-z-sunken px-2 sm:px-3 text-xs font-medium text-z-ink">
                                <Eye className="h-3.5 w-3.5" />
                                <span>Preview</span>
                            </div>
                            <div className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 sm:px-3 text-xs font-medium text-z-muted">
                                <Code2 className="h-3.5 w-3.5" />
                                <span>Code</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                        <div className="inline-flex h-8 items-center gap-1.5 px-2 sm:px-2.5 text-xs text-z-muted">
                            <Download className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Export ZIP</span>
                        </div>
                    </div>
                </div>

                {/* Preview Center Canvas */}
                <div className="flex-1 flex flex-col items-center justify-center bg-z-canvas text-center p-6">
                    <ZephyreProcessLoader
                        kind="loading"
                        step="Fetching project files and workspace history…"
                        size={168}
                    />
                </div>
            </div>
        </div>
    );
}

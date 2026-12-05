"use client";

import { AlertTriangle, Loader2, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ErrorInfo } from "@/lib/error-fixer";

export interface ErrorRecoveryBannerProps {
    activeError: ErrorInfo;
    fallbackTitle: string;
    showErrorDetails: boolean;
    onToggleDetails: () => void;
    isBusy: boolean;
    onFix: () => void;
    onDismiss: () => void;
}

export function ErrorRecoveryBanner({
    activeError,
    fallbackTitle,
    showErrorDetails,
    onToggleDetails,
    isBusy,
    onFix,
    onDismiss,
}: ErrorRecoveryBannerProps) {
    return (
        <div className="absolute bottom-3 left-3 right-3 z-30 flex flex-col rounded-xl border border-rose-500/40 bg-[#14080b]/95 backdrop-blur-md shadow-2xl p-3 transition-all animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-400 border border-rose-500/30">
                        <AlertTriangle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-rose-200">
                                {activeError.file
                                    ? `${activeError.file}${activeError.line ? `:${activeError.line}` : ""}`
                                    : fallbackTitle}
                            </span>
                            <span className="hidden sm:inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-mono bg-rose-500/20 text-rose-300">
                                {activeError.category || "compile error"}
                            </span>
                        </div>
                        <p className="text-[11px] text-rose-300/80 truncate font-mono mt-0.5 max-w-lg">
                            {activeError.message}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    {(activeError.codeFrame || activeError.stack) && (
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={onToggleDetails}
                            className="h-7 px-2 text-[11px] text-rose-300 hover:text-white hover:bg-rose-500/20"
                        >
                            {showErrorDetails ? "Hide Details" : "View Details"}
                        </Button>
                    )}
                    <Button
                        size="sm"
                        disabled={isBusy}
                        onClick={onFix}
                        className="h-7.5 px-3 text-xs font-medium text-white bg-linear-to-r from-orange-500 via-rose-500 to-amber-500 hover:opacity-90 shadow-md shadow-rose-950/50 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                        {isBusy ? (
                            <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                <span>Fixing…</span>
                            </>
                        ) : (
                            <>
                                <Wand2 className="h-3.5 w-3.5" />
                                <span>Fix now</span>
                            </>
                        )}
                    </Button>
                    <button
                        onClick={onDismiss}
                        className="p-1 rounded-md text-rose-400/80 hover:text-white hover:bg-rose-500/20 transition-colors cursor-pointer"
                        title="Dismiss"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {showErrorDetails && (
                <div className="mt-2.5 pt-2.5 border-t border-rose-500/20 text-xs font-mono">
                    {activeError.codeFrame ? (
                        <pre className="p-2.5 rounded bg-black/70 text-rose-200 overflow-x-auto text-[11px] leading-relaxed max-h-36 no-scrollbar">
                            {activeError.codeFrame}
                        </pre>
                    ) : activeError.stack ? (
                        <pre className="p-2.5 rounded bg-black/70 text-rose-300/80 overflow-x-auto text-[11px] leading-relaxed max-h-36 no-scrollbar">
                            {activeError.stack}
                        </pre>
                    ) : null}
                </div>
            )}
        </div>
    );
}

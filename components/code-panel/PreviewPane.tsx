"use client";

import type { RefObject } from "react";
import { AlertTriangle, Bot, RefreshCw } from "lucide-react";
import { RingLoader } from "react-spinners";
import { OrbitalRingLoader } from "@/components/OrbitalRingLoader";
import { Button } from "@/components/ui/button";
import type { StatusStep } from "@/types/workspace";
import type { ErrorInfo } from "@/lib/error-fixer";
import { ErrorRecoveryBanner } from "@/components/code-panel/ErrorRecoveryBanner";

export type Viewport = "desktop" | "tablet" | "mobile";

interface PreviewPaneProps {
    previewUrl: string | null;
    viewport: Viewport;
    iframeRef: RefObject<HTMLIFrameElement | null>;
    isIframeLoading: boolean;
    onIframeLoad: () => void;
    appTitle: string | null;
    isGenerating: boolean;
    isImproving: boolean;
    isStartingSandbox: boolean;
    statusLog: StatusStep[];
    sandboxError: string | null;
    activeError: ErrorInfo | null;
    showErrorDetails: boolean;
    onToggleDetails: () => void;
    isFixingError: boolean;
    hasFiles: boolean;
    onRetryStart: () => void;
    onFixError: () => void;
    onDismissError: () => void;
}

export function PreviewPane({
    previewUrl,
    viewport,
    iframeRef,
    isIframeLoading,
    onIframeLoad,
    appTitle,
    isGenerating,
    isImproving,
    isStartingSandbox,
    statusLog,
    sandboxError,
    activeError,
    showErrorDetails,
    onToggleDetails,
    isFixingError,
    hasFiles,
    onRetryStart,
    onFixError,
    onDismissError,
}: PreviewPaneProps) {
    if (previewUrl) {
        return (
            <div
                className={`relative h-full w-full flex flex-col transition-all duration-300 ${
                    viewport === "desktop"
                        ? "max-w-full"
                        : viewport === "tablet"
                        ? "max-w-3xl border-x border-white/10 shadow-2xl"
                        : "max-w-93.75 border-x border-white/10 shadow-2xl"
                }`}
            >
                <div className="relative flex-1 w-full min-h-0 bg-background">
                    {isIframeLoading && (
                        <div className="absolute top-0 left-0 right-0 h-0.5 bg-linear-to-r from-orange-500 via-amber-400 to-emerald-400 animate-pulse z-10" />
                    )}
                    <iframe
                        ref={iframeRef}
                        src={previewUrl}
                        onLoad={onIframeLoad}
                        title={appTitle || "Zephyre Preview"}
                        className="h-full w-full border-0 bg-white"
                        allow="accelerometer; camera; encrypted-media; geolocation; gyroscope; microphone; midi; clipboard-read; clipboard-write"
                    />

                    {(isGenerating || isImproving || isStartingSandbox) && (
                        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-black/85 backdrop-blur-xs p-6 text-center animate-in fade-in duration-200">
                            <RingLoader color="#f97316" size={54} />
                            <div className="max-w-xs space-y-1">
                                <p className="text-sm font-semibold text-white">
                                    {isGenerating
                                        ? "Updating Application…"
                                        : isImproving
                                        ? "Applying AI Improvements…"
                                        : "Booting sandbox…"}
                                </p>
                                <p className="text-xs text-zinc-400">
                                    {statusLog[statusLog.length - 1]?.label ||
                                        "Applying changes and synchronizing sandbox…"}
                                </p>
                            </div>
                        </div>
                    )}

                    {activeError && (
                        <ErrorRecoveryBanner
                            activeError={activeError}
                            fallbackTitle="Runtime Error"
                            showErrorDetails={showErrorDetails}
                            onToggleDetails={onToggleDetails}
                            isBusy={Boolean(isGenerating || isImproving || isFixingError)}
                            onFix={onFixError}
                            onDismiss={onDismissError}
                        />
                    )}
                </div>
            </div>
        );
    }

    return (
        <>
            {isGenerating && (
                <div className="flex flex-col items-center justify-center gap-4 text-center p-6">
                    <RingLoader color="#f97316" size={54} />
                    <div className="max-w-xs space-y-1">
                        <p className="text-sm font-semibold text-white">Generating Application...</p>
                        <p className="text-xs text-zinc-500">
                            {statusLog[statusLog.length - 1]?.label ||
                                "Constructing virtual file tree and styling components..."}
                        </p>
                    </div>
                </div>
            )}

            {!isGenerating && isStartingSandbox && (
                <div className="flex flex-col items-center justify-center gap-4 text-center p-6">
                    <OrbitalRingLoader color="#ffffff" size={40} />
                    <div className="max-w-xs space-y-1">
                        <p className="text-sm font-semibold text-white">Loading Workspace...</p>
                        <p className="text-xs text-zinc-500">Preparing live preview environment...</p>
                    </div>
                </div>
            )}

            {!isGenerating && !isStartingSandbox && sandboxError && (
                <div className="flex flex-col items-center justify-center text-center p-6 max-w-md">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400 mb-4">
                        <AlertTriangle className="h-6 w-6" />
                    </div>
                    <h3 className="text-base font-bold text-white mb-1">Sandbox Execution Failed</h3>
                    <p className="text-xs text-zinc-400 mb-4">{sandboxError}</p>
                    <div className="flex gap-2">
                        <Button
                            size="sm"
                            disabled={!hasFiles}
                            onClick={onRetryStart}
                            className="h-8 text-xs bg-orange-600 hover:bg-orange-700 text-white"
                        >
                            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                            Retry Boot
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={isGenerating || isImproving || isFixingError}
                            onClick={onFixError}
                            className="h-8 text-xs border-red-500/30 text-red-400 hover:bg-red-500/10"
                        >
                            <Bot className="h-3.5 w-3.5 mr-1.5" />
                            {isFixingError ? "Fixing…" : "Fix with AI"}
                        </Button>
                    </div>
                </div>
            )}

            {!isGenerating && !isStartingSandbox && !sandboxError && (
                <div className="flex flex-col items-center justify-center text-center p-6 text-zinc-500">
                    <div className="text-4xl mb-3">⚡</div>
                    <p className="text-sm font-medium text-zinc-400">Your live application will appear here</p>
                    <p className="text-xs text-zinc-600 mt-1 max-w-xs">
                        Enter a prompt in the chat panel to generate your full-stack app.
                    </p>
                </div>
            )}
        </>
    );
}

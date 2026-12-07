"use client";

import type { RefObject } from "react";
import { AlertTriangle, Bot, RefreshCw, Sparkles } from "lucide-react";
import { ZephyreProcessLoader } from "@/components/OrbitalRingLoader";
import { resolveWorkspaceLoaderState } from "@/lib/process-loader";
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
    isPolishingUi?: boolean;
    isRevertingSnapshot?: boolean;
    activeStreamingFile?: string | null;
    hasStreamingActivity?: boolean;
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
    isPolishingUi = false,
    isRevertingSnapshot = false,
    activeStreamingFile,
    hasStreamingActivity = false,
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
    const processState = resolveWorkspaceLoaderState({
        isGenerating,
        isImproving,
        isFixingError,
        isPolishingUi,
        isRevertingSnapshot,
        isStartingSandbox,
        hasPreviewUrl: Boolean(previewUrl),
        hasFiles,
        hasStreamingActivity,
        activeStreamingFile,
        statusLog,
    });

    if (previewUrl) {
        return (
            <div
                className={`relative h-full w-full flex flex-col transition-all duration-300 ${
                    viewport === "desktop"
                        ? "max-w-full"
                        : viewport === "tablet"
                        ? "max-w-3xl border-x border-border shadow-2xl"
                        : "max-w-93.75 border-x border-border shadow-2xl"
                }`}
            >
                <div className="relative flex-1 w-full min-h-0 bg-background">
                    {isIframeLoading && (
                        <div className="absolute top-0 left-0 right-0 h-0.5 bg-linear-to-r from-[#471eec] via-[#ad5fff] to-[#d60a47] animate-pulse z-10" />
                    )}
                    <iframe
                        ref={iframeRef}
                        src={previewUrl}
                        onLoad={onIframeLoad}
                        title={appTitle || "Zephyre Preview"}
                        className="h-full w-full border-0 bg-white"
                        allow="accelerometer; camera; encrypted-media; geolocation; gyroscope; microphone; midi; clipboard-read; clipboard-write"
                    />

                    {processState && (
                        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#09090b]/84 backdrop-blur-sm p-6 text-center animate-in fade-in duration-200">
                            <ZephyreProcessLoader
                                kind={processState.kind}
                                label={processState.ringLabel}
                                heading={processState.heading}
                                detail={processState.detail}
                                size={172}
                            />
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

    const fallbackState =
        processState ||
        (hasFiles && !sandboxError
            ? {
                  kind: "booting" as const,
                  ringLabel: "Booting",
                  heading: "Connecting Preview",
                  detail: "Synchronizing workspace files with live sandbox…",
              }
            : null);

    if (fallbackState) {
        return (
            <div className="flex flex-1 w-full items-center justify-center p-6">
                <ZephyreProcessLoader
                    kind={fallbackState.kind}
                    label={fallbackState.ringLabel}
                    heading={fallbackState.heading}
                    detail={fallbackState.detail}
                    size={180}
                />
            </div>
        );
    }

    if (sandboxError) {
        return (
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
                        className="h-8 text-xs cursor-pointer"
                    >
                        <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                        Retry Boot
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        disabled={isGenerating || isImproving || isFixingError}
                        onClick={onFixError}
                        className="h-8 text-xs border-red-500/30 text-red-400 hover:bg-red-500/10 cursor-pointer"
                    >
                        <Bot className="h-3.5 w-3.5 mr-1.5" />
                        {isFixingError ? "Fixing…" : "Fix with AI"}
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center justify-center text-center p-6 text-muted-foreground">
            <div className="mb-3 flex size-11 items-center justify-center rounded-xl border border-border bg-muted/40 text-zinc-300">
                <Sparkles className="size-5" />
            </div>
            <p className="text-sm font-medium text-zinc-200">Your live application will appear here</p>
            <p className="text-xs text-zinc-500 mt-1 max-w-xs">
                Enter a prompt in the chat panel to generate your full-stack app.
            </p>
        </div>
    );
}

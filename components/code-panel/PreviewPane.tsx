"use client";

import type { RefObject } from "react";
import { AppWindowIcon, CircleAlertIcon, RefreshCwIcon, WrenchIcon } from "lucide-react";
import { ZephyreProcessLoader } from "@/components/OrbitalRingLoader";
import { resolveWorkspaceLoaderState } from "@/lib/process-loader";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import type { StatusStep } from "@/types/workspace";
import type { ErrorInfo } from "@/lib/error-fixer";
import { ErrorRecoveryBanner } from "@/components/code-panel/ErrorRecoveryBanner";

export type Viewport = "desktop" | "tablet" | "mobile";

interface PreviewPaneProps {
    previewUrl: string | null;
    viewport: Viewport;
    /** Frame size correction for browser device simulators. Usually 1. */
    frameScale?: number;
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
    /** Left out for an older version, because a fix changes the current one. */
    onFixError?: () => void;
    onDismissError: () => void;
}

export function PreviewPane({
    previewUrl,
    viewport,
    frameScale = 1,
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
                        ? "max-w-3xl border-x border-border"
                        : "max-w-93.75 border-x border-border"
                }`}
            >
                <div className="relative flex-1 w-full min-h-0 overflow-hidden bg-background">
                    {isIframeLoading && (
                        <div className="absolute inset-x-0 top-0 z-10 h-0.5 animate-pulse bg-z-accent" />
                    )}
                    <iframe
                        ref={iframeRef}
                        src={previewUrl}
                        onLoad={onIframeLoad}
                        title={appTitle || "Zephyre Preview"}
                        className="absolute top-0 left-0 h-full w-full border-0 bg-white"
                        style={frameScale === 1 ? undefined : { width: `${frameScale * 100}%`, height: `${frameScale * 100}%` }}
                        // The preview has its own address. It may do what apps do, but never move our page elsewhere.
                        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-presentation"
                        allow="accelerometer; camera; encrypted-media; geolocation; gyroscope; microphone; midi; clipboard-write"
                    />

                    {processState && (
                        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-background/90 backdrop-blur-sm p-6 text-center animate-in fade-in duration-200">
                            <ZephyreProcessLoader
                                kind={processState.kind}
                                label={processState.ringLabel}
                                step={processState.step}
                                size={172}
                            />
                        </div>
                    )}

                    {activeError && !processState && (
                        <ErrorRecoveryBanner
                            activeError={activeError}
                            fallbackTitle="Runtime Error"
                            showErrorDetails={showErrorDetails}
                            onToggleDetails={onToggleDetails}
                            isBusy={Boolean(isGenerating || isImproving || isFixingError)}
                            onFix={() => onFixError?.()}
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
                  step: "Connecting workspace files and starting dev server…",
              }
            : null);

    if (fallbackState) {
        return (
            <div className="flex flex-1 w-full items-center justify-center p-6">
                <ZephyreProcessLoader
                    kind={fallbackState.kind}
                    label={fallbackState.ringLabel}
                    step={fallbackState.step}
                    size={180}
                />
            </div>
        );
    }

    if (sandboxError) {
        const busy = isGenerating || isImproving || isFixingError;
        return (
            <Empty>
                <EmptyHeader>
                    <EmptyMedia variant="icon" className="bg-destructive/10 text-destructive">
                        <CircleAlertIcon />
                    </EmptyMedia>
                    <EmptyTitle>The preview did not start</EmptyTitle>
                    <EmptyDescription className="wrap-anywhere">{sandboxError}</EmptyDescription>
                </EmptyHeader>
                <EmptyContent className="flex-row flex-wrap justify-center gap-2">
                    <Button disabled={!hasFiles || busy} onClick={onRetryStart}>
                        <RefreshCwIcon data-icon="inline-start" />
                        Try again
                    </Button>
                    {onFixError ? (
                        <Button variant="outline" disabled={busy} onClick={onFixError}>
                            {isFixingError ? <Spinner data-icon="inline-start" /> : <WrenchIcon data-icon="inline-start" />}
                            {isFixingError ? "Fixing" : "Fix with AI"}
                        </Button>
                    ) : null}
                </EmptyContent>
            </Empty>
        );
    }

    return (
        <Empty>
            <EmptyHeader>
                <EmptyMedia variant="icon">
                    <AppWindowIcon />
                </EmptyMedia>
                <EmptyTitle>Your app will run here</EmptyTitle>
                <EmptyDescription>Describe it in the chat to start building.</EmptyDescription>
            </EmptyHeader>
        </Empty>
    );
}

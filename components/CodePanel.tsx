"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { sessionEnded } from "@/lib/auth/session-ended";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { ACTION_COST, type Plan } from "@/lib/plans/catalog";
import { hasFeature } from "@/lib/plans/entitlements";
import { refuseForCredits } from "@/lib/run-refusal";
import { resolveWorkspaceLoaderState } from "@/lib/process-loader";
import { appendPreviewLog, readPreviewLog, type PreviewLogEntry } from "@/lib/preview-log";
import type { AgentProcessData, CodePanelTab, FileData, StatusStep } from "@/types/workspace";
import { getFileIcon } from "@/components/ui/file-icons";
import {
    ErrorInfo,
    parseRawError,
    buildErrorFixPrompt,
    formatErrorFixDisplay,
    isPreviewNoise,
} from "@/lib/error-fixer";
import { isTrustedPreviewOrigin } from "@/lib/security";
import { usePreviewScale } from "@/hooks/usePreviewScale";
import { useAutoRepair } from "@/hooks/useAutoRepair";
import { AUTO_REPAIR_LABEL, repairWait, type FreshBuild, type RepairOptions } from "@/lib/auto-repair";
import { useSandbox } from "@/hooks/useSandbox";
import { CodeToolbar } from "@/components/code-panel/CodeToolbar";
import { ErrorRecoveryBanner } from "@/components/code-panel/ErrorRecoveryBanner";
import { FileExplorer } from "@/components/code-panel/FileExplorer";
import { LogsPane } from "@/components/code-panel/LogsPane";
import { StatusStrip, type StripState } from "@/components/code-panel/StatusStrip";
import { PreviewPane, type Viewport } from "@/components/code-panel/PreviewPane";
import { ImproveDrawer } from "@/components/code-panel/ImproveDrawer";

const CodeMirrorEditor = dynamic(
    () => import("@/components/editor/CodeMirrorEditor").then((mod) => mod.CodeMirrorEditor),
    {
        ssr: false,
        loading: () => <Skeleton className="flex-1 rounded-lg" />,
    }
);

interface CodePanelProps {
    activeTab: CodePanelTab;
    onTabChange: (tab: CodePanelTab) => void;
    /** Details of the newest finished run, for the status line and the Logs tab. */
    lastRun?: AgentProcessData | null;
    /** Set while an older version is on screen. It can be looked at, not changed. */
    viewedVersion?: number | null;
    workspaceId?: string | null;
    workspaceSandboxId?: string | null;
    fileData: FileData | null;
    authoritativeFileData?: FileData | null;
    streamingPaths?: Set<string>;
    activeStreamingFile?: string | null;
    streamRunId?: number;
    onVisualCodeVisibilityChange?: (isVisible: boolean) => void;
    isGenerating: boolean;
    statusLog: StatusStep[];
    onImprove: (userRequest: string, options?: { displayContent?: string }) => Promise<boolean>;
    onFixError: (error: string, displayMessage?: string, options?: RepairOptions) => Promise<boolean>;
    /** The build that is repaired once by itself if its preview crashes. */
    freshBuild?: FreshBuild | null;
    onFilePatch: (patches: FileData, options?: { replaceFiles?: boolean }) => void;
    appTitle: string | null;
    isImproving: boolean;
    plan: Plan;
    credits: number;
    onToggleView: () => void;
    isChatOpen?: boolean;
    onToggleChat?: () => void;
    onInspectElement?: (targetLabel: string) => void;
    isRevertingSnapshot?: boolean;
}

export function CodePanel({
    activeTab,
    onTabChange,
    lastRun,
    viewedVersion = null,
    workspaceId,
    workspaceSandboxId,
    fileData,
    authoritativeFileData,
    streamingPaths,
    activeStreamingFile,
    streamRunId = 0,
    onVisualCodeVisibilityChange,
    isGenerating,
    statusLog,
    onImprove,
    onFixError,
    freshBuild,
    onFilePatch,
    appTitle,
    isImproving,
    plan,
    credits,
    onToggleView,
    isChatOpen,
    onToggleChat,
    onInspectElement,
    isRevertingSnapshot = false,
}: CodePanelProps) {
    const [viewport, setViewport] = useState<Viewport>("desktop");
    const [selectedFile, setSelectedFile] = useState<string>("/src/App.jsx");
    const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
    const [copied, setCopied] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [improveInput, setImproveInput] = useState("");
    const [showImproveInput, setShowImproveInput] = useState(false);
    const [previewError, setPreviewError] = useState<ErrorInfo | null>(null);
    const [showErrorDetails, setShowErrorDetails] = useState(false);
    const [isFixingError, setIsFixingError] = useState(false);
    const [isInspectorActive, setIsInspectorActive] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [manualOverrideRunId, setManualOverrideRunId] = useState<number | null>(null);
    const [isPolishingUi, setIsPolishingUi] = useState(false);
    const [previewLogs, setPreviewLogs] = useState<PreviewLogEntry[]>([]);

    const isOldVersion = viewedVersion !== null;
    const realFileData = authoritativeFileData !== undefined ? authoritativeFileData : fileData;

    useEffect(() => {
        onVisualCodeVisibilityChange?.(activeTab === "code");
    }, [activeTab, onVisualCodeVisibilityChange]);

    const {
        sandboxId,
        previewUrl,
        isStartingSandbox,
        sandboxError,
        backendError,
        isIframeLoading,
        setIsIframeLoading,
        isSyncing,
        iframeRef,
        startSandbox,
        scheduleManualSync,
        flushPendingSync,
        clearPostFixReloadTimer,
        markFixPending,
        clearErrors,
    } = useSandbox({
        workspaceId,
        workspaceSandboxId,
        fileData: realFileData,
        isGenerating,
        isImproving,
        previewError,
    });

    const previewUrlRef = useRef<string | null>(previewUrl);
    const fileDataRef = useRef(realFileData);
    const sandboxIdRef = useRef<string | null>(sandboxId);
    const startSandboxRef = useRef(startSandbox);

    useEffect(() => {
        previewUrlRef.current = previewUrl;
    }, [previewUrl]);

    useEffect(() => {
        fileDataRef.current = realFileData;
    }, [realFileData]);

    useEffect(() => {
        sandboxIdRef.current = sandboxId;
    }, [sandboxId]);

    useEffect(() => {
        startSandboxRef.current = startSandbox;
    }, [startSandbox]);

    const { scale: frameScale, reportSize: reportPreviewSize } = usePreviewScale(iframeRef);

    // Listen for live compile & runtime error events and inspector selections
    useEffect(() => {
        const handleMessage = (event: MessageEvent) => {
            const iframeWin = iframeRef.current?.contentWindow;
            if (!iframeWin || event.source !== iframeWin) return;
            const appOrigin = typeof window !== "undefined" ? window.location.origin : "";
            if (!isTrustedPreviewOrigin(event.origin, appOrigin)) return;
            if (!event.data || typeof event.data !== "object") return;

            if (event.data.source === "zephyre-preview-error") {
                if (isOldVersion || isPreviewNoise(event.data.message)) return;
                const error = parseRawError(event.data);
                setPreviewError(error);
                setPreviewLogs((entries) =>
                    appendPreviewLog(entries, {
                        level: "error",
                        text: `${error.file ? `${error.file}${error.line ? `:${error.line}` : ""}  ` : ""}${error.message}`,
                    })
                );
            } else if (event.data.source === "zephyre-preview-console") {
                const entry = readPreviewLog(event.data);
                if (entry && !isPreviewNoise(entry.text)) {
                    setPreviewLogs((entries) => appendPreviewLog(entries, entry));
                }
            } else if (event.data.source === "zephyre-preview-size") {
                reportPreviewSize(event.data);
            } else if (event.data.source === "zephyre-preview-clear") {
                clearPostFixReloadTimer();
                setPreviewError(null);
                setShowErrorDetails(false);
            } else if (event.data.source === "zephyre-preview-mounted") {
                clearPostFixReloadTimer();
                setIsIframeLoading(false);
                setPreviewError(null);
            } else if (event.data.source === "zephyre-element-inspected") {
                setIsInspectorActive(false);
                if (isOldVersion) return;
                const tag = event.data.tagName || "element";
                const text = event.data.textSnippet ? ` "${event.data.textSnippet}"` : "";
                const label = event.data.componentHint
                    ? `${event.data.componentHint} (<${tag}>)`
                    : `<${tag}>${text}`;
                onInspectElement?.(label);
                toast.success(`Target element selected: ${label}`);
            }
        };

        window.addEventListener("message", handleMessage);
        return () => window.removeEventListener("message", handleMessage);
    }, [isOldVersion, onInspectElement, clearPostFixReloadTimer, setIsIframeLoading, iframeRef, reportPreviewSize]);

    const handleToggleInspector = useCallback(() => {
        setIsInspectorActive((prev) => {
            const next = !prev;
            try {
                let targetOrigin = "*";
                if (previewUrlRef.current?.startsWith("http")) {
                    targetOrigin = new URL(previewUrlRef.current).origin;
                } else if (typeof window !== "undefined") {
                    targetOrigin = window.location.origin;
                }
                iframeRef.current?.contentWindow?.postMessage(
                    { type: "zephyre-toggle-inspector", enabled: next },
                    targetOrigin
                );
            } catch {
                // Ignore cross-origin postMessage race conditions
            }
            if (next) {
                toast.info("Click any element in the preview to target it in your prompt");
            }
            return next;
        });
    }, [iframeRef]);

    const activeError = useMemo(() => {
        // Fixing works on the current version, so errors of an older one aren't offered.
        if (isOldVersion) return null;
        if (previewError) return previewError;
        if (backendError) return parseRawError(backendError);
        if (sandboxError) return parseRawError(sandboxError);
        return null;
    }, [isOldVersion, previewError, backendError, sandboxError]);

    const handleFixActiveError = useCallback(async (options?: RepairOptions) => {
        if (!activeError || !realFileData) return;
        setIsFixingError(true);
        markFixPending(true);
        try {
            const prompt = buildErrorFixPrompt(activeError, realFileData);
            const display = options?.automatic
                ? `${AUTO_REPAIR_LABEL} ${formatErrorFixDisplay(activeError).slice(3)}`
                : formatErrorFixDisplay(activeError);
            if (!(await onFixError(prompt, display, options))) markFixPending(false);
        } catch (err) {
            markFixPending(false);
            console.error("[CodePanel] Fix error failed:", err);
            toast.error("Auto-fix failed. Please try again.");
        } finally {
            setIsFixingError(false);
        }
    }, [activeError, realFileData, onFixError, markFixPending]);

    const repairable = isOldVersion ? null : freshBuild;
    /** Someone who clicks before the free repair starts gets it, instead of paying for the same thing. */
    const handleFixClick = () => {
        const isFree = repairable && realFileData && repairWait(activeError, realFileData) !== null;
        return handleFixActiveError(isFree ? { automatic: true, isClicked: true } : undefined);
    };

    useAutoRepair({
        build: repairable,
        error: activeError,
        project: realFileData,
        isBusy: isGenerating || isImproving || isStartingSandbox || isSyncing || isRevertingSnapshot,
        onRepair: () => void handleFixActiveError({ automatic: true }),
    });

    const handleDismissError = useCallback(() => {
        setPreviewError(null);
        clearErrors();
    }, [clearErrors]);

    // De-duplicate files: if /src/App.jsx exists, suppress any legacy root /App.jsx
    const files = useMemo(() => {
        const raw = fileData?.files ?? {};
        const cleaned: Record<string, { code: string }> = {};
        for (const [k, v] of Object.entries(raw)) {
            if (k === "/App.jsx" && (raw["/src/App.jsx"] || raw["src/App.jsx"])) continue;
            cleaned[k] = v;
        }
        return cleaned;
    }, [fileData?.files]);

    const fileList = useMemo(() => Object.keys(files), [files]);

    const filteredFileList = useMemo(() => {
        if (!searchQuery.trim()) return fileList;
        const q = searchQuery.toLowerCase();
        return fileList.filter((path) => path.toLowerCase().includes(q));
    }, [fileList, searchQuery]);

    const activeFile = useMemo(() => {
        const userOverrodeCurrentRun =
            manualOverrideRunId !== null && manualOverrideRunId === streamRunId;
        if (activeStreamingFile && !userOverrodeCurrentRun) {
            const streamExists =
                files[activeStreamingFile] ||
                (activeStreamingFile.startsWith("/") && files[activeStreamingFile.slice(1)]) ||
                (!activeStreamingFile.startsWith("/") && files["/" + activeStreamingFile]);
            if (streamExists) {
                return activeStreamingFile;
            }
        }

        if (fileList.length === 0) return selectedFile;
        const hasExact = files[selectedFile];
        const hasAlt1 = selectedFile.startsWith("/") && files[selectedFile.slice(1)];
        const hasAlt2 = !selectedFile.startsWith("/") && files["/" + selectedFile];

        if (hasExact || hasAlt1 || hasAlt2) {
            return selectedFile;
        }

        return files["/src/App.jsx"]
            ? "/src/App.jsx"
            : files["/App.jsx"]
            ? "/App.jsx"
            : files["/main.py"]
            ? "/main.py"
            : files["/server.js"]
            ? "/server.js"
            : files["/index.html"]
            ? "/index.html"
            : fileList[0] || selectedFile;
    }, [
        activeStreamingFile,
        fileList,
        files,
        manualOverrideRunId,
        selectedFile,
        streamRunId,
    ]);

    const effectiveCollapsedFolders = useMemo(() => {
        if (!activeStreamingFile || collapsedFolders.size === 0) {
            return collapsedFolders;
        }
        const next = new Set(collapsedFolders);
        const parts = activeStreamingFile.split("/").filter(Boolean);
        let acc = "";
        let changed = false;
        for (let i = 0; i < parts.length - 1; i++) {
            acc += "/" + parts[i];
            if (next.delete(acc)) {
                changed = true;
            }
        }
        return changed ? next : collapsedFolders;
    }, [collapsedFolders, activeStreamingFile]);

    const selectedCode = useMemo(() => {
        if (files[activeFile]) return files[activeFile].code;
        if (activeFile.startsWith("/") && files[activeFile.slice(1)]) {
            return files[activeFile.slice(1)].code;
        }
        if (!activeFile.startsWith("/") && files["/" + activeFile]) {
            return files["/" + activeFile].code;
        }
        return "";
    }, [files, activeFile]);

    const handleSelectFileManually = useCallback(
        (path: string) => {
            if (isGenerating || isImproving || (streamingPaths && streamingPaths.size > 0)) {
                setManualOverrideRunId(streamRunId);
            }
            setSelectedFile(path);
        },
        [isGenerating, isImproving, streamRunId, streamingPaths]
    );

    const handleCodeChange = (newCode: string) => {
        if (!realFileData || !activeFile || isGenerating || isImproving || isOldVersion) return;

        let targetKey = activeFile;
        const baseFiles = realFileData.files || {};
        if (!baseFiles[targetKey]) {
            if (targetKey.startsWith("/") && baseFiles[targetKey.slice(1)]) targetKey = targetKey.slice(1);
            else if (!targetKey.startsWith("/") && baseFiles["/" + targetKey]) targetKey = "/" + targetKey;
        }

        const updatedFiles = {
            ...baseFiles,
            [targetKey]: { code: newCode },
        };

        const isApp = targetKey.endsWith("App.jsx") || targetKey.endsWith("App.js");
        if (isApp) {
            if (updatedFiles["/App.jsx"]) updatedFiles["/App.jsx"] = { code: newCode };
            if (updatedFiles["App.jsx"]) updatedFiles["App.jsx"] = { code: newCode };
            if (updatedFiles["/src/App.jsx"]) updatedFiles["/src/App.jsx"] = { code: newCode };
            if (updatedFiles["src/App.jsx"]) updatedFiles["src/App.jsx"] = { code: newCode };
        }

        onFilePatch(
            {
                files: updatedFiles,
                dependencies: realFileData.dependencies ?? {},
                title: realFileData.title,
            },
            { replaceFiles: true }
        );

        scheduleManualSync(updatedFiles, targetKey, newCode);
    };

    // Edits are sent in batches; send what is waiting before the preview is looked at.
    const flushPendingSyncRef = useRef(flushPendingSync);
    useEffect(() => {
        flushPendingSyncRef.current = flushPendingSync;
    }, [flushPendingSync]);
    useEffect(() => {
        if (activeTab === "preview") flushPendingSyncRef.current();
    }, [activeTab]);

    const handleReloadPreview = () => {
        const frame = iframeRef.current;
        if (!frame || !previewUrl) return;
        setIsIframeLoading(true);
        frame.src = previewUrl;
    };

    const handleToggleFolder = (folderPath: string) => {
        setCollapsedFolders((prev) => {
            const next = new Set(prev);
            if (next.has(folderPath)) {
                next.delete(folderPath);
            } else {
                next.add(folderPath);
            }
            return next;
        });
    };

    const handleCopyUrl = async () => {
        if (!previewUrl) return;
        try {
            const absoluteUrl = previewUrl.startsWith("/")
                ? `${window.location.origin}${previewUrl}`
                : previewUrl;
            await navigator.clipboard.writeText(absoluteUrl);
            setCopied(true);
            toast.success("Preview link copied");
            setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error("Could not copy the link");
        }
    };

    const handleExportZip = async () => {
        if (isExporting || !realFileData?.files) return;
        setIsExporting(true);

        try {
            const { default: JSZip } = await import("jszip");
            const zip = new JSZip();
            for (const [path, fileObj] of Object.entries(realFileData.files)) {
                const cleanPath = path.startsWith("/") ? path.slice(1) : path;
                if (cleanPath.split(/[\\/]/).includes("..")) continue;
                zip.file(cleanPath, fileObj.code);
            }

            const blob = await zip.generateAsync({ type: "blob" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `${(realFileData.title || "zephyre-app").toLowerCase().replace(/\s+/g, "-")}.zip`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast.success("Project ZIP downloaded!");
        } catch (err) {
            console.error("ZIP export failed:", err);
            toast.error("Failed to export project ZIP");
        } finally {
            setIsExporting(false);
        }
    };

    const handleImproveSubmit = async () => {
        const trimmed = improveInput.trim();
        if (!trimmed || isImproving) return;
        setImproveInput("");
        setShowImproveInput(false);
        if (await onImprove(trimmed)) return;
        // It was refused or lost, so what was typed comes back.
        setImproveInput((current) => current || trimmed);
        setShowImproveInput(true);
    };

    // The Pro agent polishes on Pro. Other plans use the normal builder.
    const isProUser = hasFeature(plan, "pro_agent");

    const handlePolishUi = useCallback(async () => {
        if (!sandboxId || !workspaceId || !previewUrl || isPolishingUi || isGenerating || isImproving) {
            return;
        }
        const polishCost = isProUser ? ACTION_COST.polish : ACTION_COST.change;
        if (credits < polishCost) {
            refuseForCredits(polishCost, credits);
            return;
        }
        setIsPolishingUi(true);
        const toastId = toast.loading("Auditing live desktop & mobile layouts…");
        try {
            const res = await fetch("/api/visual-audit", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sandboxId, workspaceId }),
            });
            if (res.status === 401) {
                toast.dismiss(toastId);
                sessionEnded();
                return;
            }
            const data = await res.json().catch(() => null);
            if (!res.ok || !data) {
                toast.error(data?.error || `Visual UI audit failed (${res.status})`, { id: toastId });
                return;
            }
            if (data.clean || !data.surgicalFixPrompt) {
                toast.success(data.summary || "Visual audit passed — layout looks crisp!", {
                    id: toastId,
                });
                return;
            }
            const issueCount = Array.isArray(data.issues) ? data.issues.length : 1;
            const displaySummary = `✨ Polish UI — Fix ${issueCount} layout issue${issueCount > 1 ? "s" : ""}`;
            toast.info(
                `Found ${issueCount} visual fix${issueCount > 1 ? "es" : ""} — polishing UI…`,
                { id: toastId }
            );
            if (isProUser) {
                await onImprove(data.surgicalFixPrompt, { displayContent: displaySummary });
            } else {
                await onFixError(data.surgicalFixPrompt, displaySummary);
            }
        } catch (err) {
            console.error("[CodePanel] Visual audit failed:", err);
            toast.error("Visual audit failed. Please try again.", { id: toastId });
        } finally {
            setIsPolishingUi(false);
        }
    }, [
        sandboxId,
        workspaceId,
        previewUrl,
        isPolishingUi,
        isGenerating,
        isImproving,
        credits,
        isProUser,
        onImprove,
        onFixError,
    ]);

    const codeProcessState = useMemo(
        () =>
            resolveWorkspaceLoaderState({
                isGenerating,
                isImproving,
                isFixingError,
                isPolishingUi,
                isRevertingSnapshot,
                isStartingSandbox: false,
                hasPreviewUrl: Boolean(previewUrl),
                hasFiles: fileList.length > 0,
                hasStreamingActivity: Boolean(streamingPaths?.size || activeStreamingFile),
                activeStreamingFile,
                statusLog,
            }),
        [
            isGenerating,
            isImproving,
            isFixingError,
            isPolishingUi,
            isRevertingSnapshot,
            previewUrl,
            fileList.length,
            streamingPaths,
            activeStreamingFile,
            statusLog,
        ]
    );

    const lineCount = useMemo(
        () => Object.values(files).reduce((total, file) => total + file.code.split("\n").length, 0),
        [files]
    );
    const errorCount = activeError ? 1 : 0;
    const isBusy = isGenerating || isImproving || isPolishingUi || isRevertingSnapshot || isStartingSandbox;

    const stripState: StripState = codeProcessState
        ? { tone: "working", label: codeProcessState.step || codeProcessState.ringLabel }
        : isStartingSandbox
          ? { tone: "working", label: "Starting the preview" }
          : viewedVersion !== null
            ? { tone: "idle", label: `Viewing V${viewedVersion}, read only` }
            : isSyncing
              ? { tone: "working", label: "Syncing changes" }
              : activeError
                ? { tone: "error", label: "Needs a fix" }
                : previewUrl
                  ? { tone: "live", label: "Live" }
                  : { tone: "idle", label: fileList.length > 0 ? "Preview is off" : "No app yet" };
    const stack = files["/main.py"] || files["/app.py"]
        ? "Python"
        : fileList.length > 0
          ? files["/server.js"]
              ? "React, Vite, Express"
              : "React, Vite"
          : null;

    return (
        <div className="@container flex h-full w-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground">
            <Tabs
                value={activeTab}
                onValueChange={(value) => onTabChange(value as CodePanelTab)}
                className="flex h-full w-full flex-col gap-0 overflow-hidden"
            >
                <CodeToolbar
                    activeTab={activeTab}
                    isChatOpen={isChatOpen}
                    onOpenChat={onToggleChat}
                    onShowChatOnPhone={onToggleView}
                    previewUrl={previewUrl}
                    onReload={handleReloadPreview}
                    copied={copied}
                    onCopyUrl={handleCopyUrl}
                    viewport={viewport}
                    onViewportChange={setViewport}
                    isInspecting={isInspectorActive}
                    onToggleInspect={handleToggleInspector}
                    canPolish={Boolean(previewUrl && sandboxId && workspaceId) && !isOldVersion}
                    isPolishing={isPolishingUi}
                    onPolish={handlePolishUi}
                    onRestart={() => realFileData && startSandbox(realFileData, sandboxId)}
                    isBusy={isBusy}
                    canInspect={!isOldVersion}
                    canExport={fileList.length > 0}
                    isExporting={isExporting}
                    onExport={handleExportZip}
                />
                <StatusStrip
                    state={stripState}
                    errorCount={errorCount}
                    fileCount={fileList.length}
                    lineCount={lineCount}
                    packageCount={Object.keys(realFileData?.dependencies ?? {}).length}
                    stack={stack}
                    sandboxId={sandboxId}
                    lastRun={isGenerating || isImproving ? null : lastRun}
                    onOpenCode={() => onTabChange("code")}
                    onOpenLogs={() => onTabChange("logs")}
                />

                {/* Preview Tab */}
                <TabsContent
                    value="preview"
                    keepMounted
                    className={cn(
                        "relative flex-1 min-h-0 min-w-0 m-0 p-0 flex flex-col items-center justify-center bg-z-canvas overflow-hidden",
                        activeTab !== "preview" && "hidden!"
                    )}
                >
                    <PreviewPane
                        previewUrl={previewUrl}
                        viewport={viewport}
                        frameScale={frameScale}
                        iframeRef={iframeRef}
                        isIframeLoading={isIframeLoading}
                        onIframeLoad={() => setIsIframeLoading(false)}
                        appTitle={appTitle}
                        isGenerating={isGenerating}
                        isImproving={isImproving}
                        isStartingSandbox={isStartingSandbox}
                        isPolishingUi={isPolishingUi}
                        isRevertingSnapshot={isRevertingSnapshot}
                        activeStreamingFile={activeStreamingFile}
                        hasStreamingActivity={Boolean(streamingPaths?.size || activeStreamingFile)}
                        statusLog={statusLog}
                        sandboxError={sandboxError}
                        activeError={activeError}
                        showErrorDetails={showErrorDetails}
                        onToggleDetails={() => setShowErrorDetails((prev) => !prev)}
                        isFixingError={isFixingError}
                        hasFiles={Boolean(realFileData)}
                        onRetryStart={() => realFileData && startSandbox(realFileData)}
                        onFixError={isOldVersion ? undefined : () => void handleFixClick()}
                        onDismissError={handleDismissError}
                    />
                </TabsContent>

                {/* Code Tab */}
                <TabsContent
                    value="code"
                    keepMounted
                    className={cn(
                        "flex-1 min-h-0 min-w-0 m-0 p-2 sm:p-2.5 flex flex-col @2xl:flex-row gap-2 sm:gap-2.5 overflow-hidden bg-background",
                        activeTab !== "code" && "hidden!"
                    )}
                >
                    <FileExplorer
                        filteredFileList={filteredFileList}
                        activeFile={activeFile}
                        onSelectFile={handleSelectFileManually}
                        collapsedFolders={effectiveCollapsedFolders}
                        onToggleFolder={handleToggleFolder}
                        searchQuery={searchQuery}
                        onSearchChange={setSearchQuery}
                        streamingPaths={streamingPaths}
                        activeStreamingFile={activeStreamingFile}
                        isProcessing={Boolean(codeProcessState)}
                    />

                    <div className="relative flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
                        <CodeMirrorEditor
                            value={selectedCode}
                            filePath={activeFile}
                            onChange={handleCodeChange}
                            readOnly={
                                isGenerating ||
                                isImproving ||
                                isOldVersion ||
                                Boolean(streamingPaths?.has(activeFile))
                            }
                            isSyncing={isSyncing && !isGenerating && !isImproving}
                            isStreamingFile={Boolean(
                                activeStreamingFile === activeFile ||
                                    streamingPaths?.has(activeFile)
                            )}
                            processState={codeProcessState}
                            getFileIcon={getFileIcon}
                        />

                        {activeError && !codeProcessState && (
                            <ErrorRecoveryBanner
                                activeError={activeError}
                                fallbackTitle="Syntax Error"
                                showErrorDetails={showErrorDetails}
                                onToggleDetails={() => setShowErrorDetails((prev) => !prev)}
                                isBusy={Boolean(isGenerating || isImproving || isFixingError)}
                                onFix={handleFixClick}
                                onDismiss={handleDismissError}
                            />
                        )}
                    </div>
                </TabsContent>

                <TabsContent value="logs" className="m-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
                    <LogsPane
                        steps={isGenerating || isImproving ? statusLog : lastRun?.steps ?? []}
                        isRunning={isGenerating || isImproving}
                        entries={previewLogs}
                        onClear={() => setPreviewLogs([])}
                        lastRun={lastRun}
                        dependencies={realFileData?.dependencies ?? {}}
                    />
                </TabsContent>
            </Tabs>

            {isProUser && !isOldVersion && (
                <ImproveDrawer
                    showImproveInput={showImproveInput}
                    onOpen={() => setShowImproveInput(true)}
                    onClose={() => setShowImproveInput(false)}
                    improveInput={improveInput}
                    onChangeInput={setImproveInput}
                    onSubmit={handleImproveSubmit}
                    isImproving={isImproving}
                />
            )}
        </div>
    );
}

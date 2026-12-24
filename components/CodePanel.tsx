"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import {
    Eye,
    Code2,
    Download,
    Loader2,
    MessageSquare,
    ExternalLink,
    Copy,
    Check,
    RefreshCw,
    Smartphone,
    Tablet,
    Monitor,
    PanelLeftOpen,
    Crosshair,
    History,
    RotateCcw,
    Sparkles,
} from "lucide-react";
import { toast } from "sonner";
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { MIN_CREDITS_TO_GENERATE } from "@/lib/constants";
import { resolveWorkspaceLoaderState } from "@/lib/process-loader";
import type { FileData, StatusStep, WorkspaceSnapshotSummary } from "@/types/workspace";
import { getFileIcon } from "@/components/ui/file-icons";
import {
    ErrorInfo,
    parseRawError,
    buildErrorFixPrompt,
    formatErrorFixDisplay,
} from "@/lib/error-fixer";
import { isTrustedPreviewOrigin } from "@/lib/security";
import { useSandbox } from "@/hooks/useSandbox";
import { ErrorRecoveryBanner } from "@/components/code-panel/ErrorRecoveryBanner";
import { FileExplorer } from "@/components/code-panel/FileExplorer";
import { PreviewPane, type Viewport } from "@/components/code-panel/PreviewPane";
import { ImproveDrawer } from "@/components/code-panel/ImproveDrawer";

const CodeMirrorEditor = dynamic(
    () => import("@/components/editor/CodeMirrorEditor").then((mod) => mod.CodeMirrorEditor),
    {
        ssr: false,
        loading: () => (
            <div className="flex flex-1 items-center justify-center bg-z-canvas text-xs font-mono text-z-muted">
                Loading code editor…
            </div>
        ),
    }
);

type ActiveTab = "preview" | "code";

interface CodePanelProps {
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
    onImprove: (userRequest: string, options?: { displayContent?: string }) => Promise<void>;
    onFixError: (error: string, displayMessage?: string) => Promise<void>;
    onFilePatch: (patches: FileData, options?: { replaceFiles?: boolean }) => void;
    appTitle: string | null;
    isImproving: boolean;
    isProUser: boolean;
    credits?: number;
    onToggleView: () => void;
    isChatOpen?: boolean;
    onToggleChat?: () => void;
    onInspectElement?: (targetLabel: string) => void;
    snapshots?: WorkspaceSnapshotSummary[];
    onRevertSnapshot?: (snapshotId: string) => Promise<void>;
    isRevertingSnapshot?: boolean;
}

export function CodePanel({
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
    onFilePatch,
    appTitle,
    isImproving,
    isProUser,
    credits,
    onToggleView,
    isChatOpen,
    onToggleChat,
    onInspectElement,
    snapshots = [],
    onRevertSnapshot,
    isRevertingSnapshot = false,
}: CodePanelProps) {
    const [activeTab, setActiveTab] = useState<ActiveTab>("preview");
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

    // Listen for live compile & runtime error events and inspector selections
    useEffect(() => {
        const handleMessage = (event: MessageEvent) => {
            const iframeWin = iframeRef.current?.contentWindow;
            if (!iframeWin || event.source !== iframeWin) return;
            const appOrigin = typeof window !== "undefined" ? window.location.origin : "";
            if (!isTrustedPreviewOrigin(event.origin, appOrigin)) return;
            if (!event.data || typeof event.data !== "object") return;

            if (event.data.source === "zephyre-preview-error") {
                setPreviewError(parseRawError(event.data));
            } else if (event.data.source === "zephyre-preview-clear") {
                clearPostFixReloadTimer();
                setPreviewError(null);
                setShowErrorDetails(false);
            } else if (event.data.source === "zephyre-preview-mounted") {
                clearPostFixReloadTimer();
                setIsIframeLoading(false);
                setPreviewError(null);
            } else if (event.data.source === "zephyre-request-restart") {
                if (fileDataRef.current) {
                    toast.info("Restarting cloud sandbox...");
                    startSandboxRef.current(fileDataRef.current, sandboxIdRef.current);
                }
            } else if (event.data.source === "zephyre-element-inspected") {
                setIsInspectorActive(false);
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
    }, [onInspectElement, clearPostFixReloadTimer, setIsIframeLoading, iframeRef]);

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
        if (previewError) return previewError;
        if (backendError) return parseRawError(backendError);
        if (sandboxError) return parseRawError(sandboxError);
        return null;
    }, [previewError, backendError, sandboxError]);

    const handleFixActiveError = useCallback(async () => {
        if (!activeError || !realFileData) return;
        setIsFixingError(true);
        markFixPending(true);
        try {
            const prompt = buildErrorFixPrompt(activeError, realFileData);
            const display = formatErrorFixDisplay(activeError);
            await onFixError(prompt, display);
        } catch (err) {
            markFixPending(false);
            console.error("[CodePanel] Fix error failed:", err);
            toast.error("Auto-fix failed. Please try again.");
        } finally {
            setIsFixingError(false);
        }
    }, [activeError, realFileData, onFixError, markFixPending]);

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
        if (!realFileData || !activeFile || isGenerating || isImproving) return;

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

    const handleTabChange = (val: string) => {
        if (val === "preview") {
            flushPendingSync();
        }
        setActiveTab(val as ActiveTab);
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
            toast.success("Live URL copied to clipboard!");
            setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error("Failed to copy URL");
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
        await onImprove(trimmed);
    };

    const handlePolishUi = useCallback(async () => {
        if (!sandboxId || !workspaceId || !previewUrl || isPolishingUi || isGenerating || isImproving) {
            return;
        }
        if (typeof credits === "number" && credits < MIN_CREDITS_TO_GENERATE) {
            toast.error("You're out of credits. Upgrade or wait for credits to polish UI.");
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

    return (
        <div className="@container flex h-full w-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground">
            <Tabs
                value={activeTab}
                onValueChange={handleTabChange}
                className="flex h-full w-full flex-col gap-0 overflow-hidden"
            >
                {/* Header Toolbar */}
                <div className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-z-surface px-2 sm:px-3.5 gap-1.5 sm:gap-2">
                    <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                        {onToggleChat && !isChatOpen && (
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={onToggleChat}
                                title="Open Chat"
                                className="hidden md:flex h-8 w-8 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 shrink-0 transition-colors"
                            >
                                <PanelLeftOpen className="h-4 w-4" />
                            </Button>
                        )}

                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={onToggleView}
                            className="h-8 gap-1 px-2 text-xs font-medium text-muted-foreground hover:text-foreground md:hidden"
                        >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span className="sr-only">Chat</span>
                        </Button>

                        <TabsList className="h-8 bg-muted/50 p-0.5 border border-border/60 rounded-lg">
                            <TabsTrigger
                                value="preview"
                                aria-label="Preview"
                                className="h-7 gap-1.5 rounded-md px-2.5 sm:px-3 text-xs font-medium text-muted-foreground data-active:bg-background data-active:text-foreground data-active:border-border/80 data-active:shadow-xs"
                            >
                                <Eye className="h-3.5 w-3.5" />
                                <span className="hidden @md:inline">Preview</span>
                            </TabsTrigger>
                            <TabsTrigger
                                value="code"
                                aria-label="Code"
                                className="h-7 gap-1.5 rounded-md px-2.5 sm:px-3 text-xs font-medium text-muted-foreground data-active:bg-background data-active:text-foreground data-active:border-border/80 data-active:shadow-xs"
                            >
                                <Code2 className="h-3.5 w-3.5" />
                                <span className="hidden @md:inline">Code</span>
                            </TabsTrigger>
                        </TabsList>
                    </div>

                    <div className="flex flex-1 items-center justify-center min-w-0 px-1 sm:px-2">
                        {activeTab === "preview" && previewUrl ? (
                            <div className="flex items-center gap-1 sm:gap-1.5 w-full max-w-lg justify-center min-w-0">
                                <div className="hidden @3xl:flex items-center gap-0.5 p-0.5 bg-muted/50 border border-border/60 rounded-lg shrink-0">
                                    <button
                                        onClick={() => setViewport("desktop")}
                                        title="Desktop view"
                                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                                            viewport === "desktop"
                                                ? "bg-background text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground"
                                        }`}
                                    >
                                        <Monitor className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                        onClick={() => setViewport("tablet")}
                                        title="Tablet view (768px)"
                                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                                            viewport === "tablet"
                                                ? "bg-background text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground"
                                        }`}
                                    >
                                        <Tablet className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                        onClick={() => setViewport("mobile")}
                                        title="Mobile view (375px)"
                                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                                            viewport === "mobile"
                                                ? "bg-background text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground"
                                        }`}
                                    >
                                        <Smartphone className="h-3.5 w-3.5" />
                                    </button>
                                </div>

                                <button
                                    onClick={handleToggleInspector}
                                    title={
                                        isInspectorActive
                                            ? "Click any element in preview to target it (Active)"
                                            : "Inspect element to target in prompt"
                                    }
                                    className={cn(
                                        "p-1.5 rounded-md border transition-all shrink-0 cursor-pointer flex items-center gap-1",
                                        isInspectorActive
                                            ? "border-z-accent/50 bg-z-accent/15 text-z-accent-text shadow-xs"
                                            : "border-border/60 bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted"
                                    )}
                                >
                                    <Crosshair
                                        className={`h-3.5 w-3.5 ${isInspectorActive ? "animate-spin text-z-accent-text" : ""}`}
                                    />
                                    <span className="hidden @5xl:inline text-[10px] font-mono font-medium">
                                        Inspect
                                    </span>
                                </button>

                                <div className="hidden @4xl:flex items-center gap-2 px-3 py-1 bg-background/70 border border-border/70 rounded-md text-xs font-mono text-z-muted min-w-0 flex-1 max-w-xs sm:max-w-sm">
                                    <span className="h-1.5 w-1.5 rounded-full bg-z-good animate-pulse shrink-0" />
                                    <span className="truncate select-all text-[11px] text-z-muted">
                                        {previewUrl}
                                    </span>
                                </div>

                                <a
                                    href={previewUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Open in new tab"
                                    className="p-1.5 rounded-md border border-border/60 bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0 cursor-pointer"
                                >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                            </div>
                        ) : null}
                    </div>

                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                        {previewUrl && (
                            <>
                                {sandboxId && workspaceId && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={handlePolishUi}
                                        disabled={Boolean(
                                            isGenerating ||
                                                isImproving ||
                                                isPolishingUi ||
                                                isRevertingSnapshot ||
                                                isStartingSandbox
                                        )}
                                        title="Run AI Visual QA & Polish UI across desktop and mobile viewports"
                                        aria-label="Polish UI"
                                        className="h-8 gap-1.5 px-2 sm:px-2.5 text-xs font-medium text-z-muted hover:text-foreground hover:bg-muted/60 disabled:opacity-50 cursor-pointer"
                                    >
                                        {isPolishingUi ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin text-z-accent-text" />
                                        ) : (
                                            <Sparkles className="h-3.5 w-3.5 text-z-accent-text" />
                                        )}
                                        <span className="hidden @4xl:inline">
                                            {isPolishingUi ? "Auditing…" : "Polish UI"}
                                        </span>
                                    </Button>
                                )}

                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => realFileData && startSandbox(realFileData, sandboxId)}
                                    title="Restart cloud sandbox container"
                                    className="hidden @lg:inline-flex h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
                                >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    <span className="hidden @4xl:inline">Restart</span>
                                </Button>

                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleCopyUrl}
                                    title="Share live URL"
                                    aria-label="Share URL"
                                    className="h-8 gap-1.5 px-2 sm:px-2.5 text-xs font-medium border-border/80 bg-background/60 text-z-ink hover:bg-muted hover:text-z-ink cursor-pointer"
                                >
                                    {copied ? (
                                        <Check className="h-3.5 w-3.5 text-z-good" />
                                    ) : (
                                        <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                                    )}
                                    <span className="hidden @3xl:inline">Share URL</span>
                                </Button>
                            </>
                        )}

                        {workspaceId && snapshots.length > 0 && onRevertSnapshot && (
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    disabled={Boolean(isGenerating || isImproving || isRevertingSnapshot)}
                                    title="Restore a previous AI checkpoint"
                                    aria-label="History"
                                    className="inline-flex items-center justify-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 disabled:opacity-50 disabled:pointer-events-none cursor-pointer transition-colors"
                                >
                                    {isRevertingSnapshot ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground" />
                                    ) : (
                                        <History className="h-3.5 w-3.5" />
                                    )}
                                    <span className="hidden @3xl:inline">History</span>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align="end"
                                    className="w-72 border-border bg-popover text-popover-foreground shadow-xl"
                                >
                                    <DropdownMenuGroup>
                                        <DropdownMenuLabel className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                            <span>Saved Checkpoints</span>
                                            <span className="text-[10px] font-mono text-z-muted">Latest 5</span>
                                        </DropdownMenuLabel>
                                        <DropdownMenuSeparator />
                                        {snapshots.map((snap) => {
                                            const ts = new Date(snap.createdAt);
                                            const timeLabel = Number.isNaN(ts.getTime())
                                                ? ""
                                                : ts.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                                            return (
                                                <DropdownMenuItem
                                                    key={snap.id}
                                                    onClick={() => onRevertSnapshot(snap.id)}
                                                    className="flex flex-col items-start gap-1 py-2 px-2.5 cursor-pointer"
                                                >
                                                    <div className="flex w-full items-center justify-between gap-2">
                                                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                                            <RotateCcw className="h-3 w-3 text-muted-foreground" />
                                                            v{snap.version} · {snap.source}
                                                        </span>
                                                        <span className="text-[10px] font-mono text-muted-foreground">
                                                            {timeLabel}
                                                        </span>
                                                    </div>
                                                    {snap.summary && (
                                                        <span className="line-clamp-1 w-full text-[11px] text-muted-foreground">
                                                            {snap.summary}
                                                        </span>
                                                    )}
                                                </DropdownMenuItem>
                                            );
                                        })}
                                    </DropdownMenuGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}

                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleExportZip}
                            disabled={isExporting || fileList.length === 0}
                            title="Export ZIP"
                            aria-label="Export ZIP"
                            className="h-8 gap-1.5 px-2 sm:px-2.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
                        >
                            {isExporting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Download className="h-3.5 w-3.5" />
                            )}
                            <span className="hidden @3xl:inline">Export ZIP</span>
                        </Button>
                    </div>
                </div>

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
                        onFixError={handleFixActiveError}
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
                        processingLabel={codeProcessState ? `${codeProcessState.ringLabel}…` : null}
                    />

                    <div className="relative flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
                        <CodeMirrorEditor
                            value={selectedCode}
                            filePath={activeFile}
                            onChange={handleCodeChange}
                            readOnly={
                                isGenerating ||
                                isImproving ||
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

                        {activeError && (
                            <ErrorRecoveryBanner
                                activeError={activeError}
                                fallbackTitle="Syntax Error"
                                showErrorDetails={showErrorDetails}
                                onToggleDetails={() => setShowErrorDetails((prev) => !prev)}
                                isBusy={Boolean(isGenerating || isImproving || isFixingError)}
                                onFix={handleFixActiveError}
                                onDismiss={handleDismissError}
                            />
                        )}
                    </div>
                </TabsContent>
            </Tabs>

            {isProUser && (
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

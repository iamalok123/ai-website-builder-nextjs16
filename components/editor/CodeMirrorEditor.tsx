"use client";

import React, { useMemo, useState, useCallback, useRef, useEffect } from "react";
import CodeMirror, { ViewUpdate, EditorView } from "@uiw/react-codemirror";
import { FileIcon } from "@/components/ui/file-icons";
import {
    CodeBlock,
    CodeBlockHeader,
    CodeBlockTitle,
    CodeBlockActions,
    CodeBlockCopyButton,
    CodeBlockFooter,
} from "@/components/ui/code-block";
import { Separator } from "@/components/ui/separator";
import { ZephyreAuroraOrb, ZephyreProcessLoader } from "@/components/OrbitalRingLoader";
import type { ProcessLoaderState } from "@/lib/process-loader";
import { toast } from "sonner";
import {
    shadcnCodeTheme,
    shadcnSyntaxHighlighting,
    getLanguageExtension,
    getLanguageName,
    formatBytes,
} from "./editor-theme";

interface CodeMirrorEditorProps {
    value: string;
    filePath: string;
    onChange: (value: string) => void;
    readOnly?: boolean;
    isSyncing?: boolean;
    isStreamingFile?: boolean;
    processState?: ProcessLoaderState | null;
    getFileIcon?: (filename: string) => React.ReactNode;
}

const textEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

const basicSetupConfig = {
    lineNumbers: true,
    highlightActiveLineGutter: true,
    highlightActiveLine: true,
    foldGutter: true,
    dropCursor: true,
    allowMultipleSelections: true,
    indentOnInput: true,
    bracketMatching: true,
    closeBrackets: true,
    autocompletion: false,
    rectangularSelection: true,
    crosshairCursor: true,
    highlightSelectionMatches: true,
    closeBracketsKeymap: true,
    defaultKeymap: true,
    searchKeymap: true,
    historyKeymap: true,
    foldKeymap: true,
};

function defaultGetFileIcon(filename: string) {
    return <FileIcon filename={filename} className="size-3.5 shrink-0" />;
}

export function CodeMirrorEditor({
    value,
    filePath,
    onChange,
    readOnly = false,
    isSyncing = false,
    isStreamingFile = false,
    processState = null,
    getFileIcon = defaultGetFileIcon,
}: CodeMirrorEditorProps) {
    const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
    const editorContainerRef = useRef<HTMLDivElement | null>(null);
    const userScrolledUpRef = useRef(false);

    useEffect(() => {
        userScrolledUpRef.current = false;
    }, [filePath, isStreamingFile]);

    useEffect(() => {
        const container = editorContainerRef.current;
        if (!container) return;
        const scroller = container.querySelector(".cm-scroller") as HTMLElement | null;
        if (!scroller) return;

        const handleScroll = () => {
            const distanceFromBottom =
                scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
            userScrolledUpRef.current = distanceFromBottom > 48;
        };

        scroller.addEventListener("scroll", handleScroll, { passive: true });
        return () => scroller.removeEventListener("scroll", handleScroll);
    }, [filePath, isStreamingFile]);

    useEffect(() => {
        if (!isStreamingFile || userScrolledUpRef.current) return;
        const scroller = editorContainerRef.current?.querySelector(".cm-scroller") as HTMLElement | null;
        if (!scroller) return;
        scroller.scrollTop = scroller.scrollHeight;
    }, [value, isStreamingFile]);

    // Calculate language and extensions dynamically based on active file
    const extensions = useMemo(() => {
        const langExt = getLanguageExtension(filePath);
        return [
            shadcnCodeTheme,
            shadcnSyntaxHighlighting,
            ...langExt,
            EditorView.lineWrapping,
        ];
    }, [filePath]);

    // Handle cursor position updates
    const handleUpdate = useCallback((viewUpdate: ViewUpdate) => {
        if (viewUpdate.selectionSet || viewUpdate.docChanged) {
            const state = viewUpdate.state;
            const mainPos = state.selection.main.head;
            const line = state.doc.lineAt(mainPos);
            setCursorPos({
                line: line.number,
                col: mainPos - line.from + 1,
            });
        }
    }, []);

    // Statistics
    const lineCount = useMemo(() => {
        if (!value) return 0;
        return value.split("\n").length;
    }, [value]);

    const byteSize = useMemo(() => {
        if (!value) return 0;
        return textEncoder ? textEncoder.encode(value).length : value.length;
    }, [value]);

    const languageName = useMemo(() => getLanguageName(filePath), [filePath]);
    const fileNameOnly = useMemo(() => {
        const parts = filePath.split("/").filter(Boolean);
        return parts[parts.length - 1] || filePath;
    }, [filePath]);
    const displayPath = useMemo(
        () => (filePath.startsWith("/") ? filePath.slice(1) : filePath),
        [filePath]
    );

    return (
        <CodeBlock className="flex-1 h-full rounded-lg border border-border bg-[#141416] dark:bg-[#141416] shadow-xs select-none">
            {/* ── shadcn CodeBlock Header Bar ── */}
            <CodeBlockHeader className="h-10 px-3.5 py-0 border-b border-border/60 bg-muted/15 justify-between">
                <CodeBlockTitle className="gap-2 font-sans text-xs sm:text-[13px] font-medium text-zinc-200">
                    <span className="shrink-0 flex items-center">{getFileIcon(fileNameOnly)}</span>
                    <span className="truncate font-mono text-xs text-zinc-200">{displayPath}</span>
                </CodeBlockTitle>

                <CodeBlockActions className="gap-2.5">
                    {/* Live Process / Streaming / Sandbox Sync Status */}
                    {isStreamingFile ? (
                        <div className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-background/60 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
                            <ZephyreAuroraOrb size={13} />
                            <span>Streaming…</span>
                        </div>
                    ) : isSyncing ? (
                        <div className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-background/60 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
                            <ZephyreAuroraOrb size={13} />
                            <span>Syncing…</span>
                        </div>
                    ) : processState ? (
                        <div className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-background/60 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
                            <ZephyreAuroraOrb size={13} />
                            <span>{processState.ringLabel}…</span>
                        </div>
                    ) : (
                        <div className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground font-normal">
                            <span className="size-1.5 rounded-full bg-emerald-400/90 shrink-0" />
                            <span className="hidden sm:inline">Synced to Sandbox</span>
                        </div>
                    )}

                    {/* Copy File Content Button */}
                    <CodeBlockCopyButton
                        value={value}
                        size="icon-sm"
                        className="size-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-white/[0.06]"
                        title="Copy file content"
                        onCopySuccess={() => toast.success("File content copied to clipboard!")}
                        onCopyError={() => toast.error("Failed to copy file content")}
                    />
                </CodeBlockActions>
            </CodeBlockHeader>

            {/* ── CodeMirror 6 Matte Neutral Editor Container ── */}
            <div
                ref={editorContainerRef}
                className="flex-1 relative min-h-0 min-w-0 bg-[#141416] overflow-hidden select-text"
            >
                <CodeMirror
                    value={value}
                    height="100%"
                    className="h-full w-full overflow-hidden text-[13px]"
                    theme="dark"
                    extensions={extensions}
                    onChange={onChange}
                    onUpdate={handleUpdate}
                    readOnly={readOnly}
                    basicSetup={basicSetupConfig}
                    placeholder="// Select a file from the explorer on the left..."
                />

                {/* Blocking hero aurora loader when thinking or no code rendered yet */}
                {processState &&
                    !isStreamingFile &&
                    (!value ||
                        processState.kind === "thinking" ||
                        processState.kind === "restoring" ||
                        processState.kind === "auditing") && (
                        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#141416]/88 backdrop-blur-xs p-6 text-center animate-in fade-in duration-200">
                            <ZephyreProcessLoader
                                kind={processState.kind}
                                label={processState.ringLabel}
                                heading={processState.heading}
                                detail={processState.detail}
                                size={164}
                            />
                        </div>
                    )}

                {/* Non-blocking aurora badge when streaming code live into editor */}
                {processState &&
                    (isStreamingFile ||
                        (Boolean(value) &&
                            processState.kind !== "thinking" &&
                            processState.kind !== "restoring" &&
                            processState.kind !== "auditing")) && (
                        <div className="pointer-events-none absolute bottom-3 right-3 z-20 max-w-[calc(100%-1.5rem)] animate-in fade-in slide-in-from-bottom-1 duration-200">
                            <ZephyreProcessLoader
                                layout="compact"
                                kind={processState.kind}
                                label={processState.ringLabel}
                                detail={processState.detail}
                            />
                        </div>
                    )}
            </div>

            {/* ── shadcn CodeBlock Footer Status Bar ── */}
            <CodeBlockFooter className="h-7 px-3.5 py-0 border-t border-border/60 bg-[#111113] text-[11px] font-mono text-muted-foreground">
                <div className="flex items-center gap-2.5 tabular-nums">
                    <span>
                        Ln {cursorPos.line}, Col {cursorPos.col}
                    </span>
                    <Separator orientation="vertical" className="hidden sm:block h-3 self-center bg-border/60" />
                    <span className="hidden sm:inline">
                        {lineCount} line{lineCount !== 1 ? "s" : ""}
                    </span>
                    <Separator orientation="vertical" className="hidden md:block h-3 self-center bg-border/60" />
                    <span className="hidden md:inline">{formatBytes(byteSize)}</span>
                </div>

                <div className="flex items-center gap-2.5">
                    <span className="hidden sm:inline">Spaces: 2</span>
                    <Separator orientation="vertical" className="hidden sm:block h-3 self-center bg-border/60" />
                    <span>UTF-8</span>
                    <Separator orientation="vertical" className="h-3 self-center bg-border/60" />
                    <span className="text-zinc-300 font-medium">{languageName}</span>
                </div>
            </CodeBlockFooter>
        </CodeBlock>
    );
}

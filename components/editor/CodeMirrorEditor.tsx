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
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { ProcessLoaderState } from "@/lib/process-loader";
import { cn } from "@/lib/utils";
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

    const statusLabel = isStreamingFile
        ? "Writing"
        : isSyncing
          ? "Syncing"
          : processState
            ? processState.ringLabel
            : null;

    return (
        <CodeBlock className="flex-1 h-full rounded-lg border border-border bg-z-surface select-none">
            {/* ── shadcn CodeBlock Header Bar ── */}
            <CodeBlockHeader className="h-10 px-3.5 py-0 border-b border-border/60 bg-muted/15 justify-between">
                <CodeBlockTitle className="gap-2 font-sans text-xs sm:text-[13px] font-medium text-z-ink">
                    <span className="shrink-0 flex items-center">{getFileIcon(fileNameOnly)}</span>
                    <span className="truncate font-mono text-xs text-z-ink">{displayPath}</span>
                </CodeBlockTitle>

                <CodeBlockActions className="gap-2.5">
                    {/* Live Process / Streaming / Sandbox Sync Status */}
                    {statusLabel ? (
                        <Badge variant="secondary">
                            <Spinner data-icon="inline-start" />
                            {statusLabel}
                        </Badge>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="size-1.5 shrink-0 rounded-full bg-z-good" />
                            <span className="hidden @xl:inline">Saved</span>
                        </span>
                    )}

                    {/* Copy File Content Button */}
                    <CodeBlockCopyButton
                        value={value}
                        size="icon-sm"
                        className="size-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-z-sunken"
                        title="Copy file content"
                        onCopySuccess={() => toast.success("File content copied to clipboard!")}
                        onCopyError={() => toast.error("Failed to copy file content")}
                    />
                </CodeBlockActions>
            </CodeBlockHeader>

            {/* ── CodeMirror 6 Matte Neutral Editor Container ── */}
            <div
                ref={editorContainerRef}
                className="flex-1 relative min-h-0 min-w-0 bg-z-surface overflow-hidden select-text"
            >
                <CodeMirror
                    value={value}
                    height="100%"
                    className="h-full w-full overflow-hidden text-[13px]"
                    theme="none"
                    extensions={extensions}
                    onChange={onChange}
                    onUpdate={handleUpdate}
                    readOnly={readOnly}
                    basicSetup={basicSetupConfig}
                    placeholder="Choose a file to read or edit it"
                />

                {/* Nothing to show yet: the shape of code instead of an empty editor */}
                {processState && !isStreamingFile && !value && (
                    <div role="status" className="absolute inset-0 z-20 flex flex-col gap-3 bg-z-surface p-5">
                        <span className="shimmer text-[13px] text-muted-foreground motion-reduce:shimmer-none">
                            {processState.step || processState.ringLabel}
                        </span>
                        {["w-1/3", "w-1/2", "w-2/5", "ml-6 w-3/5", "ml-6 w-1/2", "ml-12 w-2/5", "ml-12 w-1/2", "ml-6 w-1/4", "w-1/5"].map(
                            (width, i) => (
                                <Skeleton key={i} className={cn("h-3.5 max-w-lg", width)} />
                            )
                        )}
                    </div>
                )}
            </div>

            {/* ── shadcn CodeBlock Footer Status Bar ── */}
            <CodeBlockFooter className="h-7 px-3.5 py-0 border-t border-border/60 bg-z-surface text-[11px] font-mono whitespace-nowrap text-muted-foreground">
                <div className="flex items-center gap-2.5 tabular-nums">
                    <span>
                        Ln {cursorPos.line}, Col {cursorPos.col}
                    </span>
                    <Separator orientation="vertical" className="hidden @3xl:block h-3 self-center bg-border/60" />
                    <span className="hidden @3xl:inline">
                        {lineCount} line{lineCount !== 1 ? "s" : ""}
                    </span>
                    <Separator orientation="vertical" className="hidden @3xl:block h-3 self-center bg-border/60" />
                    <span className="hidden @3xl:inline">{formatBytes(byteSize)}</span>
                </div>

                <div className="flex items-center gap-2.5">
                    <span className="hidden @3xl:inline">Spaces: 2</span>
                    <Separator orientation="vertical" className="hidden @3xl:block h-3 self-center bg-border/60" />
                    <span>UTF-8</span>
                    <Separator orientation="vertical" className="h-3 self-center bg-border/60" />
                    <span className="text-z-muted font-medium">{languageName}</span>
                </div>
            </CodeBlockFooter>
        </CodeBlock>
    );
}

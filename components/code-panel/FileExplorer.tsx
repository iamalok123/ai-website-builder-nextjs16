"use client";

import { useMemo } from "react";
import { ChevronDown, ChevronRight, FolderTree, Search, X } from "lucide-react";
import { FolderIcon, getFileIcon } from "@/components/ui/file-icons";
import { ZephyreAuroraOrb } from "@/components/OrbitalRingLoader";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export interface FileTreeNode {
    name: string;
    path: string;
    isFolder: boolean;
    children?: FileTreeNode[];
}

export function buildFileTree(paths: string[]): FileTreeNode[] {
    interface InternalTree {
        [key: string]: {
            __node: FileTreeNode;
            __children: InternalTree;
        };
    }

    const root: InternalTree = {};

    for (const rawPath of paths) {
        const cleanPath = rawPath.startsWith("/") ? rawPath.slice(1) : rawPath;
        const parts = cleanPath.split("/").filter(Boolean);
        let current = root;

        let accumulated = "";
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            const isFile = i === parts.length - 1;
            accumulated += "/" + part;

            if (!current[part]) {
                current[part] = {
                    __node: {
                        name: part,
                        path: isFile ? rawPath : accumulated,
                        isFolder: !isFile,
                    },
                    __children: {},
                };
            }
            current = current[part].__children;
        }
    }

    function convert(obj: InternalTree): FileTreeNode[] {
        const result: FileTreeNode[] = [];
        for (const key of Object.keys(obj)) {
            const entry = obj[key];
            const node: FileTreeNode = { ...entry.__node };
            if (node.isFolder) {
                node.children = convert(entry.__children);
                node.children.sort((a, b) => {
                    if (a.isFolder && !b.isFolder) return -1;
                    if (!a.isFolder && b.isFolder) return 1;
                    return a.name.localeCompare(b.name);
                });
            }
            result.push(node);
        }
        return result.sort((a, b) => {
            if (a.isFolder && !b.isFolder) return -1;
            if (!a.isFolder && b.isFolder) return 1;
            return a.name.localeCompare(b.name);
        });
    }

    return convert(root);
}

function FileTreeNodeItem({
    node,
    selectedFile,
    onSelectFile,
    collapsedFolders,
    onToggleFolder,
    isSearching = false,
    streamingPaths,
    activeStreamingFile,
}: {
    node: FileTreeNode;
    selectedFile: string;
    onSelectFile: (path: string) => void;
    collapsedFolders: Set<string>;
    onToggleFolder: (path: string) => void;
    isSearching?: boolean;
    streamingPaths?: Set<string>;
    activeStreamingFile?: string | null;
}) {
    if (node.isFolder) {
        const isCollapsed = isSearching ? false : collapsedFolders.has(node.path);
        return (
            <div>
                <button
                    type="button"
                    onClick={() => onToggleFolder(node.path)}
                    className="group/row w-full flex items-center gap-1.5 h-7 px-2 rounded-md text-xs font-sans font-medium text-z-muted hover:text-z-ink hover:bg-z-sunken transition-colors text-left cursor-pointer"
                >
                    {isCollapsed ? (
                        <ChevronRight className="size-3.5 text-z-muted group-hover/row:text-z-muted shrink-0 transition-colors" />
                    ) : (
                        <ChevronDown className="size-3.5 text-z-muted group-hover/row:text-z-muted shrink-0 transition-colors" />
                    )}
                    <FolderIcon
                        folderName={node.name}
                        isOpen={!isCollapsed}
                        tone="neutral"
                        className="size-3.5 text-z-muted group-hover/row:text-z-ink shrink-0 transition-colors"
                    />
                    <span className="truncate">{node.name}</span>
                </button>
                {!isCollapsed && node.children && node.children.length > 0 && (
                    <div className="ml-3 pl-2 mt-0.5 border-l border-z-line space-y-0.5">
                        {node.children.map((child) => (
                            <FileTreeNodeItem
                                key={child.path}
                                node={child}
                                selectedFile={selectedFile}
                                onSelectFile={onSelectFile}
                                collapsedFolders={collapsedFolders}
                                onToggleFolder={onToggleFolder}
                                isSearching={isSearching}
                                streamingPaths={streamingPaths}
                                activeStreamingFile={activeStreamingFile}
                            />
                        ))}
                    </div>
                )}
            </div>
        );
    }

    const isSelected =
        selectedFile === node.path ||
        (node.path.startsWith("/") && selectedFile === node.path.slice(1)) ||
        (!node.path.startsWith("/") && selectedFile === "/" + node.path);

    const isStreaming = Boolean(
        streamingPaths &&
            (streamingPaths.has(node.path) ||
                (node.path.startsWith("/") && streamingPaths.has(node.path.slice(1))) ||
                (!node.path.startsWith("/") && streamingPaths.has("/" + node.path)))
    );
    const isActivelyTyping =
        Boolean(activeStreamingFile) &&
        (activeStreamingFile === node.path ||
            (node.path.startsWith("/") && activeStreamingFile === node.path.slice(1)) ||
            (!node.path.startsWith("/") && activeStreamingFile === "/" + node.path));

    return (
        <button
            type="button"
            onClick={() => onSelectFile(node.path)}
            aria-current={isSelected ? "page" : undefined}
            className={cn(
                "w-full flex items-center justify-between gap-2 h-7 px-2 rounded-md text-xs font-sans transition-all text-left truncate cursor-pointer",
                isSelected
                    ? "bg-z-sunken text-z-ink font-medium shadow-xs ring-1 ring-inset ring-z-line"
                    : isStreaming
                      ? "text-z-ink hover:bg-z-sunken"
                      : "text-z-muted hover:text-z-ink hover:bg-z-sunken"
            )}
        >
            <span className="flex items-center gap-2 min-w-0">
                {getFileIcon(node.name, "size-3.5 shrink-0")}
                <span className="truncate">{node.name}</span>
            </span>
            {isStreaming && (
                <span
                    className="relative flex h-2 w-2 shrink-0"
                    title={isActivelyTyping ? "Streaming code…" : "Queued to stream"}
                >
                    {isActivelyTyping && (
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-z-good opacity-75" />
                    )}
                    <span
                        className={cn(
                            "relative inline-flex h-2 w-2 rounded-full",
                            isActivelyTyping ? "bg-z-good" : "bg-z-good/50"
                        )}
                    />
                </span>
            )}
        </button>
    );
}

interface FileExplorerProps {
    filteredFileList: string[];
    activeFile: string;
    onSelectFile: (path: string) => void;
    collapsedFolders: Set<string>;
    onToggleFolder: (path: string) => void;
    searchQuery: string;
    onSearchChange: (value: string) => void;
    streamingPaths?: Set<string>;
    activeStreamingFile?: string | null;
    isProcessing?: boolean;
    processingLabel?: string | null;
}

export function FileExplorer({
    filteredFileList,
    activeFile,
    onSelectFile,
    collapsedFolders,
    onToggleFolder,
    searchQuery,
    onSearchChange,
    streamingPaths,
    activeStreamingFile,
    isProcessing = false,
    processingLabel,
}: FileExplorerProps) {
    const fileTree = useMemo(() => buildFileTree(filteredFileList), [filteredFileList]);

    return (
        <aside className="w-full h-2/5 max-h-72 @2xl:h-auto @2xl:max-h-none @2xl:w-56 @5xl:w-64 shrink-0 rounded-lg border border-border bg-z-surface flex flex-col overflow-hidden">
            {/* Explorer Header */}
            <div className="h-10 shrink-0 px-3 border-b border-border/60 bg-muted/15 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <FolderTree className="size-3.5 text-muted-foreground shrink-0" />
                    <span className="text-xs font-medium text-foreground tracking-tight truncate">
                        Explorer
                    </span>
                </div>
                <Badge
                    variant="secondary"
                    className="h-5 rounded-md px-1.5 font-mono text-[10px] font-medium text-muted-foreground bg-muted/60 border border-border/50 tabular-nums"
                >
                    {filteredFileList.length} {filteredFileList.length === 1 ? "file" : "files"}
                </Badge>
            </div>

            {/* File Filter Search */}
            <div className="p-2 border-b border-border/50">
                <div className="relative flex items-center">
                    <Search className="absolute left-2.5 size-3.5 text-muted-foreground pointer-events-none" />
                    <Input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Search code"
                        aria-label="Filter files"
                        className="h-8 pl-8 pr-7 text-xs font-sans bg-background/60 border-border/70 text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => onSearchChange("")}
                            aria-label="Clear search"
                            className="absolute right-1.5 p-1 rounded-sm text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
                        >
                            <X className="size-3" />
                        </button>
                    )}
                </div>
            </div>

            {/* File Tree */}
            <ScrollArea className="flex-1 min-h-0">
                <div className="p-2 space-y-0.5">
                    {fileTree.map((node) => (
                        <FileTreeNodeItem
                            key={node.path}
                            node={node}
                            selectedFile={activeFile}
                            onSelectFile={onSelectFile}
                            collapsedFolders={collapsedFolders}
                            onToggleFolder={onToggleFolder}
                            isSearching={Boolean(searchQuery.trim())}
                            streamingPaths={streamingPaths}
                            activeStreamingFile={activeStreamingFile}
                        />
                    ))}
                    {filteredFileList.length === 0 && (
                        <div className="px-3 py-8 flex flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
                            {searchQuery.trim() ? (
                                <span>No files matching &quot;{searchQuery}&quot;</span>
                            ) : isProcessing ? (
                                <>
                                    <ZephyreAuroraOrb size={20} />
                                    <span className="text-z-muted font-medium">
                                        {processingLabel || "Generating…"}
                                    </span>
                                </>
                            ) : (
                                <span>No files yet</span>
                            )}
                        </div>
                    )}
                </div>
            </ScrollArea>
        </aside>
    );
}

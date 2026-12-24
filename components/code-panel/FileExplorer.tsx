"use client";

import { useMemo } from "react";
import { ChevronDown, ChevronRight, FolderTree, Search, X } from "lucide-react";
import { FolderIcon, getFileIcon } from "@/components/ui/file-icons";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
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
                isActivelyTyping ? (
                    <Spinner aria-label="Writing" className="size-3 shrink-0" />
                ) : (
                    <span title="Waiting" className="size-1.5 shrink-0 rounded-full bg-muted-foreground/50" />
                )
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
                    className="h-5 rounded-md px-1.5 font-mono text-[11px] font-medium text-muted-foreground bg-muted/60 border border-border/50 tabular-nums"
                >
                    {filteredFileList.length} {filteredFileList.length === 1 ? "file" : "files"}
                </Badge>
            </div>

            {/* File Filter Search */}
            <div className="p-2 border-b border-border/50">
                <InputGroup className="h-8">
                    <InputGroupAddon>
                        <Search />
                    </InputGroupAddon>
                    <InputGroupInput
                        value={searchQuery}
                        onChange={(event) => onSearchChange(event.target.value)}
                        placeholder="Find a file"
                        aria-label="Find a file"
                        className="h-7 text-[13px] md:text-[13px]"
                    />
                    {searchQuery ? (
                        <InputGroupAddon align="inline-end">
                            <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => onSearchChange("")}>
                                <X />
                            </InputGroupButton>
                        </InputGroupAddon>
                    ) : null}
                </InputGroup>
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
                    {filteredFileList.length === 0 &&
                        (searchQuery.trim() || !isProcessing ? (
                            <p className="px-3 py-8 text-center text-[13px] wrap-anywhere text-muted-foreground">
                                {searchQuery.trim() ? `No file matches "${searchQuery}"` : "No files yet"}
                            </p>
                        ) : (
                            <div role="status" aria-label="Waiting for the first files" className="flex flex-col gap-2 p-1">
                                {["w-2/5", "w-3/5", "w-1/2", "w-2/3", "w-2/5", "w-3/5"].map((width, i) => (
                                    <Skeleton key={i} className={cn("h-5", width)} />
                                ))}
                            </div>
                        ))}
                </div>
            </ScrollArea>
        </aside>
    );
}

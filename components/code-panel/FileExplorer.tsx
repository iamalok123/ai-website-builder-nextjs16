"use client";

import { useMemo } from "react";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { FolderIcon, getFileIcon } from "@/components/ui/file-icons";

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
    depth,
    selectedFile,
    onSelectFile,
    collapsedFolders,
    onToggleFolder,
    isSearching = false,
    streamingPaths,
    activeStreamingFile,
}: {
    node: FileTreeNode;
    depth: number;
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
                    onClick={() => onToggleFolder(node.path)}
                    style={{ paddingLeft: `${depth * 14 + 8}px` }}
                    className="w-full flex items-center gap-1.5 py-1.5 pr-2 rounded-md text-xs font-mono text-zinc-300 hover:text-white hover:bg-white/5 transition-colors text-left"
                >
                    {isCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                    ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                    )}
                    <FolderIcon
                        folderName={node.name}
                        isOpen={!isCollapsed}
                        className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="truncate font-medium">{node.name}</span>
                </button>
                {!isCollapsed && node.children && (
                    <div className="space-y-0.5">
                        {node.children.map((child) => (
                            <FileTreeNodeItem
                                key={child.path}
                                node={child}
                                depth={depth + 1}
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
            onClick={() => onSelectFile(node.path)}
            style={{ paddingLeft: `${depth * 14 + 16}px` }}
            className={`w-full flex items-center justify-between gap-2 py-1.5 pr-2.5 rounded-md text-xs font-mono transition-colors text-left truncate ${
                isSelected
                    ? "bg-orange-500/20 text-orange-300 font-medium border-l-2 border-orange-500"
                    : isStreaming
                      ? "text-amber-200/90 hover:bg-white/5"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
            }`}
        >
            <span className="flex items-center gap-2 min-w-0">
                {getFileIcon(node.name)}
                <span className="truncate">{node.name}</span>
            </span>
            {isStreaming && (
                <span
                    className="relative flex h-2 w-2 shrink-0"
                    title={isActivelyTyping ? "Streaming code…" : "Queued to stream"}
                >
                    {isActivelyTyping && (
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                    )}
                    <span
                        className={`relative inline-flex h-2 w-2 rounded-full ${
                            isActivelyTyping ? "bg-amber-400" : "bg-amber-400/50"
                        }`}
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
}: FileExplorerProps) {
    const fileTree = useMemo(() => buildFileTree(filteredFileList), [filteredFileList]);

    return (
        <div className="w-64 shrink-0 border-r border-white/5 bg-[#0e0e14] flex flex-col overflow-hidden">
            <div className="p-2 border-b border-white/5">
                <div className="relative flex items-center">
                    <Search className="absolute left-2.5 h-3.5 w-3.5 text-zinc-500 pointer-events-none" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Search code"
                        className="w-full h-8 pl-8 pr-7 rounded-lg bg-black/40 border border-white/8 text-xs font-mono text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-orange-500/50 transition-colors"
                    />
                    {searchQuery && (
                        <button
                            onClick={() => onSearchChange("")}
                            className="absolute right-2 p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10"
                        >
                            <X className="h-3 w-3" />
                        </button>
                    )}
                </div>
            </div>

            <div className="h-8 shrink-0 px-3 border-b border-white/5 flex items-center justify-between text-[11px] font-semibold text-zinc-400 tracking-wider uppercase">
                <span>Explorer</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-zinc-400 font-normal">
                    {filteredFileList.length} {filteredFileList.length === 1 ? "file" : "files"}
                </span>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                {fileTree.map((node) => (
                    <FileTreeNodeItem
                        key={node.path}
                        node={node}
                        depth={0}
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
                    <div className="p-4 text-center text-xs text-zinc-500">
                        No files matching &quot;{searchQuery}&quot;
                    </div>
                )}
            </div>
        </div>
    );
}

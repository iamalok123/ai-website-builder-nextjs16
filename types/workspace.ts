// Workspace & Chat Types 

export type MessageRole = "user" | "assistant";

export interface AttachedFile {
    name: string;
    type: string;
    size: number;
    url?: string;
    content?: string;
    base64?: string;
}

export interface Message {
    role: MessageRole;
    content: string;
    displayContent?: string;
    imageUrl?: string;
    attachedFiles?: AttachedFile[];
}

// Files + Dependencies always travel together in one unit
// This is what gets saved to prisma as a single Json column 
export interface FileData {
    files: Record<string, { code: string }>;
    dependencies: Record<string, string>;
    title?: string;
}

export type AgentEventKind =
    | "thought"
    | "plan"
    | "search"
    | "read_url"
    | "design"
    | "file"
    | "verify"
    | "repair"
    | "status";

export interface StatusStepMeta {
    detail?: string;
    queries?: string[];
    sources?: Array<{ title?: string; url: string; favicon?: string }>;
    filePath?: string;
    lineCount?: number;
    design?: {
        themeMode: "light" | "dark";
        aestheticDirection: string;
        palette: string[];
        fonts: string[];
        sections: string[];
    };
    durationMs?: number;
    modelUsed?: string;
    thoughtsTokenCount?: number;
    outputTokenCount?: number;
}

export interface StatusStep {
    label: string;
    status: "running" | "done";
    kind?: AgentEventKind;
    meta?: StatusStepMeta;
}

export interface WorkspaceSnapshotSummary {
    id: string;
    version: number;
    source: string;
    summary: string;
    title: string | null;
    createdAt: Date | string;
}

export interface WorkspaceData {
    id: string;
    title: string | null;
    messages: unknown;
    fileData: unknown;
    version?: number;
    snapshots?: WorkspaceSnapshotSummary[];
    sandboxId?: string | null;
    activeRequestId?: string | null;
}

export interface WorkspaceUser {
    id: string;
    credits: number;
    plan: string;
}

import type { Plan } from "@/lib/plans/catalog";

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

export type AgentRunMode = "generate" | "followup" | "improve" | "fix" | "research";

export interface AgentPlanStep {
    id: string;
    title: string;
    status: "pending" | "running" | "done" | "error";
}

export interface AgentPlanData {
    title: string;
    description?: string;
    steps: AgentPlanStep[];
}

export interface AgentFileTouch {
    path: string;
    lineCount?: number;
    action?: "created" | "edited" | "repaired";
}

export interface AgentProcessData {
    mode: AgentRunMode;
    plan?: AgentPlanData;
    steps: StatusStep[];
    reasoningText?: string;
    searchQueries?: string[];
    sources?: Array<{ title?: string; url: string; favicon?: string }>;
    filesTouched?: AgentFileTouch[];
    durationMs?: number;
    /** Wall-clock milliseconds spent in each pipeline stage (e.g. prep, generate, verify, save). */
    stages?: Record<string, number>;
    /** Milliseconds from request start until the first model output chunk. */
    firstTokenMs?: number;
    modelUsed?: string;
    /** Every model asked for the code, in order, and why it was left. */
    modelAttempts?: Array<{ model: string; outcome: string; ms: number }>;
    thoughtsTokenCount?: number;
    outputTokenCount?: number;
    promptVersion?: string;
}

export interface Message {
    role: MessageRole;
    content: string;
    displayContent?: string;
    imageUrl?: string;
    attachedFiles?: AttachedFile[];
    agentProcess?: AgentProcessData;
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

/** A version in the chat that can still be opened. */
export interface SavedVersion {
    /** The 2 of V2. */
    number: number;
    /** The project's save counter when this was stored. When the project is ahead of it, its code was edited by hand since. */
    version: number;
}

export interface WorkspaceData {
    id: string;
    title: string | null;
    /** Rules the user set for every build of this project. */
    instructions?: string | null;
    messages: unknown;
    fileData: unknown;
    version?: number;
    snapshots?: SavedVersion[];
    sandboxId?: string | null;
    activeRequestId?: string | null;
}

export interface WorkspaceUser {
    id: string;
    credits: number;
    plan: Plan;
}

export type CodePanelTab = "preview" | "code" | "logs";

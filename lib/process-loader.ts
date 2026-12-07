import type { StatusStep } from "@/types/workspace";

export type ProcessLoaderKind =
    | "thinking"
    | "generating"
    | "improving"
    | "fixing"
    | "auditing"
    | "restoring"
    | "booting"
    | "loading"
    | "researching";

export interface ProcessLoaderState {
    kind: ProcessLoaderKind;
    /** Single concise word centered inside the circular ring (guaranteed <= 11 chars). */
    ringLabel: string;
    /** Crisp single-line status heading rendered cleanly below the ring. */
    heading: string;
    /** Bounded secondary detail shown below the heading (clamped at UI layer). */
    detail: string;
}

export const PROCESS_LOADER_PRESETS: Record<
    ProcessLoaderKind,
    { ringLabel: string; heading: string; defaultDetail: string }
> = {
    thinking: {
        ringLabel: "Thinking",
        heading: "Thinking",
        defaultDetail: "Planning architecture, layout hierarchy, and design tokens…",
    },
    generating: {
        ringLabel: "Generating",
        heading: "Generating Application",
        defaultDetail: "Constructing workspace files and styling components…",
    },
    improving: {
        ringLabel: "Improving",
        heading: "Applying Improvements",
        defaultDetail: "Analyzing workspace structure and applying targeted edits…",
    },
    fixing: {
        ringLabel: "Fixing",
        heading: "Repairing Diagnostics",
        defaultDetail: "Diagnosing reported errors and patching source files…",
    },
    auditing: {
        ringLabel: "Auditing",
        heading: "Auditing Live UI",
        defaultDetail: "Inspecting desktop and mobile viewports for layout polish…",
    },
    restoring: {
        ringLabel: "Restoring",
        heading: "Restoring Checkpoint",
        defaultDetail: "Rolling back workspace files and synchronizing preview…",
    },
    booting: {
        ringLabel: "Booting",
        heading: "Booting Sandbox",
        defaultDetail: "Preparing live cloud container and development server…",
    },
    loading: {
        ringLabel: "Loading",
        heading: "Loading Workspace",
        defaultDetail: "Fetching project files and initializing preview…",
    },
    researching: {
        ringLabel: "Processing",
        heading: "Deep Research",
        defaultDetail: "Gathering verified references and technical context…",
    },
};

export interface WorkspaceProcessFlags {
    isGenerating?: boolean;
    isImproving?: boolean;
    isFixingError?: boolean;
    isPolishingUi?: boolean;
    isRevertingSnapshot?: boolean;
    isStartingSandbox?: boolean;
    hasPreviewUrl?: boolean;
    hasFiles?: boolean;
    hasStreamingActivity?: boolean;
    activeStreamingFile?: string | null;
    statusLog?: StatusStep[];
}

function formatCompactFileName(filePath?: string | null): string | null {
    if (!filePath) return null;
    const cleaned = filePath.startsWith("/") ? filePath.slice(1) : filePath;
    return cleaned || null;
}

/**
 * Resolves the single authoritative loader phase for Preview and Code Panel surfaces
 * so every active AI, visual QA, recovery, and sandbox boot flow stays synchronized.
 */
export function resolveWorkspaceLoaderState(
    flags: WorkspaceProcessFlags
): ProcessLoaderState | null {
    const latestStepLabel =
        flags.statusLog && flags.statusLog.length > 0
            ? flags.statusLog[flags.statusLog.length - 1]?.label?.trim()
            : "";
    const activeFile = formatCompactFileName(flags.activeStreamingFile);

    if (flags.isRevertingSnapshot) {
        const preset = PROCESS_LOADER_PRESETS.restoring;
        return {
            kind: "restoring",
            ringLabel: preset.ringLabel,
            heading: preset.heading,
            detail: preset.defaultDetail,
        };
    }

    if (flags.isFixingError) {
        const preset = PROCESS_LOADER_PRESETS.fixing;
        return {
            kind: "fixing",
            ringLabel: preset.ringLabel,
            heading: preset.heading,
            detail: activeFile
                ? `Patching ${activeFile}…`
                : latestStepLabel || preset.defaultDetail,
        };
    }

    if (flags.isPolishingUi) {
        const preset = PROCESS_LOADER_PRESETS.auditing;
        return {
            kind: "auditing",
            ringLabel: preset.ringLabel,
            heading: preset.heading,
            detail: preset.defaultDetail,
        };
    }

    if (flags.isImproving) {
        const preset = PROCESS_LOADER_PRESETS.improving;
        return {
            kind: "improving",
            ringLabel: preset.ringLabel,
            heading: preset.heading,
            detail: activeFile
                ? `Streaming updates to ${activeFile}…`
                : preset.defaultDetail,
        };
    }

    if (flags.isGenerating) {
        const looksLikeThinkingStep =
            Boolean(latestStepLabel) &&
            /think|plan|design|research|architect|search|analy[sz]/i.test(latestStepLabel);
        const isThinking =
            !flags.hasStreamingActivity && (looksLikeThinkingStep || !flags.hasFiles);

        if (isThinking) {
            const preset = PROCESS_LOADER_PRESETS.thinking;
            return {
                kind: "thinking",
                ringLabel: preset.ringLabel,
                heading: preset.heading,
                detail: latestStepLabel || preset.defaultDetail,
            };
        }

        const preset = PROCESS_LOADER_PRESETS.generating;
        return {
            kind: "generating",
            ringLabel: preset.ringLabel,
            heading: flags.hasPreviewUrl ? "Updating Application" : preset.heading,
            detail: activeFile
                ? `Streaming ${activeFile}…`
                : latestStepLabel || preset.defaultDetail,
        };
    }

    if (flags.isStartingSandbox) {
        const preset = flags.hasFiles
            ? PROCESS_LOADER_PRESETS.loading
            : PROCESS_LOADER_PRESETS.booting;
        return {
            kind: flags.hasFiles ? "loading" : "booting",
            ringLabel: preset.ringLabel,
            heading: flags.hasPreviewUrl ? "Rebooting Sandbox" : preset.heading,
            detail: preset.defaultDetail,
        };
    }

    return null;
}

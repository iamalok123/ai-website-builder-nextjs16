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
    /** Single clean step line rendered below the orb describing what is happening now. */
    step: string;
}

export const PROCESS_LOADER_PRESETS: Record<
    ProcessLoaderKind,
    { ringLabel: string; defaultStep: string }
> = {
    thinking: {
        ringLabel: "Thinking",
        defaultStep: "Planning layout architecture and component structure…",
    },
    generating: {
        ringLabel: "Generating",
        defaultStep: "Writing application files and styling components…",
    },
    improving: {
        ringLabel: "Improving",
        defaultStep: "Analyzing workspace codebase and applying edits…",
    },
    fixing: {
        ringLabel: "Fixing",
        defaultStep: "Diagnosing runtime errors and patching source files…",
    },
    auditing: {
        ringLabel: "Auditing",
        defaultStep: "Inspecting live desktop and mobile layouts…",
    },
    restoring: {
        ringLabel: "Restoring",
        defaultStep: "Reverting workspace files to selected checkpoint…",
    },
    booting: {
        ringLabel: "Booting",
        defaultStep: "Starting live cloud container and development server…",
    },
    loading: {
        ringLabel: "Loading",
        defaultStep: "Fetching project files and workspace history…",
    },
    researching: {
        ringLabel: "Processing",
        defaultStep: "Gathering verified references and technical context…",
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
 * Prevents the step line beneath the orb from merely repeating the orb's own label
 * (e.g. "Thinking" inside the orb with "Thinking…" immediately below it).
 */
function resolveDistinctStep(
    candidateStep: string | undefined,
    ringLabel: string,
    fallbackStep: string
): string {
    const trimmed = candidateStep?.trim();
    if (!trimmed) return fallbackStep;
    const normalizedCandidate = trimmed.replace(/[.…]+$/g, "").trim().toLowerCase();
    const normalizedRing = ringLabel.trim().toLowerCase();
    if (!normalizedCandidate || normalizedCandidate === normalizedRing) {
        return fallbackStep;
    }
    return trimmed;
}

const POST_STREAM_GENERATION_STEP_REGEX =
    /\b(validat|verif|repair|install|compil|bundl|saving|persisting|finaliz|writing|updating|streaming)/i;

/**
 * Resolves the single authoritative loader phase for Preview and Code Panel surfaces
 * strictly in execution order:
 * 1) Restoring checkpoint
 * 2) Fixing runtime/compile diagnostics
 * 3) Auditing live desktop & mobile UI
 * 4) Improving existing codebase (Pro agent)
 * 5) Generating new/updated app (Thinking -> Streaming/Validating -> Done)
 * 6) Booting cloud sandbox & dev server
 */
export function resolveWorkspaceLoaderState(
    flags: WorkspaceProcessFlags
): ProcessLoaderState | null {
    // Model switches are for the logs; here the last real step says more.
    const latestStepLabel = (
        flags.statusLog?.findLast((step) => !/^switching to/i.test(step.label ?? ""))?.label ?? ""
    )
        .trim()
        .replace(/ \/(?=[\w.])/, " ");
    const activeFile = formatCompactFileName(flags.activeStreamingFile);

    if (flags.isRevertingSnapshot) {
        const preset = PROCESS_LOADER_PRESETS.restoring;
        return {
            kind: "restoring",
            ringLabel: preset.ringLabel,
            step: preset.defaultStep,
        };
    }

    if (flags.isFixingError) {
        const preset = PROCESS_LOADER_PRESETS.fixing;
        return {
            kind: "fixing",
            ringLabel: preset.ringLabel,
            step: activeFile
                ? `Patching ${activeFile}…`
                : resolveDistinctStep(latestStepLabel, preset.ringLabel, preset.defaultStep),
        };
    }

    if (flags.isPolishingUi) {
        const preset = PROCESS_LOADER_PRESETS.auditing;
        return {
            kind: "auditing",
            ringLabel: preset.ringLabel,
            step: preset.defaultStep,
        };
    }

    if (flags.isImproving) {
        const preset = PROCESS_LOADER_PRESETS.improving;
        return {
            kind: "improving",
            ringLabel: preset.ringLabel,
            step: activeFile
                ? `Streaming updates to ${activeFile}…`
                : resolveDistinctStep(latestStepLabel, preset.ringLabel, preset.defaultStep),
        };
    }

    if (flags.isGenerating) {
        const isPostStreamStep =
            Boolean(latestStepLabel) && POST_STREAM_GENERATION_STEP_REGEX.test(latestStepLabel);

        // Stay in Thinking until code files actually begin streaming or post-stream checks run
        if (!flags.hasStreamingActivity && !isPostStreamStep) {
            const preset = PROCESS_LOADER_PRESETS.thinking;
            return {
                kind: "thinking",
                ringLabel: preset.ringLabel,
                step: resolveDistinctStep(
                    latestStepLabel,
                    preset.ringLabel,
                    flags.hasFiles
                        ? "Planning requested changes across your workspace…"
                        : preset.defaultStep
                ),
            };
        }

        const preset = PROCESS_LOADER_PRESETS.generating;
        const fallbackStep = flags.hasPreviewUrl
            ? "Applying updated files to your application…"
            : preset.defaultStep;
        return {
            kind: "generating",
            ringLabel: preset.ringLabel,
            step: activeFile
                ? `Streaming ${activeFile}…`
                : resolveDistinctStep(latestStepLabel, preset.ringLabel, fallbackStep),
        };
    }

    if (flags.isStartingSandbox) {
        const preset = PROCESS_LOADER_PRESETS.booting;
        const step = flags.hasPreviewUrl
            ? "Rebooting live cloud container and dev server…"
            : flags.hasFiles
            ? "Connecting workspace files and starting dev server…"
            : preset.defaultStep;
        return {
            kind: "booting",
            ringLabel: preset.ringLabel,
            step,
        };
    }

    return null;
}

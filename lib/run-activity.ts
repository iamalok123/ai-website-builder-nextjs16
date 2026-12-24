/**
 * Turns the raw events of one agent run into the short list the chat shows.
 * The plan and the step log describe the same work, so they are merged here:
 * plan steps are the headings and the events sit under the step they belong to.
 */
import type { AgentPlanStep, AgentProcessData, AgentRunMode, StatusStep, StatusStepMeta } from "@/types/workspace";

export type ActivityKind = "thought" | "design" | "search" | "file" | "verify" | "repair" | "model" | "status";

export interface ActivityRow {
    id: string;
    kind: ActivityKind;
    title: string;
    note?: string;
    running: boolean;
    /** Things to list when the row is opened. */
    thoughts?: Array<{ title: string; detail?: string }>;
    files?: Array<{ path: string; lineCount?: number; detail?: string }>;
    queries?: string[];
    sources?: Array<{ title?: string; url: string }>;
    design?: StatusStepMeta["design"];
    lines?: string[];
}

export interface ActivityPhase {
    id: string;
    title: string;
    status: AgentPlanStep["status"];
    rows: ActivityRow[];
}

const MODEL_SWITCH = /^(?:switching to|trying (?:high-availability|unary))/i;
/** Lines that only say "working", which the spinner already says. */
const FILLER = /^(?:thinking|saving|zephyre agent starting|generating|loading)\s*(?:…|\.{3})?$/i;

const clean = (label: string) => label.trim().replace(/(?:…|\.{3})$/, "");
export const baseName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function sourceLabel(source: { title?: string; url: string }): string {
    if (source.title?.trim()) return source.title.trim();
    try {
        return new URL(source.url).hostname.replace(/^www\./, "");
    } catch {
        return source.url;
    }
}

export function formatDuration(ms?: number): string | null {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
    if (ms < 1000) return `${Math.round(ms)}ms`;
    const seconds = ms / 1000;
    if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`;
    const whole = Math.round(seconds);
    return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

/** "App.jsx, Header.jsx and 3 more" */
export function listNames(names: string[], shown = 2): string {
    const unique = [...new Set(names)];
    if (unique.length <= shown) return unique.join(" and ");
    if (unique.length === shown + 1) return `${unique.slice(0, shown).join(", ")} and ${unique[shown]}`;
    return `${unique.slice(0, shown).join(", ")} and ${unique.length - shown} more`;
}

function kindOf(step: StatusStep): ActivityKind {
    if (MODEL_SWITCH.test(step.label)) return "model";
    switch (step.kind) {
        case "read_url":
        case "search":
            return "search";
        case "plan":
            return "thought";
        case undefined:
            return "status";
        default:
            return step.kind;
    }
}

function describeFiles(row: ActivityRow, mode: AgentRunMode): void {
    const names = (row.files ?? []).map((f) => baseName(f.path));
    const edits = mode !== "generate";
    const verb = row.running ? (edits ? "Editing" : "Writing") : edits ? "Edited" : "Wrote";
    row.title = `${verb} ${listNames(names)}`;
    const lines = (row.files ?? []).reduce((n, f) => n + (f.lineCount ?? 0), 0);
    row.note = lines > 0 ? plural(lines, "line") : undefined;
}

/** Joins neighbouring events of the same kind into one readable row. */
export function groupSteps(steps: StatusStep[], options: { mode: AgentRunMode; live?: boolean }): ActivityRow[] {
    const rows: ActivityRow[] = [];
    steps.forEach((step, index) => {
        const isLast = index === steps.length - 1;
        const running = Boolean(options.live && isLast && step.status === "running");
        const kind = kindOf(step);
        const label = clean(step.label);
        if (!label || (FILLER.test(step.label.trim()) && !step.meta?.detail)) return;

        const meta = step.meta ?? {};
        const previous = rows[rows.length - 1];
        const joins = previous?.kind === kind && kind !== "status" && kind !== "repair";
        const row: ActivityRow = joins ? previous : { id: `${kind}-${index}`, kind, title: label, running };
        if (!joins) rows.push(row);
        row.running = running;

        switch (kind) {
            case "thought": {
                row.thoughts = [...(row.thoughts ?? []), { title: label, detail: meta.detail?.trim() || undefined }];
                row.title = running ? label : row.thoughts[0].title;
                row.note = row.thoughts.length > 1 ? plural(row.thoughts.length, "thought") : undefined;
                break;
            }
            case "design":
                row.title = label;
                row.design = meta.design ?? row.design;
                row.note = undefined;
                break;
            case "search": {
                const queries = [...(row.queries ?? []), ...(meta.queries ?? [])];
                const sources = [...(row.sources ?? []), ...(meta.sources ?? [])];
                row.queries = [...new Set(queries)];
                row.sources = [...new Map(sources.map((s) => [s.url, s])).values()];
                row.title = running && !row.sources.length ? "Searching the web" : label;
                row.note = undefined;
                break;
            }
            case "file": {
                const path = meta.filePath ?? label.replace(/^(?:Writing|Editing)\s+/i, "");
                const files = (row.files ?? []).filter((f) => f.path !== path);
                row.files = [...files, { path, lineCount: meta.lineCount, detail: meta.detail }];
                describeFiles(row, options.mode);
                break;
            }
            case "verify":
                row.lines = [...(row.lines ?? []), label];
                row.title = running ? label : "Checked the code";
                row.note = row.lines.length > 1 ? plural(row.lines.length, "check") : undefined;
                break;
            case "model":
                row.lines = [...(row.lines ?? []), label.replace(/^switching to/i, "Moved to")];
                row.title = "Used a backup model";
                row.note = row.lines.length > 1 ? plural(row.lines.length, "switch").replace("switchs", "switches") : undefined;
                break;
            default:
                row.lines = meta.detail ? [meta.detail] : undefined;
        }
    });
    // A row that stopped being the last one was described while it was running.
    for (const row of rows) if (row.kind === "file") describeFiles(row, options.mode);
    return rows;
}

const PHASE_FOR_KIND: Partial<Record<ActivityKind, string[]>> = {
    design: ["design", "inspect"],
    search: ["search", "design", "inspect"],
    file: ["generate", "patch"],
    verify: ["verify"],
    repair: ["verify", "generate", "patch"],
};

const PHASE_TITLES: Record<string, string> = {
    search: "Research the web",
    verify: "Check the code",
    save: "Save this version",
    patch: "Edit the files",
    inspect: "Read the project",
};

function phaseTitle(step: AgentPlanStep, mode: AgentRunMode): string {
    if (step.id === "design") {
        return mode === "fix" ? "Find the cause" : mode === "followup" ? "Read the project" : "Plan the design";
    }
    if (step.id === "generate") {
        return mode === "fix" ? "Repair the files" : mode === "followup" ? "Edit the files" : "Write the app";
    }
    return PHASE_TITLES[step.id] ?? step.title;
}

/** Puts every row under the plan step it belongs to. Runs without a plan get no phases. */
export function buildPhases(process: AgentProcessData, live = false): { phases: ActivityPhase[]; loose: ActivityRow[] } {
    const rows = groupSteps(process.steps ?? [], { mode: process.mode, live });
    const planSteps = process.plan?.steps ?? [];
    if (planSteps.length === 0) return { phases: [], loose: rows };

    const phases: ActivityPhase[] = planSteps.map((step) => ({
        id: step.id,
        title: phaseTitle(step, process.mode),
        status: step.status,
        rows: [],
    }));
    let current = 0;
    for (const row of rows) {
        const wanted = PHASE_FOR_KIND[row.kind];
        const match = wanted?.map((id) => phases.findIndex((p) => p.id === id)).find((i) => i >= 0);
        // Thoughts and status lines stay with whatever was happening at that moment.
        const target = match ?? current;
        phases[target].rows.push(row);
        if (match !== undefined) current = Math.max(current, match);
    }
    return { phases, loose: [] };
}

/** One line for a finished run: "Built 9 files", "Edited App.jsx and Header.jsx". */
export function summarizeRun(process: AgentProcessData): string {
    const paths = (process.filesTouched ?? []).map((f) => f.path);
    const verbs: Record<AgentRunMode, string> = {
        generate: "Built",
        followup: "Edited",
        improve: "Improved",
        fix: "Repaired",
        research: "Researched",
    };
    const verb = verbs[process.mode] ?? "Built";
    if (paths.length === 0) return process.mode === "generate" ? "Built the app" : "Finished the run";
    if (paths.length <= 2) return `${verb} ${listNames(paths.map(baseName))}`;
    return `${verb} ${paths.length} files`;
}

export function countDone(process: AgentProcessData): { done: number; total: number } {
    const steps = process.plan?.steps ?? [];
    return { done: steps.filter((s) => s.status === "done").length, total: steps.length };
}

/** Older replies end with a raw "Sources: …" line; the sources now have their own row. */
export function stripSourcesLine(content: string, hasSources: boolean): string {
    return hasSources ? content.replace(/\n+Sources:\s[^\n]*\s*$/i, "").trim() : content;
}

/** Next requests that fit this project. They fill the prompt box and are never sent by themselves. */
export function suggestNextPrompts(files: Record<string, { code: string }> | undefined): string[] {
    const ui = Object.entries(files ?? {})
        .filter(([path]) => /\.(jsx|tsx|html)$/.test(path) && !path.includes("/components/ui/"))
        .map(([, file]) => file.code)
        .join("\n");
    if (!ui) return [];
    const has = (pattern: RegExp) => pattern.test(ui);
    const ideas: Array<[boolean, string]> = [
        [!has(/search/i), "Add a search box that filters as you type"],
        [has(/api\.create|<form/i) && !has(/aria-invalid/), "Show clear messages when a form field is wrong"],
        [!has(/<footer/i), "Add a footer with useful links"],
        [has(/api\.list/) && !has(/skeleton/i), "Add loading skeletons and friendly empty states"],
        [has(/<img/i) && !has(/lightbox|gallery/i), "Let people open images full screen"],
        [!has(/<Sheet|<Dialog/), "Add a detail view when an item is clicked"],
        [true, "Make the phone layout feel like a real app"],
        [true, "Add gentle motion when content appears"],
    ];
    return ideas.filter(([fits]) => fits).map(([, text]) => text).slice(0, 3);
}

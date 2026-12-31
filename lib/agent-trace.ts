import type {
    AgentFileTouch,
    AgentPlanData,
    AgentPlanStep,
    AgentProcessData,
    AgentRunMode,
    StatusStep,
} from "@/types/workspace";

/**
 * Creates a deterministic, structured execution plan for the shadcn Plan/Trace UI
 * across initial generation, follow-up updates, Pro improve turns, and diagnostic fixes.
 */
export function createInitialAgentPlan(options: {
    mode: AgentRunMode;
    hasWebResearch?: boolean;
    title?: string;
}): AgentPlanData {
    const { mode, hasWebResearch = false, title } = options;

    if (mode === "fix") {
        return {
            title: title || "Plan: Diagnose & repair build errors",
            steps: [
                { id: "design", title: "Audit AST & runtime diagnostics", status: "running" },
                { id: "generate", title: "Repair broken or truncated modules", status: "pending" },
                { id: "verify", title: "Re-verify Babel AST & relative imports", status: "pending" },
                { id: "save", title: "Commit repaired workspace", status: "pending" },
            ],
        };
    }

    if (mode === "improve") {
        return {
            title: title || "Plan: Refine application with tool agent",
            steps: [
                ...(hasWebResearch
                    ? [
                          {
                              id: "search",
                              title: "Search & extract web specs via Tavily",
                              status: "running" as const,
                          },
                      ]
                    : []),
                {
                    id: "inspect",
                    title: "Inspect workspace modules & symbols",
                    status: hasWebResearch ? "pending" : "running",
                },
                { id: "patch", title: "Apply targeted file patches", status: "pending" },
                { id: "verify", title: "Validate packages & Babel AST integrity", status: "pending" },
                { id: "save", title: "Save updated workspace snapshot", status: "pending" },
            ],
        };
    }

    if (mode === "followup") {
        return {
            title: title || "Plan: Update existing workspace",
            steps: [
                { id: "design", title: "Review workspace context & prompt goals", status: "running" },
                ...(hasWebResearch
                    ? [
                          {
                              id: "search",
                              title: "Search & extract references via Tavily",
                              status: "pending" as const,
                          },
                      ]
                    : []),
                { id: "generate", title: "Generate component & state updates", status: "pending" },
                { id: "verify", title: "Validate packages & Babel AST integrity", status: "pending" },
                { id: "save", title: "Commit updated workspace snapshot", status: "pending" },
            ],
        };
    }

    return {
        title: title || "Plan: Architect & build application",
        steps: [
            { id: "design", title: "Architect palette, typography & layout", status: "running" },
            ...(hasWebResearch
                ? [
                      {
                          id: "search",
                          title: "Search & extract web context via Tavily",
                          status: "pending" as const,
                      },
                  ]
                : []),
            { id: "generate", title: "Generate modular UI, data & backend files", status: "pending" },
            { id: "verify", title: "Validate npm packages & Babel AST", status: "pending" },
            { id: "save", title: "Commit workspace & prepare preview", status: "pending" },
        ],
    };
}

/**
 * Transitions a step in `AgentPlanData` immutably and formats progress description.
 */
export function updateAgentPlanStep(
    plan: AgentPlanData,
    stepId: string,
    status: AgentPlanStep["status"],
    description?: string
): AgentPlanData {
    const nextSteps = plan.steps.map((step) =>
        step.id === stepId ? { ...step, status } : step
    );
    const doneCount = nextSteps.filter((s) => s.status === "done").length;
    return {
        ...plan,
        description: description ?? `${doneCount} of ${nextSteps.length} done`,
        steps: nextSteps,
    };
}

/**
 * Marks all non-error plan steps as complete cleanly once persistence finishes.
 */
export function finalizeAgentPlan(
    plan: AgentPlanData,
    description?: string
): AgentPlanData {
    const nextSteps = plan.steps.map((step) =>
        step.status === "error" ? step : { ...step, status: "done" as const }
    );
    return {
        ...plan,
        description:
            description ?? `${nextSteps.length} of ${nextSteps.length} done`,
        steps: nextSteps,
    };
}

/**
 * Strips raw markdown heading/bold noise and extracts only the prose body
 * belonging to a specific thought section heading so consecutive ChainOfThought
 * steps never duplicate earlier accumulated reasoning text.
 */
export function extractThoughtSectionDetail(
    fullThoughtText: string,
    heading?: string | null
): string {
    const clean = fullThoughtText.trim();
    if (!clean) return "";

    const sanitizeBody = (raw: string) =>
        raw
            .replace(/^\s*(?:#{1,4}\s+[^\n]+|\*\*[^\n*]+\*\*)\s*\n+/, "")
            .replace(/\*\*([^*]+)\*\*/g, "$1")
            .replace(/\n{3,}/g, "\n\n")
            .trim();

    if (!heading?.trim()) {
        return sanitizeBody(clean);
    }

    const escaped = heading.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const headingRegex = new RegExp(
        `(?:^|\\n)\\s*(?:\\*\\*${escaped}:?\\*\\*|#{1,4}\\s+${escaped}:?)\\s*(?:\\n|$)`,
        "gi"
    );

    let lastMatchEnd = -1;
    let match: RegExpExecArray | null;
    while ((match = headingRegex.exec(clean)) !== null) {
        lastMatchEnd = match.index + match[0].length;
    }

    if (lastMatchEnd === -1) {
        return sanitizeBody(clean);
    }

    const afterHeading = clean.slice(lastMatchEnd);
    const nextHeadingMatch = afterHeading.match(/\n\s*(?:\*\*[^*\n]{3,80}\*\*|#{1,4}\s+[^\n]{3,80})\s*\n/);
    const sectionOnly = nextHeadingMatch?.index !== undefined
        ? afterHeading.slice(0, nextHeadingMatch.index)
        : afterHeading;

    return sectionOnly
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/**
 * Helper to accumulate deterministic `AgentProcessData` on the server so the
 * full trace & reasoning persist cleanly into PostgreSQL alongside the reply.
 */
export class AgentTraceCollector {
    private plan: AgentPlanData;
    private steps: StatusStep[] = [];
    private reasoningText = "";
    private searchQueries = new Set<string>();
    private sourcesMap = new Map<string, { title?: string; url: string; favicon?: string }>();
    private filesMap = new Map<string, AgentFileTouch>();
    private readonly mode: AgentRunMode;
    private readonly startedAt: number;
    private stages: Record<string, number> = {};
    private firstTokenMs: number | undefined;
    private modelAttempts: NonNullable<AgentProcessData["modelAttempts"]> = [];

    constructor(mode: AgentRunMode, plan: AgentPlanData, startedAt = Date.now()) {
        this.mode = mode;
        this.plan = plan;
        this.startedAt = startedAt;
    }

    getPlan(): AgentPlanData {
        return this.plan;
    }

    advancePlan(stepId: string, status: AgentPlanStep["status"], description?: string): AgentPlanData {
        this.plan = updateAgentPlanStep(this.plan, stepId, status, description);
        return this.plan;
    }

    setPlanDescription(description: string): AgentPlanData {
        this.plan = { ...this.plan, description };
        return this.plan;
    }

    pushStep(label: string, kind?: StatusStep["kind"], meta?: StatusStep["meta"]): void {
        const cleanLabel = label.trim();
        if (!cleanLabel) return;

        if (meta?.queries) {
            for (const q of meta.queries) {
                if (q.trim()) this.searchQueries.add(q.trim());
            }
        }
        if (meta?.sources) {
            for (const src of meta.sources) {
                if (src.url && !this.sourcesMap.has(src.url)) {
                    this.sourcesMap.set(src.url, src);
                }
            }
        }
        if (meta?.filePath) {
            this.filesMap.set(meta.filePath, {
                path: meta.filePath,
                lineCount: meta.lineCount,
                action: kind === "repair" ? "repaired" : this.mode === "improve" ? "edited" : "created",
            });
        }

        const last = this.steps[this.steps.length - 1];
        if (last && last.label === cleanLabel && last.status === "running") {
            if (kind) last.kind = kind;
            if (meta) last.meta = { ...last.meta, ...meta };
            return;
        }

        if (last && last.status === "running") {
            last.status = "done";
        }
        this.steps.push({
            label: cleanLabel,
            status: "running",
            ...(kind ? { kind } : {}),
            ...(meta ? { meta } : {}),
        });
    }

    setReasoning(fullThoughtText: string, heading?: string | null): void {
        const clean = fullThoughtText.trim();
        if (!clean) return;
        this.reasoningText = clean;

        if (heading) {
            const sectionDetail = extractThoughtSectionDetail(clean, heading);
            this.pushStep(heading, "thought", sectionDetail ? { detail: sectionDetail } : undefined);
            return;
        }
        const lastThought = [...this.steps].reverse().find((s) => s.kind === "thought");
        if (lastThought) {
            const sectionDetail = extractThoughtSectionDetail(clean, lastThought.label);
            if (sectionDetail) {
                lastThought.meta = { ...lastThought.meta, detail: sectionDetail };
            }
        }
    }

    /** Adds elapsed milliseconds to a named stage (stages may be timed more than once). */
    addStageTime(name: string, ms: number): void {
        if (!Number.isFinite(ms) || ms < 0) return;
        this.stages[name] = Math.round((this.stages[name] ?? 0) + ms);
    }

    /** Runs `fn`, recording its wall-clock duration under `name` even if it throws. */
    async timeStage<T>(name: string, fn: () => Promise<T>): Promise<T> {
        const started = Date.now();
        try {
            return await fn();
        } finally {
            this.addStageTime(name, Date.now() - started);
        }
    }

    /** Records the first model output moment once; later calls are ignored. */
    markFirstToken(at = Date.now()): void {
        if (this.firstTokenMs === undefined) {
            this.firstTokenMs = Math.max(0, at - this.startedAt);
        }
    }

    recordAttempt(attempt: NonNullable<AgentProcessData["modelAttempts"]>[number]): void {
        this.modelAttempts.push(attempt);
    }

    getAttempts() {
        return [...this.modelAttempts];
    }

    getStages(): Record<string, number> {
        return { ...this.stages };
    }

    recordFile(path: string, lineCount?: number, action: AgentFileTouch["action"] = "created"): void {
        this.filesMap.set(path, { path, lineCount, action });
    }

    finalize(extras?: {
        modelUsed?: string;
        thoughtsTokenCount?: number;
        outputTokenCount?: number;
        reasoningText?: string;
        promptVersion?: string;
    }): AgentProcessData {
        const finalizedSteps = this.steps.map((s) => ({ ...s, status: "done" as const }));
        this.plan = finalizeAgentPlan(this.plan, this.plan.description?.includes("mode") ? this.plan.description : undefined);

        const finalReasoning = (extras?.reasoningText || this.reasoningText).trim();
        const queries = Array.from(this.searchQueries);
        const sources = Array.from(this.sourcesMap.values());
        const filesTouched = Array.from(this.filesMap.values());

        return {
            mode: this.mode,
            plan: {
                ...this.plan,
                steps: this.plan.steps.map((s) =>
                    s.status === "error" ? s : { ...s, status: "done" as const }
                ),
            },
            steps: finalizedSteps,
            ...(finalReasoning ? { reasoningText: finalReasoning } : {}),
            ...(queries.length > 0 ? { searchQueries: queries } : {}),
            ...(sources.length > 0 ? { sources } : {}),
            ...(filesTouched.length > 0 ? { filesTouched } : {}),
            durationMs: Date.now() - this.startedAt,
            ...(Object.keys(this.stages).length > 0 ? { stages: { ...this.stages } } : {}),
            ...(this.firstTokenMs !== undefined ? { firstTokenMs: this.firstTokenMs } : {}),
            ...(this.modelAttempts.length > 0 ? { modelAttempts: this.getAttempts() } : {}),
            ...(extras?.promptVersion ? { promptVersion: extras.promptVersion } : {}),
            ...(extras?.modelUsed ? { modelUsed: extras.modelUsed } : {}),
            ...(typeof extras?.thoughtsTokenCount === "number"
                ? { thoughtsTokenCount: extras.thoughtsTokenCount }
                : {}),
            ...(typeof extras?.outputTokenCount === "number"
                ? { outputTokenCount: extras.outputTokenCount }
                : {}),
        };
    }
}

import { formatDuration } from "@/lib/run-activity";
import type { AgentProcessData } from "@/types/workspace";

const STAGES: Array<[string, string]> = [
    ["guard", "Check request"],
    ["draft", "Create project"],
    ["prep", "Plan and research"],
    ["generate", "Write code"],
    ["deps", "Check packages"],
    ["verify", "Check code"],
    ["media", "Check images"],
    ["save", "Save version"],
];

const number = new Intl.NumberFormat("en-US");

/** Where the time and tokens of a run went. Used by the chat and by the Logs tab. */
export function RunBreakdown({ process }: { process: AgentProcessData }) {
    const known = new Set(STAGES.map(([id]) => id));
    const stages = [
        ...STAGES.map(([id, label]) => ({ id, label, ms: process.stages?.[id] ?? 0 })),
        ...Object.entries(process.stages ?? {})
            .filter(([id]) => !known.has(id))
            .map(([id, ms]) => ({ id, label: id, ms })),
    ].filter((stage) => stage.ms >= 1);
    const longest = Math.max(1, ...stages.map((stage) => stage.ms));

    const facts: Array<[string, string | null | undefined]> = [
        ["Model", process.modelUsed],
        ["Total time", formatDuration(process.durationMs)],
        ["First output", formatDuration(process.firstTokenMs)],
        ["Output tokens", process.outputTokenCount ? number.format(process.outputTokenCount) : null],
        ["Thinking tokens", process.thoughtsTokenCount ? number.format(process.thoughtsTokenCount) : null],
        ["Prompt version", process.promptVersion],
    ];

    return (
        <div className="flex min-w-0 flex-col gap-4 text-xs">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
                {facts.map(([label, value]) =>
                    value ? (
                        <div key={label} className="contents">
                            <dt className="text-muted-foreground">{label}</dt>
                            <dd className="truncate text-right font-mono text-foreground tabular-nums" title={value}>
                                {value}
                            </dd>
                        </div>
                    ) : null
                )}
            </dl>
            {stages.length > 0 ? (
                <ul className="flex flex-col gap-1.5" aria-label="Time spent in each stage">
                    {stages.map((stage) => (
                        <li key={stage.id} className="grid grid-cols-[7rem_minmax(0,1fr)_3.25rem] items-center gap-2">
                            <span className="truncate text-muted-foreground">{stage.label}</span>
                            <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                                <span
                                    className="block h-full min-w-0.5 rounded-full bg-foreground/70"
                                    style={{ width: `${(stage.ms / longest) * 100}%` }}
                                />
                            </span>
                            <span className="text-right font-mono text-foreground tabular-nums">{formatDuration(stage.ms)}</span>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}

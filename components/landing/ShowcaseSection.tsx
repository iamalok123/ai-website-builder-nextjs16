import { ArrowRight, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

export function ShowcaseSection() {
    return (
        <section
            id="demo"
            className="pt-8 sm:pt-16 pb-12 sm:pb-32 px-3 sm:px-6 lg:px-8 max-w-7xl mx-auto relative"
        >
            <div className="mx-auto max-w-6xl overflow-hidden rounded-2xl sm:rounded-3xl border border-orange-500/30 bg-[#050507] shadow-[0_20px_70px_rgba(249,115,22,0.2)] backdrop-blur-2xl transition-all hover:border-orange-500/50 mb-10 sm:mb-16 group">
                <div className="h-1 sm:h-1.5 w-full bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 shadow-[0_2px_15px_rgba(249,115,22,0.6)]" />

                <div className="flex items-center gap-2 border-b border-white/10 bg-surface-canvas px-3 sm:px-4 py-2.5 sm:py-3">
                    <div className="flex gap-1.5 sm:gap-2">
                        <div className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full bg-rose-500/80 shadow-xs shadow-rose-500/50" />
                        <div className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full bg-amber-500/80 shadow-xs shadow-amber-500/50" />
                        <div className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full bg-emerald-500/80 shadow-xs shadow-emerald-500/50" />
                    </div>

                    <div className="mx-auto flex h-6 sm:h-7 w-40 sm:w-72 items-center justify-center rounded-lg border border-white/10 bg-white/4 px-2.5 sm:px-3 shadow-inner">
                        <span className="text-[10px] sm:text-xs font-mono text-zinc-400 flex items-center gap-1.5 truncate">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400 animate-pulse" />
                            zephyre.app/workspace
                        </span>
                    </div>
                </div>

                <div className="flex flex-col md:flex-row h-auto md:h-115">
                    <div className="flex w-full md:w-80 flex-col border-b md:border-b-0 md:border-r border-white/10 bg-[#070709] max-h-64 sm:max-h-72 md:max-h-none">
                        <div className="border-b border-white/10 px-3.5 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between">
                            <p className="text-[11px] sm:text-xs uppercase tracking-wider font-extrabold text-orange-400">
                                AI Workspace Chat
                            </p>
                            <span className="h-2 w-2 rounded-full bg-orange-500 animate-ping" />
                        </div>

                        <div className="flex-1 space-y-3 px-3 sm:px-3.5 py-3 overflow-y-auto">
                            <div className="flex justify-end">
                                <div className="max-w-[85%] sm:max-w-55 rounded-2xl rounded-br-sm border border-orange-500/40 bg-linear-to-r from-orange-600/30 to-amber-600/30 px-3 py-2 shadow-md shadow-orange-900/20">
                                    <p className="text-[11px] sm:text-xs text-orange-100 font-medium">
                                        Build a kanban board with 3 columns and drag-and-drop
                                    </p>
                                </div>
                            </div>

                            <div className="flex gap-2">
                                <div className="mt-0.5 flex h-5 sm:h-6 w-5 sm:w-6 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-orange-500 to-amber-600 text-white shadow-md shadow-orange-500/30">
                                    <Zap className="h-3 w-3 sm:h-3.5 sm:w-3.5 fill-white text-white" />
                                </div>

                                <div className="rounded-2xl rounded-tl-sm border border-white/10 bg-white/4 px-3 py-2 backdrop-blur-sm">
                                    <p className="text-[11px] sm:text-xs text-zinc-300 leading-relaxed">
                                        I&apos;ll build a Kanban board with Todo, In Progress, and
                                        Done columns. I&apos;ll use{" "}
                                        <code className="text-orange-300 font-mono bg-orange-950/60 border border-orange-500/30 rounded px-1 py-0.5">
                                            @dnd-kit/core
                                        </code>{" "}
                                        for smooth drag-and-drop…
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="border-t border-white/10 px-3 py-2.5">
                            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 shadow-inner">
                                <span className="flex-1 text-[11px] sm:text-xs text-zinc-500 font-medium truncate">
                                    Ask AI to modify design…
                                </span>
                                <div className="h-5 sm:h-6 w-5 sm:w-6 rounded-lg bg-orange-500 hover:bg-orange-400 flex items-center justify-center text-white cursor-pointer transition-colors shrink-0">
                                    <ArrowRight className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-1 flex-col bg-[#030305]">
                        <div className="flex items-center gap-2 border-b border-white/10 bg-surface-canvas px-3 sm:px-4">
                            <button className="border-b-2 border-orange-500 px-3 sm:px-4 py-2 sm:py-2.5 text-xs font-bold text-white bg-orange-500/10">
                                Live Preview
                            </button>
                            <button className="px-3 sm:px-4 py-2 sm:py-2.5 text-xs font-semibold text-zinc-400 hover:text-white transition-colors">
                                Code Editor
                            </button>
                        </div>

                        <div className="flex flex-1 gap-3 sm:gap-3.5 overflow-x-auto no-scrollbar md:overflow-visible p-3 sm:p-5 snap-x snap-mandatory">
                            {[
                                {
                                    name: "Todo",
                                    count: 3,
                                    badge: "bg-amber-500/20 text-amber-300 border-amber-500/40",
                                    bar: "bg-amber-400",
                                },
                                {
                                    name: "In Progress",
                                    count: 2,
                                    badge: "bg-orange-500/20 text-orange-300 border-orange-500/40",
                                    bar: "bg-orange-400",
                                },
                                {
                                    name: "Done",
                                    count: 1,
                                    badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
                                    bar: "bg-emerald-400",
                                },
                            ].map((col) => (
                                <div
                                    key={col.name}
                                    className="flex w-[78vw] max-w-xs sm:w-1/3 shrink-0 sm:shrink flex-col gap-2 sm:gap-2.5 rounded-2xl sm:rounded-xl border border-white/10 bg-[#0a0a0e] p-3 sm:p-3 shadow-inner snap-center"
                                >
                                    <div className="mb-1 flex items-center justify-between">
                                        <span className="text-[11px] sm:text-xs uppercase tracking-wider font-extrabold text-white">
                                            {col.name}
                                        </span>

                                        <span
                                            className={cn(
                                                "rounded-full border px-2 py-0.5 text-[9px] sm:text-[10px] font-bold",
                                                col.badge
                                            )}
                                        >
                                            {col.count}
                                        </span>
                                    </div>

                                    {Array.from({ length: col.count }).map((_, i) => (
                                        <div
                                            key={i}
                                            className="rounded-lg border border-white/10 bg-surface-panel p-2.5 sm:p-3 shadow-md hover:border-orange-500/40 transition-all"
                                        >
                                            <div
                                                className={cn("mb-1.5 sm:mb-2 h-2 rounded-full", col.bar)}
                                                style={{ width: `${65 + i * 12}%` }}
                                            />
                                            <div className="h-1.5 w-3/4 rounded-full bg-zinc-700/50" />
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

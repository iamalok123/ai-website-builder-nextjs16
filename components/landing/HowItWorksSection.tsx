import { ChevronRight, FileCode, Folder, Sparkles, Zap } from "lucide-react";
import { STEPS } from "@/lib/data";

export function HowItWorksSection() {
    const stepIcons = [Sparkles, FileCode, Folder, Zap];

    return (
        <section
            id="how-it-works"
            className="px-4 sm:px-6 pb-20 sm:pb-32 max-w-6xl mx-auto relative"
        >
            <div className="flex flex-col items-center text-center mb-10 sm:mb-14">
                <div className="inline-flex items-center gap-2 mb-3">
                    <span className="h-px w-5 bg-linear-to-r from-transparent to-orange-500" />
                    <span className="text-xs font-semibold uppercase tracking-widest text-orange-400">
                        HOW IT WORKS
                    </span>
                    <span className="h-px w-5 bg-linear-to-l from-transparent to-orange-500" />
                </div>

                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white mb-3">
                    Build Website In Simple Steps
                </h2>

                <p className="text-xs sm:text-sm text-zinc-400 max-w-lg leading-relaxed">
                    From idea to structured layout, Zephyre AI helps you move faster without
                    overcomplicating the process.
                </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 max-w-6xl mx-auto items-stretch mb-10 sm:mb-12">
                {STEPS.map((step, i) => {
                    const StepIcon = stepIcons[i % stepIcons.length];

                    return (
                        <div
                            key={step.number}
                            className="relative group rounded-2xl border border-orange-500/40 bg-linear-to-b from-surface-raised/95 via-surface-panel/95 to-surface-canvas/95 p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 backdrop-blur-xl overflow-hidden text-left shadow-[0_10px_40px_rgba(249,115,22,0.14)] hover:border-orange-500/60 hover:shadow-[0_15px_50px_rgba(249,115,22,0.25)] hover:-translate-y-1.5"
                        >
                            <div className="absolute inset-0 opacity-15 pointer-events-none bg-[radial-gradient(#f97316_1px,transparent_1px)] bg-size-[14px_14px]" />

                            <div className="relative z-10">
                                <div className="h-10 w-10 rounded-xl border border-orange-500/50 bg-orange-500/15 text-orange-400 flex items-center justify-center mb-6 transition-all shadow-[0_0_15px_rgba(249,115,22,0.25)] group-hover:scale-105">
                                    <StepIcon className="h-4.5 w-4.5 text-orange-400" />
                                </div>

                                <p className="text-[11px] font-semibold text-zinc-500 tracking-wider uppercase mb-1.5">
                                    Step {i + 1}
                                </p>

                                <h3 className="text-base sm:text-lg font-bold text-white mb-2 leading-snug">
                                    {step.label}
                                </h3>

                                <p className="text-xs text-zinc-400 leading-relaxed font-normal">
                                    {step.desc}
                                </p>
                            </div>
                        </div>
                    );
                })}
            </div>

            <div className="flex justify-center">
                <a
                    href="#hero"
                    className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 hover:from-orange-400 hover:to-amber-500 text-white font-extrabold text-xs sm:text-sm px-7 py-3 shadow-[0_0_25px_rgba(249,115,22,0.3)] hover:shadow-[0_0_35px_rgba(249,115,22,0.45)] hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer"
                >
                    Learn More
                    <ChevronRight className="h-4 w-4" />
                </a>
            </div>
        </section>
    );
}

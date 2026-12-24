import { MousePointer2, Sparkles, Zap } from "lucide-react";

export function FeaturesSection() {
    return (
        <section id="features" className="px-4 sm:px-6 pb-20 sm:pb-32 max-w-6xl mx-auto relative">
            <div className="flex flex-col items-center text-center mb-10 sm:mb-14">
                <div className="inline-flex items-center gap-2 mb-3">
                    <span className="h-px w-5 bg-linear-to-r from-transparent to-orange-500" />
                    <span className="text-xs font-semibold uppercase tracking-widest text-orange-400">
                        FEATURES
                    </span>
                    <span className="h-px w-5 bg-linear-to-l from-transparent to-orange-500" />
                </div>

                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white mb-3">
                    Everything You Need to Ship Faster
                </h2>

                <p className="text-xs sm:text-sm text-zinc-400 max-w-lg leading-relaxed">
                    Designed for founders, designers, and teams who value speed, quality, and clarity.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-7 max-w-6xl mx-auto items-stretch">
                {/* Feature Card 1 */}
                <div className="group rounded-3xl border border-white/10 bg-surface-canvas/90 p-6 sm:p-8 backdrop-blur-2xl shadow-xl hover:border-orange-500/40 hover:bg-surface-panel hover:shadow-[0_15px_50px_rgba(249,115,22,0.15)] transition-all duration-300 flex flex-col justify-between overflow-hidden">
                    <div>
                        <h3 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight mb-2">
                            Instant AI Generation
                        </h3>
                        <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed font-normal mb-6">
                            Describe your website in plain English. Gemini AI returns production-ready
                            React, Tailwind, Node.js, or Python code with structured files in seconds.
                        </p>
                    </div>

                    <div className="rounded-2xl border border-zinc-800/80 bg-surface-canvas/80 p-5 flex flex-col items-center relative overflow-hidden shadow-inner min-h-52.5 justify-center">
                        <div className="px-4 py-1.5 rounded-full bg-zinc-900 border border-zinc-700/80 text-zinc-300 text-xs font-semibold flex items-center gap-2 shadow-md z-10">
                            <span className="h-2 w-2 rounded-full bg-orange-500 animate-pulse" />
                            Sitemap
                        </div>

                        <div className="h-6 w-0.5 bg-linear-to-b from-orange-500/80 to-zinc-800 relative my-1">
                            <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-2 w-2 rounded-full bg-orange-400 shadow-[0_0_8px_rgba(249,115,22,0.9)]" />
                        </div>

                        <div className="w-full max-w-xs space-y-1.5 z-10">
                            {["01. Hero Section", "02. How It Works", "03. Features", "04. Pricing"].map(
                                (node) => (
                                    <div
                                        key={node}
                                        className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 px-3.5 py-1.5 text-xs font-medium text-zinc-400 flex items-center justify-between hover:border-orange-500/40 hover:text-zinc-200 transition-colors"
                                    >
                                        <span>{node}</span>
                                        <span className="h-1.5 w-1.5 rounded-full bg-zinc-700 group-hover:bg-orange-400" />
                                    </div>
                                )
                            )}
                        </div>
                    </div>
                </div>

                {/* Feature Card 2 */}
                <div className="group rounded-3xl border border-white/10 bg-surface-canvas/90 p-6 sm:p-8 backdrop-blur-2xl shadow-xl hover:border-orange-500/40 hover:bg-surface-panel hover:shadow-[0_15px_50px_rgba(249,115,22,0.15)] transition-all duration-300 flex flex-col justify-between overflow-hidden">
                    <div>
                        <h3 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight mb-2">
                            Live Preview & Wireframes
                        </h3>
                        <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed font-normal mb-6">
                            Your app renders instantly in the browser with UX best practices. No
                            install or build steps — navigate smoothly and refine in real time.
                        </p>
                    </div>

                    <div className="rounded-2xl border border-zinc-800/80 bg-surface-canvas/80 p-5 relative min-h-52.5 flex flex-col justify-between overflow-hidden shadow-inner">
                        <div className="absolute top-3 left-3 h-2 w-2 rounded-xs border border-orange-500/60 bg-orange-500/20" />
                        <div className="absolute top-3 right-3 h-2 w-2 rounded-xs border border-orange-500/60 bg-orange-500/20" />
                        <div className="absolute bottom-3 left-3 h-2 w-2 rounded-xs border border-orange-500/60 bg-orange-500/20" />
                        <div className="absolute bottom-3 right-3 h-2 w-2 rounded-xs border border-orange-500/60 bg-orange-500/20" />

                        <div className="flex gap-3 h-32 w-full my-auto">
                            <div className="flex-1 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 flex flex-col gap-2">
                                <div className="h-3 w-1/2 rounded bg-zinc-800/80" />
                                <div className="h-2 w-3/4 rounded bg-zinc-800/50" />
                                <div className="h-12 w-full rounded bg-zinc-800/30 mt-auto" />
                            </div>
                            <div className="w-28 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3 flex flex-col gap-2">
                                <div className="h-3 w-3/4 rounded bg-zinc-800/80" />
                                <div className="h-2 w-full rounded bg-zinc-800/50" />
                                <div className="h-2 w-2/3 rounded bg-zinc-800/50" />
                            </div>
                        </div>

                        <div className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500/10 px-3.5 py-1 text-[11px] font-semibold text-orange-400 shadow-md self-center z-10">
                            <Sparkles className="h-3 w-3 text-orange-400" /> Generate Wireframes
                        </div>
                    </div>
                </div>

                {/* Feature Card 3 */}
                <div className="group rounded-3xl border border-white/10 bg-surface-canvas/90 p-6 sm:p-8 backdrop-blur-2xl shadow-xl hover:border-orange-500/40 hover:bg-surface-panel hover:shadow-[0_15px_50px_rgba(249,115,22,0.15)] transition-all duration-300 flex flex-col justify-between overflow-hidden">
                    <div>
                        <h3 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight mb-2">
                            Full Source Code Access
                        </h3>
                        <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed font-normal mb-6">
                            Browse every generated file. Edit directly in the built-in code editor
                            with clean structure, ready for design handoffs or exports.
                        </p>
                    </div>

                    <div className="rounded-2xl border border-zinc-800/80 bg-surface-canvas/80 p-4 relative min-h-52.5 overflow-hidden shadow-inner text-left font-mono text-[11px]">
                        <div className="flex items-center justify-between text-zinc-500 border-b border-zinc-800/80 pb-2 mb-3">
                            <span className="text-zinc-300 font-semibold">main.tsx</span>
                            <span className="text-[10px] text-zinc-500 hover:text-zinc-300 cursor-pointer">
                                Revert
                            </span>
                        </div>

                        <div className="space-y-1 text-zinc-400 leading-relaxed">
                            <div>
                                <span className="text-amber-400">return</span> (
                            </div>
                            <div className="pl-3 text-zinc-500">
                                &lt;<span className="text-orange-400">BrowserRouter</span>&gt;
                            </div>
                            <div className="pl-6 text-zinc-500">
                                &lt;<span className="text-orange-400">Routes</span>&gt;
                            </div>
                            <div className="pl-9">
                                &lt;<span className="text-purple-300">Route</span> path=
                                <span className="text-emerald-400">&quot;/&quot;</span>{" "}
                                element=&#123;&lt;Home /&gt;&#125; /&gt;
                            </div>
                            <div className="pl-9">
                                &lt;<span className="text-purple-300">Route</span> path=
                                <span className="text-emerald-400">&quot;/login&quot;</span>{" "}
                                element=&#123;&lt;Login /&gt;&#125; /&gt;
                            </div>
                            <div className="pl-6 text-zinc-500">
                                &lt;/<span className="text-orange-400">Routes</span>&gt;
                            </div>
                        </div>

                        <div className="absolute bottom-3 right-3 z-10 rounded-full border border-orange-500/40 bg-orange-500/10 px-3 py-1 text-[10px] font-bold text-orange-400 flex items-center gap-1 shadow-lg">
                            <Zap className="h-3 w-3 text-orange-400" /> Dev mode
                        </div>
                    </div>
                </div>

                {/* Feature Card 4 */}
                <div className="group rounded-3xl border border-white/10 bg-surface-canvas/90 p-6 sm:p-8 backdrop-blur-2xl shadow-xl hover:border-orange-500/40 hover:bg-surface-panel hover:shadow-[0_15px_50px_rgba(249,115,22,0.15)] transition-all duration-300 flex flex-col justify-between overflow-hidden">
                    <div>
                        <h3 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight mb-2">
                            Smart Packages & Collaboration
                        </h3>
                        <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed font-normal mb-6">
                            AI validates npm packages, auto-recovers preview errors, and lets teams
                            review ideas and iterate faster without long feedback loops.
                        </p>
                    </div>

                    <div className="rounded-2xl border border-zinc-800/80 bg-surface-canvas/80 p-4 relative min-h-52.5 flex items-center justify-center overflow-hidden shadow-inner">
                        <div className="h-10 w-10 rounded-full border border-orange-500/50 bg-orange-500/15 text-orange-400 flex items-center justify-center shadow-[0_0_20px_rgba(249,115,22,0.3)]">
                            <Zap className="h-5 w-5 text-orange-400 animate-pulse" />
                        </div>

                        <div className="absolute left-4 bottom-5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1 text-[11px] text-zinc-300 shadow-lg flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-emerald-400" /> really cool
                        </div>

                        <div className="absolute right-4 top-6 rounded-full border border-orange-500/40 bg-orange-500/10 px-3 py-1 text-[11px] font-semibold text-orange-300 shadow-lg flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-orange-400" /> awesome works!
                        </div>

                        <div className="absolute right-12 bottom-8 z-10 flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[9px] font-bold text-black shadow-md">
                            <MousePointer2 className="h-2.5 w-2.5 fill-black text-black" /> Jessica
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

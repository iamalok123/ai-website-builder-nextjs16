import Link from "next/link";
import { Zap, Sparkles } from "lucide-react";

export function ProjectsEmptyState() {
    return (
        <div className="relative flex flex-col items-center justify-center py-20 px-6 text-center rounded-2xl border border-orange-500/25 bg-surface-canvas/90 backdrop-blur-xl shadow-2xl overflow-hidden my-6">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-64 w-64 rounded-full bg-orange-600/20 blur-[100px] pointer-events-none" />

            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-orange-500/30 bg-linear-to-br from-amber-500/20 via-orange-500/20 to-red-500/20 text-orange-300 shadow-xl shadow-orange-500/20">
                <Zap className="h-8 w-8 text-orange-300 animate-pulse" />
            </div>

            <h3 className="mb-2 text-xl font-extrabold text-white tracking-tight">
                No projects created yet
            </h3>
            <p className="mb-8 max-w-sm text-xs sm:text-sm text-zinc-400 font-normal leading-relaxed">
                Describe your business idea or website concept on the home page and let AI generate a full app for you.
            </p>

            <Link
                href="/"
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-linear-to-r from-amber-500 via-orange-500 to-red-500 px-6 text-xs font-extrabold text-white shadow-lg shadow-orange-500/25 transition-all hover:scale-105 active:scale-95 cursor-pointer"
            >
                <Sparkles className="h-4 w-4 text-white" />
                Start Building with AI
            </Link>
        </div>
    );
}

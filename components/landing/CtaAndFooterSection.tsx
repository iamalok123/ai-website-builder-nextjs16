import Image from "next/image";
import Link from "next/link";
import { File, FileCode, Folder, GitBranch, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CtaActions } from "@/components/landing/CtaActions";

export function CtaAndFooterSection() {
    return (
        <>
            {/* CTA SECTION */}
            <section id="cta" className="relative mx-auto mb-20 sm:mb-32 max-w-6xl px-4 sm:px-6">
                <div className="relative overflow-hidden rounded-3xl border border-orange-500/25 bg-surface-canvas p-6 sm:p-10 lg:p-14 shadow-[0_0_80px_rgba(249,115,22,0.15)] backdrop-blur-2xl">
                    <div className="absolute -top-32 -left-32 h-96 w-96 rounded-full bg-orange-500/15 blur-[120px] pointer-events-none" />
                    <div className="absolute -bottom-32 -right-32 h-96 w-96 rounded-full bg-amber-500/15 blur-[120px] pointer-events-none" />

                    <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                        <div className="lg:col-span-5 flex flex-col items-start text-left">
                            <div className="inline-flex items-center gap-2 mb-4">
                                <span className="h-px w-6 bg-linear-to-r from-transparent to-orange-500" />
                                <span className="text-xs font-semibold uppercase tracking-widest text-orange-400">
                                    JOIN NOW
                                </span>
                                <span className="h-px w-6 bg-linear-to-l from-transparent to-orange-500" />
                            </div>

                            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.15]">
                                Ready to Build Your{" "}
                                <span className="bg-linear-to-r from-orange-400 via-amber-400 to-orange-500 bg-clip-text text-transparent drop-shadow-[0_0_25px_rgba(249,115,22,0.4)]">
                                    Next Website?
                                </span>
                            </h2>

                            <p className="mt-4 text-xs sm:text-sm leading-relaxed text-zinc-400 max-w-md">
                                Get 10 free generations on sign up. No credit card required. Upgrade
                                when you&apos;re ready to scale your applications.
                            </p>

                            <div className="mt-8 flex flex-wrap items-center gap-3.5 w-full sm:w-auto">
                                <CtaActions />

                                <a href="#how-it-works">
                                    <Button
                                        size="lg"
                                        variant="outline"
                                        className="h-12 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white font-medium text-sm px-6 transition-all cursor-pointer"
                                    >
                                        See How It Works
                                    </Button>
                                </a>
                            </div>
                        </div>

                        <div className="lg:col-span-7 relative w-full">
                            <div className="relative rounded-2xl border border-zinc-800/90 bg-surface-canvas shadow-2xl overflow-hidden font-mono text-xs text-zinc-300">
                                <div className="flex items-center justify-between border-b border-zinc-800/80 bg-surface-panel px-4 py-2 select-none">
                                    <div className="flex items-center gap-3">
                                        <div className="flex items-center gap-1.5">
                                            <div className="h-3 w-3 rounded-full bg-rose-500/80 hover:bg-rose-500 transition-colors" />
                                            <div className="h-3 w-3 rounded-full bg-amber-500/80 hover:bg-amber-500 transition-colors" />
                                            <div className="h-3 w-3 rounded-full bg-emerald-500/80 hover:bg-emerald-500 transition-colors" />
                                        </div>

                                        <div className="hidden sm:flex items-center gap-3 text-zinc-500 text-[11px] ml-2">
                                            <span className="flex items-center gap-1 hover:text-zinc-300 cursor-pointer transition-colors">
                                                <Folder className="h-3.5 w-3.5 text-orange-400" /> File
                                            </span>
                                            <span className="flex items-center gap-1 hover:text-zinc-300 cursor-pointer transition-colors">
                                                <Search className="h-3.5 w-3.5" /> Search
                                            </span>
                                            <span className="flex items-center gap-1 hover:text-zinc-300 cursor-pointer transition-colors">
                                                <GitBranch className="h-3.5 w-3.5" /> Git
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 text-[10px] text-zinc-500 font-medium">
                                        <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800/80 text-zinc-400">
                                            <GitBranch className="h-3 w-3 text-orange-400" /> main*
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1 border-b border-zinc-800/80 bg-surface-canvas px-2 pt-1.5 select-none overflow-x-auto text-[11px]">
                                    <div className="px-2.5 py-1.5 rounded-t-md bg-zinc-900/40 border-t border-x border-zinc-800/60 text-zinc-500 flex items-center gap-1.5 hover:text-zinc-300 cursor-pointer transition-colors">
                                        <File className="h-3 w-3 text-zinc-500" />
                                        components.json
                                    </div>

                                    <div className="px-3 py-1.5 rounded-t-md bg-surface-canvas border-t-2 border-t-orange-500 border-x border-zinc-800/90 text-orange-300 font-medium flex items-center gap-1.5 shadow-sm">
                                        <FileCode className="h-3.5 w-3.5 text-orange-400" />
                                        App.tsx
                                        <X className="h-3 w-3 text-zinc-500 hover:text-zinc-200 ml-1 cursor-pointer transition-colors" />
                                    </div>

                                    <div className="px-2.5 py-1.5 rounded-t-md bg-zinc-900/40 border-t border-x border-zinc-800/60 text-zinc-500 hidden sm:flex items-center gap-1.5 hover:text-zinc-300 cursor-pointer transition-colors">
                                        <FileCode className="h-3 w-3 text-zinc-500" />
                                        App.css
                                    </div>

                                    <div className="p-1 ml-1 rounded hover:bg-zinc-800/60 text-zinc-500 hover:text-zinc-300 cursor-pointer transition-colors">
                                        <Plus className="h-3.5 w-3.5" />
                                    </div>
                                </div>

                                <div className="flex min-h-65 sm:min-h-75">
                                    <div className="w-36 sm:w-44 border-r border-zinc-800/80 bg-[#08090d] p-3 text-[11px] text-zinc-400 hidden sm:flex flex-col gap-1 select-none">
                                        <div className="flex items-center gap-1.5 text-zinc-500 font-semibold mb-1 uppercase tracking-wider text-[10px]">
                                            <Folder className="h-3 w-3 text-orange-400" /> assets
                                        </div>
                                        <div className="pl-3 flex items-center gap-1.5 hover:text-zinc-300 cursor-pointer">
                                            <File className="h-3 w-3 text-zinc-500" /> placeholder.svg
                                        </div>
                                        <div className="pl-3 flex items-center gap-1.5 hover:text-zinc-300 cursor-pointer">
                                            <File className="h-3 w-3 text-zinc-500" /> robots.txt
                                        </div>

                                        <div className="flex items-center gap-1.5 text-zinc-300 font-semibold mt-2 mb-1 uppercase tracking-wider text-[10px]">
                                            <Folder className="h-3 w-3 text-orange-400" /> src
                                        </div>
                                        <div className="pl-3 flex items-center gap-1.5 text-orange-400 font-medium bg-orange-500/10 rounded py-0.5 px-1 border border-orange-500/20">
                                            <FileCode className="h-3 w-3 text-orange-400" /> App.tsx
                                        </div>
                                        <div className="pl-3 flex items-center gap-1.5 hover:text-zinc-300 cursor-pointer">
                                            <FileCode className="h-3 w-3 text-zinc-500" /> App.css
                                        </div>
                                        <div className="pl-3 flex items-center gap-1.5 hover:text-zinc-300 cursor-pointer">
                                            <Folder className="h-3 w-3 text-zinc-500" /> components
                                        </div>
                                        <div className="pl-3 flex items-center gap-1.5 hover:text-zinc-300 cursor-pointer">
                                            <Folder className="h-3 w-3 text-zinc-500" /> context
                                        </div>
                                        <div className="pl-3 flex items-center gap-1.5 hover:text-zinc-300 cursor-pointer">
                                            <Folder className="h-3 w-3 text-zinc-500" /> hooks
                                        </div>
                                    </div>

                                    <div className="flex-1 p-4 bg-surface-canvas overflow-x-auto text-[12px] leading-relaxed">
                                        <div className="text-[11px] text-zinc-500 mb-3 flex items-center gap-1 select-none">
                                            <span>src</span> &gt; <span>App.tsx</span> &gt;{" "}
                                            <span className="text-orange-400">&lt;&gt; App()</span>
                                        </div>

                                        <div className="space-y-1 font-mono">
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">1</span>
                                                <span className="text-zinc-500">{"// App.tsx"}</span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">2</span>
                                                <span>
                                                    <span className="text-amber-400">import</span> React{" "}
                                                    <span className="text-amber-400">from</span>{" "}
                                                    <span className="text-emerald-400">&quot;react&quot;</span>;
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">3</span>
                                                <span>
                                                    <span className="text-amber-400">import</span>{" "}
                                                    <span className="text-emerald-400">&quot;./App.css&quot;</span>;
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">4</span>
                                                <span>
                                                    <span className="text-amber-400">function</span>{" "}
                                                    <span className="text-orange-300">App</span>() &#123;
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">5</span>
                                                <span className="pl-4">
                                                    <span className="text-amber-400">return</span> (
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">6</span>
                                                <span className="pl-8 text-zinc-400">
                                                    &lt;<span className="text-orange-400">ZephyreWebsiteBuilder</span>
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">7</span>
                                                <span className="pl-12">
                                                    <span className="text-purple-300">theme</span>=
                                                    <span className="text-emerald-400">&quot;orange-vibrant&quot;</span>
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">8</span>
                                                <span className="pl-12">
                                                    <span className="text-purple-300">aiModel</span>=
                                                    <span className="text-emerald-400">&quot;nextjs-16-fullstack&quot;</span>
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">9</span>
                                                <span className="pl-8 text-zinc-400">/&gt;</span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">10</span>
                                                <span className="pl-4">);</span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">11</span>
                                                <span>&#125;</span>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="w-5 text-right text-zinc-600 select-none">12</span>
                                                <span>
                                                    <span className="text-amber-400">export default</span> App;
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* FOOTER */}
            <footer className="relative z-10 border-t border-zinc-800/80 bg-[#050608]/90 pt-16 pb-12">
                <div className="max-w-6xl mx-auto px-4 sm:px-6">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
                        <div className="md:col-span-5 flex flex-col items-start">
                            <Link href="/" className="flex items-center gap-3 group">
                                <Image
                                    src="/logo.svg"
                                    alt="Zephyre"
                                    width={36}
                                    height={18}
                                    className="h-6 w-auto object-contain drop-shadow-[0_0_12px_rgba(249,115,22,0.4)]"
                                />
                                <span className="font-extrabold text-xl tracking-tight text-white group-hover:text-orange-400 transition-colors">
                                    Zephyre
                                </span>
                            </Link>

                            <p className="mt-3 text-xs text-zinc-400 max-w-sm leading-relaxed">
                                Empowering creators to design, build, and deploy production-ready web
                                apps with next-gen AI.
                            </p>

                            <div className="flex items-center gap-3 mt-6">
                                <a
                                    href="https://www.linkedin.com/in/alok-hotta/"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="h-9 w-9 rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:text-orange-400 hover:border-orange-500/40 hover:bg-orange-500/10 transition-all flex items-center justify-center"
                                    aria-label="LinkedIn"
                                >
                                    <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                                        <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9v8.37H9.25V10.9H6.46M7.86 6.63a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8Z" />
                                    </svg>
                                </a>
                                <a
                                    href="https://www.instagram.com/_._alok_.123"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="h-9 w-9 rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:text-orange-400 hover:border-orange-500/40 hover:bg-orange-500/10 transition-all flex items-center justify-center"
                                    aria-label="Instagram"
                                >
                                    <svg
                                        className="h-4 w-4 fill-none stroke-current stroke-2"
                                        viewBox="0 0 24 24"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                                        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                                        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                                    </svg>
                                </a>
                                <a
                                    href="https://x.com/_alok_h"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="h-9 w-9 rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:text-orange-400 hover:border-orange-500/40 hover:bg-orange-500/10 transition-all flex items-center justify-center"
                                    aria-label="X"
                                >
                                    <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                                        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                                    </svg>
                                </a>
                                <a
                                    href="https://github.com/iamalok123"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="h-9 w-9 rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:text-orange-400 hover:border-orange-500/40 hover:bg-orange-500/10 transition-all flex items-center justify-center"
                                    aria-label="GitHub"
                                >
                                    <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                                        <path d="M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.1-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2Z" />
                                    </svg>
                                </a>
                            </div>
                        </div>

                        <div className="md:col-span-7 grid grid-cols-3 gap-6 sm:gap-8">
                            <div>
                                <h3 className="text-xs font-bold text-zinc-200 uppercase tracking-wider mb-4">
                                    Product
                                </h3>
                                <ul className="space-y-2.5 text-xs text-zinc-400 font-medium">
                                    <li>
                                        <a href="#hero" className="hover:text-white transition-colors">
                                            Overview
                                        </a>
                                    </li>
                                    <li>
                                        <a href="#demo" className="hover:text-white transition-colors">
                                            Live Demo
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="#features"
                                            className="hover:text-white transition-colors"
                                        >
                                            Features
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="#how-it-works"
                                            className="hover:text-white transition-colors"
                                        >
                                            How It Works
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="#pricing"
                                            className="hover:text-white transition-colors"
                                        >
                                            Pricing
                                        </a>
                                    </li>
                                </ul>
                            </div>

                            <div>
                                <h3 className="text-xs font-bold text-zinc-200 uppercase tracking-wider mb-4">
                                    Workspace
                                </h3>
                                <ul className="space-y-2.5 text-xs text-zinc-400 font-medium">
                                    <li>
                                        <Link
                                            href="/workspace"
                                            className="hover:text-white transition-colors"
                                        >
                                            AI Studio
                                        </Link>
                                    </li>
                                    <li>
                                        <Link
                                            href="/projects"
                                            className="hover:text-white transition-colors"
                                        >
                                            My Projects
                                        </Link>
                                    </li>
                                    <li>
                                        <a href="#faq" className="hover:text-white transition-colors">
                                            FAQ
                                        </a>
                                    </li>
                                    <li>
                                        <a href="#cta" className="hover:text-white transition-colors">
                                            Get Started
                                        </a>
                                    </li>
                                </ul>
                            </div>

                            <div>
                                <h3 className="text-xs font-bold text-zinc-200 uppercase tracking-wider mb-4">
                                    Connect
                                </h3>
                                <ul className="space-y-2.5 text-xs text-zinc-400 font-medium">
                                    <li>
                                        <a
                                            href="https://github.com/iamalok123"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="hover:text-white transition-colors"
                                        >
                                            GitHub
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="https://x.com/_alok_h"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="hover:text-white transition-colors"
                                        >
                                            X (Twitter)
                                        </a>
                                    </li>
                                    <li>
                                        <Link
                                            href="/sign-in"
                                            className="hover:text-white transition-colors"
                                        >
                                            Sign In
                                        </Link>
                                    </li>
                                    <li>
                                        <Link
                                            href="/sign-up"
                                            className="hover:text-white transition-colors"
                                        >
                                            Create Account
                                        </Link>
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </div>

                    <div className="border-t border-zinc-800/80 pt-8 mt-12 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
                        <p>© 2026 Zephyre AI. All rights reserved. Made with ❤️ by Alok Hotta</p>

                        <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1 text-xs text-zinc-400">
                            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                            <span>All System Operational</span>
                        </div>
                    </div>
                </div>
            </footer>
        </>
    );
}

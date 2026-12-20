"use client";

import { useRef, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { SignInButton, useAuth, useClerk } from "@clerk/nextjs";
import { ArrowRight, FileCode, Globe, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HexagonBackground } from "@/components/animate-ui/components/backgrounds/hexagon";
import { PLACEHOLDERS, SUGGESTIONS } from "@/lib/data";
import type { AttachedFile } from "@/types/workspace";
import {
    validateAttachment,
    processFileAttachment,
    formatFileSize,
    MAX_ATTACHMENTS_PER_REQUEST,
} from "@/lib/file-attachments";
import { AttachmentPlusMenu } from "@/components/AttachmentPlusMenu";
import { getSupabaseClient } from "@/lib/supabase-client";

export function HeroPromptSection() {
    const { isSignedIn, isLoaded, userId } = useAuth();
    const { openSignIn } = useClerk();
    const router = useRouter();
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const [prompt, setPrompt] = useState("");
    const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
    const [webSearchEnabled, setWebSearchEnabled] = useState(false);
    const [isAttaching, setIsAttaching] = useState(false);
    const [placeholderIndex, setPlaceholderIndex] = useState(0);
    const [isFocused, setIsFocused] = useState(false);

    useEffect(() => {
        if (isFocused || prompt) return;
        const t = setInterval(() => {
            setPlaceholderIndex((i) => (i + 1) % PLACEHOLDERS.length);
        }, 3000);
        return () => clearInterval(t);
    }, [isFocused, prompt]);

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = Math.min(el.scrollHeight, 200) + "px";
    }, [prompt]);

    const handleFilesSelected = async (files: File[]) => {
        if (!files.length) return;

        if (attachedFiles.length + files.length > MAX_ATTACHMENTS_PER_REQUEST) {
            toast.error(`You can attach up to ${MAX_ATTACHMENTS_PER_REQUEST} files.`);
            return;
        }

        setIsAttaching(true);
        const supabase = isSignedIn ? getSupabaseClient() : null;
        for (const file of files) {
            const check = validateAttachment(file);
            if (!check.valid) {
                toast.error(check.error);
                continue;
            }
            try {
                const processed = await processFileAttachment(file, {
                    supabaseClient: supabase,
                    userId: userId ?? undefined,
                    workspaceId: "home",
                });
                setAttachedFiles((prev) => [...prev, processed]);
            } catch (err) {
                const msg = err instanceof Error ? err.message : "Failed to process file";
                toast.error(msg);
            }
        }
        setIsAttaching(false);
    };

    const removeAttachedFile = (idx: number) => {
        setAttachedFiles((prev) => prev.filter((_, i) => i !== idx));
    };

    const persistPendingProject = (trimmedPrompt: string) => {
        if (!trimmedPrompt) return;
        try {
            sessionStorage.setItem(
                "zephyre_pending_project",
                JSON.stringify({
                    prompt: trimmedPrompt,
                    ...(webSearchEnabled ? { useWebSearch: true } : {}),
                    ...(attachedFiles.length > 0 ? { attachedFiles } : {}),
                })
            );
        } catch {
            // Ignore sessionStorage restrictions in private/constrained browsers
        }
    };

    const handleSubmit = () => {
        const trimmed = prompt.trim();
        if (!trimmed) return;
        const workspaceTarget = `/workspace?prompt=${encodeURIComponent(trimmed)}${
            webSearchEnabled ? "&webSearch=1" : ""
        }`;
        persistPendingProject(trimmed);

        if (!isSignedIn) {
            if (!isLoaded) return;
            openSignIn({
                forceRedirectUrl: workspaceTarget,
                signUpForceRedirectUrl: workspaceTarget,
            });
            return;
        }

        router.push(workspaceTarget);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSubmit();
        }
    };

    const handleSuggestion = (s: string) => {
        setPrompt(s);
        if (textareaRef.current) {
            textareaRef.current.focus();
            textareaRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        }
    };

    return (
        <section
            id="hero"
            className="relative min-h-dvh sm:min-h-0 pt-14 sm:pt-24 pb-8 sm:pb-14 flex flex-col items-center justify-center w-full overflow-hidden"
        >
            {/* Ambient Radial Spotlight Glows */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-72 sm:h-112 w-72 sm:w-md rounded-full bg-orange-600/20 blur-[100px] sm:blur-[140px] pointer-events-none" />
            <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 h-64 sm:h-80 w-80 sm:w-130 rounded-full bg-amber-500/15 blur-[80px] sm:blur-[110px] pointer-events-none" />

            {/* Hexagon Background */}
            <HexagonBackground
                responsive={true}
                hexagonSize={60}
                hexagonMargin={2.5}
                className="absolute inset-0 h-full w-full opacity-70 dark:bg-transparent bg-transparent z-0 pointer-events-auto [mask-image:radial-gradient(ellipse_at_center,rgba(0,0,0,1)_0%,rgba(0,0,0,0.55)_65%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_at_center,rgba(0,0,0,1)_0%,rgba(0,0,0,0.55)_65%,transparent_100%)] md:[mask-image:radial-gradient(ellipse_at_center,rgba(0,0,0,1)_0%,rgba(0,0,0,0.72)_65%,rgba(0,0,0,0.22)_100%)] md:[-webkit-mask-image:radial-gradient(ellipse_at_center,rgba(0,0,0,1)_0%,rgba(0,0,0,0.72)_65%,rgba(0,0,0,0.22)_100%)]"
            />

            {/* Hero Content Wrapper */}
            <div className="relative w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center text-center justify-center transition-all z-10 pointer-events-none">
                <h1 className="z-10 mx-auto max-w-4xl text-balance font-sans text-[32px] sm:text-6xl lg:text-7xl font-extrabold tracking-tight text-white leading-[1.18] sm:leading-[1.08] drop-shadow-sm mb-3 sm:mb-0">
                    AI-Powered{" "}
                    <span className="bg-linear-to-r from-orange-400 via-amber-400 to-red-400 bg-clip-text text-transparent">
                        Website Builder
                    </span>
                    <br />
                    For Faster Launches
                </h1>

                <p className="z-10 mx-auto mt-3 sm:mt-5 max-w-sm sm:max-w-2xl text-balance text-sm sm:text-base leading-relaxed text-zinc-300 sm:text-zinc-400 font-normal relative px-2">
                    Just describe what you want to build, and Zephyre AI creates a clear, organized
                    website structure you can immediately customize and export.
                </p>

                {/* AI Website Generator Input Prompt Container */}
                <div className="z-20 mt-8 sm:mt-12 w-full max-w-2xl relative px-1 sm:px-0 pointer-events-auto">
                    <div className="p-[2.5px] rounded-2xl bg-linear-to-r from-amber-500/80 via-orange-500/80 to-red-500/80 shadow-[0_0_40px_rgba(249,115,22,0.35)] hover:shadow-[0_0_60px_rgba(249,115,22,0.5)] transition-all duration-300">
                        <div className="rounded-[13px] bg-[#0d0a08]/95 backdrop-blur-xl p-4 sm:p-5 flex flex-col gap-3 sm:gap-3">
                            <textarea
                                ref={textareaRef}
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                onKeyDown={handleKeyDown}
                                onFocus={() => setIsFocused(true)}
                                onBlur={() => setIsFocused(false)}
                                placeholder={
                                    PLACEHOLDERS[placeholderIndex] ||
                                    "Describe a company in a sentence or two..."
                                }
                                rows={1}
                                className="w-full resize-none bg-transparent px-1 sm:px-2 text-xs sm:text-base placeholder:text-zinc-500 text-white focus:outline-none"
                                style={{ minHeight: 48, maxHeight: 180 }}
                            />

                            {attachedFiles.length > 0 && (
                                <div className="flex flex-wrap gap-2 pt-1 pb-1">
                                    {attachedFiles.map((file, idx) => {
                                        const isImageFile =
                                            file.type.startsWith("image/") ||
                                            /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name);
                                        const thumbSrc =
                                            file.url ||
                                            (file.base64
                                                ? `data:${file.type};base64,${file.base64}`
                                                : null);
                                        return (
                                            <div
                                                key={idx}
                                                className="relative group flex items-center gap-1.5 p-1.5 pr-2.5 rounded-lg bg-white/8 border border-white/10 text-xs font-mono text-white/90"
                                            >
                                                {isImageFile && thumbSrc ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={thumbSrc}
                                                        alt={file.name}
                                                        className="h-7 w-7 rounded object-cover"
                                                    />
                                                ) : (
                                                    <FileCode className="h-4 w-4 text-orange-400 shrink-0 ml-1" />
                                                )}
                                                <span className="max-w-32.5 truncate">
                                                    {file.name}
                                                </span>
                                                <span className="text-[10px] text-zinc-400">
                                                    ({formatFileSize(file.size)})
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => removeAttachedFile(idx)}
                                                    className="ml-1 p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                                                    title="Remove file"
                                                >
                                                    <X className="h-3 w-3" />
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            <div className="flex items-center justify-between border-t border-white/10 pt-3 gap-2">
                                <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                                    <AttachmentPlusMenu
                                        onSelectFiles={handleFilesSelected}
                                        disabled={isAttaching}
                                        isUploading={isAttaching}
                                        direction="down"
                                    />

                                    <button
                                        type="button"
                                        onClick={() => setWebSearchEnabled((prev) => !prev)}
                                        aria-pressed={webSearchEnabled}
                                        title="Ground generated content with live Google Search"
                                        className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0 border ${
                                            webSearchEnabled
                                                ? "border-orange-500/40 bg-orange-500/15 text-orange-300"
                                                : "border-white/10 bg-white/4 text-zinc-400 hover:text-zinc-200 hover:bg-white/8"
                                        }`}
                                    >
                                        <Globe className="h-3.5 w-3.5" />
                                        <span className="hidden xs:inline sm:inline">Search</span>
                                    </button>

                                    <span className="text-[11px] sm:text-xs text-zinc-500 text-left hidden sm:inline truncate">
                                        Press ⏎ to generate · Shift+⏎ for new line
                                    </span>
                                </div>

                                <div className="flex items-center shrink-0">
                                    {isSignedIn ? (
                                        <Button
                                            onClick={handleSubmit}
                                            disabled={!prompt.trim()}
                                            className="h-8 sm:h-8.5 rounded-lg sm:rounded-xl px-3 sm:px-4 text-xs font-semibold bg-linear-to-r from-amber-500 via-orange-500 to-red-500 hover:brightness-110 text-white shadow-md shadow-orange-500/25 flex items-center justify-center gap-1.5 cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 border-0 shrink-0"
                                        >
                                            <Sparkles className="h-3.5 w-3.5" />
                                            <span>Generate</span>
                                        </Button>
                                    ) : !isLoaded ? (
                                        <Button
                                            disabled
                                            className="h-8 sm:h-8.5 rounded-lg sm:rounded-xl px-3 sm:px-4 text-xs font-semibold bg-linear-to-r from-amber-500/50 via-orange-500/50 to-red-500/50 text-white shadow-md opacity-70 border-0 cursor-wait flex items-center justify-center gap-1.5 shrink-0"
                                        >
                                            <Sparkles className="h-3.5 w-3.5" />
                                            <span>Generate</span>
                                        </Button>
                                    ) : (
                                        <SignInButton
                                            mode="modal"
                                            forceRedirectUrl={
                                                prompt.trim()
                                                    ? `/workspace?prompt=${encodeURIComponent(prompt.trim())}${
                                                          webSearchEnabled ? "&webSearch=1" : ""
                                                      }`
                                                    : "/projects"
                                            }
                                            signUpForceRedirectUrl={
                                                prompt.trim()
                                                    ? `/workspace?prompt=${encodeURIComponent(prompt.trim())}${
                                                          webSearchEnabled ? "&webSearch=1" : ""
                                                      }`
                                                    : "/projects"
                                            }
                                        >
                                            <Button
                                                onMouseDown={() =>
                                                    persistPendingProject(prompt.trim())
                                                }
                                                className="h-8 sm:h-8.5 rounded-lg sm:rounded-xl px-3 sm:px-4 text-xs font-semibold bg-linear-to-r from-amber-500 via-orange-500 to-red-500 hover:brightness-110 text-white shadow-md shadow-orange-500/25 flex items-center justify-center gap-1.5 cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98] border-0 shrink-0"
                                            >
                                                <Sparkles className="h-3.5 w-3.5" />
                                                <span>Generate</span>
                                            </Button>
                                        </SignInButton>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Interactive Dual Marquee Prompt Suggestions */}
            <div className="marquee-group relative mt-6 sm:mt-8 w-full overflow-hidden py-2 pointer-events-auto space-y-2 sm:space-y-2.5 select-none z-20 mask-[linear-gradient(to_right,transparent_0%,black_12%,black_88%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_right,transparent_0%,black_12%,black_88%,transparent_100%)]">
                <div className="pointer-events-none absolute inset-y-0 left-0 w-28 sm:w-52 md:w-72 lg:w-96 z-30 bg-linear-to-r from-black via-black/85 to-transparent" />
                <div className="pointer-events-none absolute inset-y-0 right-0 w-28 sm:w-52 md:w-72 lg:w-96 z-30 bg-linear-to-l from-black via-black/85 to-transparent" />

                <div className="animate-marquee-scroll flex w-max gap-2.5 sm:gap-3 items-center">
                    {[...SUGGESTIONS.slice(0, 8), ...SUGGESTIONS.slice(0, 8)].map((item, idx) => (
                        <button
                            key={`row1-${item.text}-${idx}`}
                            onClick={() => handleSuggestion(item.text)}
                            type="button"
                            className="group/item shrink-0 h-7.5 sm:h-8 flex items-center gap-2 sm:gap-2.5 rounded-full border border-orange-500/25 bg-zinc-950/85 px-3 sm:px-3.5 text-[11px] sm:text-xs font-medium text-zinc-200 shadow-md backdrop-blur-xl transition-all duration-300 hover:border-orange-400/80 hover:bg-zinc-900/95 hover:text-white hover:shadow-[0_0_20px_rgba(249,115,22,0.35)] hover:-translate-y-0.5 hover:scale-[1.015] active:scale-[0.98] cursor-pointer whitespace-nowrap pointer-events-auto"
                        >
                            <span className="text-xs sm:text-sm select-none transition-transform group-hover/item:scale-120 duration-300 shrink-0">
                                {item.icon}
                            </span>
                            <span className="text-zinc-200 group-hover/item:text-white transition-colors">
                                {item.text}
                            </span>
                            <ArrowRight className="h-3 w-3 text-orange-400 opacity-0 -translate-x-1.5 group-hover/item:opacity-100 group-hover/item:translate-x-0 transition-all duration-200 ease-out shrink-0" />
                        </button>
                    ))}
                </div>

                <div className="animate-marquee-scroll-reverse flex w-max gap-2.5 sm:gap-3 items-center">
                    {[...SUGGESTIONS.slice(8), ...SUGGESTIONS.slice(8)].map((item, idx) => (
                        <button
                            key={`row2-${item.text}-${idx}`}
                            onClick={() => handleSuggestion(item.text)}
                            type="button"
                            className="group/item shrink-0 h-7.5 sm:h-8 flex items-center gap-2 sm:gap-2.5 rounded-full border border-orange-500/25 bg-zinc-950/85 px-3 sm:px-3.5 text-[11px] sm:text-xs font-medium text-zinc-200 shadow-md backdrop-blur-xl transition-all duration-300 hover:border-orange-400/80 hover:bg-zinc-900/95 hover:text-white hover:shadow-[0_0_20px_rgba(249,115,22,0.35)] hover:-translate-y-0.5 hover:scale-[1.015] active:scale-[0.98] cursor-pointer whitespace-nowrap pointer-events-auto"
                        >
                            <span className="text-xs sm:text-sm select-none transition-transform group-hover/item:scale-120 duration-300 shrink-0">
                                {item.icon}
                            </span>
                            <span className="text-zinc-200 group-hover/item:text-white transition-colors">
                                {item.text}
                            </span>
                            <ArrowRight className="h-3 w-3 text-orange-400 opacity-0 -translate-x-1.5 group-hover/item:opacity-100 group-hover/item:translate-x-0 transition-all duration-200 ease-out shrink-0" />
                        </button>
                    ))}
                </div>
            </div>

            <p className="mt-6 sm:mt-7 text-[11px] sm:text-xs text-zinc-400 z-10 font-medium text-center">
                No credit card required · 10 free generations on sign up
            </p>
        </section>
    );
}

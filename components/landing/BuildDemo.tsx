"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, FileCode, Pause, Play } from "lucide-react";
import { BUILDS } from "@/lib/data";
import { cn } from "@/lib/utils";
import { BuildShot } from "./BuildShot";
import { useInView } from "./useInView";

/** Milliseconds each part of the replay takes. */
const TYPE_MS = 1500;
const FILE_MS = 420;
const HOLD_MS = 6500;

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (notify: () => void) => {
    const query = window.matchMedia(REDUCED);
    query.addEventListener("change", notify);
    return () => query.removeEventListener("change", notify);
};
const useReducedMotion = () =>
    useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => true);

export function BuildDemo() {
    const panelRef = useRef<HTMLDivElement>(null);
    const tabsRef = useRef<HTMLDivElement>(null);
    const inView = useInView(panelRef, 0.3);
    const reduced = useReducedMotion();
    const [index, setIndex] = useState(0);
    const [paused, setPaused] = useState(false);
    // Elapsed time in this replay. The server and reduced-motion visitors get the finished state.
    const [elapsed, setElapsed] = useState(Infinity);

    const build = BUILDS[index];
    const builtAt = TYPE_MS + build.files.length * FILE_MS;
    const running = inView && !paused && !reduced;
    const time = reduced ? Infinity : elapsed;

    useEffect(() => {
        if (!running) return;
        const timer = setInterval(() => {
            setElapsed((value) => (Number.isFinite(value) ? value + 60 : 0));
        }, 60);
        return () => clearInterval(timer);
    }, [running]);

    // Move to the next app once this one has been on show for a while.
    const finished = running && Number.isFinite(elapsed) && elapsed > builtAt + HOLD_MS;
    useEffect(() => {
        if (!finished) return;
        const timer = setTimeout(() => {
            setIndex((value) => (value + 1) % BUILDS.length);
            setElapsed(0);
        }, 0);
        return () => clearTimeout(timer);
    }, [finished]);

    const select = (next: number) => {
        setIndex(next);
        setElapsed(0);
    };

    const onTabKey = (event: React.KeyboardEvent) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = (index + step + BUILDS.length) % BUILDS.length;
        select(next);
        tabsRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
    };

    const typed = Math.ceil(Math.min(1, time / TYPE_MS) * build.prompt.length);
    const filesDone = Math.max(0, Math.min(build.files.length, Math.floor((time - TYPE_MS) / FILE_MS)));
    const ready = time >= builtAt;

    return (
        <section id="demo" aria-label="Demo" className="mx-auto max-w-330 px-4 pb-24 sm:px-8 sm:pb-32">
            <div className="mb-4 flex items-center gap-3">
                <div
                    ref={tabsRef}
                    role="tablist"
                    aria-label="Example builds"
                    onKeyDown={onTabKey}
                    className="no-scrollbar -mx-4 flex min-w-0 flex-1 gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0"
                >
                    {BUILDS.map((item, i) => (
                        <button
                            key={item.id}
                            id={`demo-tab-${item.id}`}
                            type="button"
                            role="tab"
                            aria-selected={i === index}
                            aria-controls="demo-panel"
                            tabIndex={i === index ? 0 : -1}
                            onClick={() => select(i)}
                            className="h-10 shrink-0 cursor-pointer rounded-lg px-4 text-[15px] text-z-muted transition-colors hover:text-z-ink aria-selected:bg-z-ink aria-selected:text-z-canvas"
                        >
                            {item.kind}
                        </button>
                    ))}
                </div>
                {!reduced && (
                    <button
                        type="button"
                        onClick={() => setPaused((value) => !value)}
                        aria-label={paused ? "Play the demo" : "Pause the demo"}
                        className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-z-muted transition-colors hover:bg-z-sunken hover:text-z-ink"
                    >
                        {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
                    </button>
                )}
            </div>

            <div
                ref={panelRef}
                id="demo-panel"
                role="tabpanel"
                aria-labelledby={`demo-tab-${build.id}`}
                className="grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-2xl border border-z-line bg-z-surface lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]"
            >
                <div className="flex flex-col gap-6 border-b border-z-line p-5 sm:p-7 lg:border-r lg:border-b-0">
                    <p className="grid rounded-xl bg-z-sunken p-4 text-base leading-relaxed text-z-ink">
                        {/* The full prompt holds the space, so typing never moves the layout. */}
                        <span className="invisible col-start-1 row-start-1">{build.prompt}</span>
                        <span aria-hidden="true" className="col-start-1 row-start-1">
                            {build.prompt.slice(0, typed)}
                            {typed < build.prompt.length && <span className="z-caret" />}
                        </span>
                    </p>

                    <ul className="flex flex-col gap-3 text-[15px]">
                        {build.files.map((file, i) => {
                            const done = i < filesDone;
                            return (
                                <li
                                    key={file.path}
                                    className={cn(
                                        "flex items-center gap-2.5 transition-opacity duration-300",
                                        done ? "opacity-100" : "opacity-60"
                                    )}
                                >
                                    {done ? (
                                        <Check className="z-pop size-4 shrink-0 text-z-good" />
                                    ) : (
                                        <FileCode className="size-4 shrink-0 text-z-muted" />
                                    )}
                                    <span className="truncate text-z-ink">{file.path.replace("src/", "")}</span>
                                    <span className="ml-auto shrink-0 text-sm text-z-muted tabular-nums">
                                        {file.lines} lines
                                    </span>
                                </li>
                            );
                        })}
                    </ul>

                    <p className="mt-auto text-[15px] leading-relaxed text-z-muted">
                        {build.fileCount} files in the finished project. This is a sped-up replay. The result is a
                        real screenshot.
                    </p>
                </div>

                <div className="relative overflow-hidden bg-z-sky p-3 sm:p-6 lg:p-8">
                    <div className="relative overflow-hidden rounded-xl border border-z-line bg-z-surface">
                        <div key={build.id} data-ready={ready} className="z-shot">
                            <BuildShot build={build} />
                        </div>
                        {/* Strips of the unfinished page lift away as files land. */}
                        <div aria-hidden="true" className="absolute inset-0 grid grid-cols-5">
                            {build.files.map((file, i) => (
                                <span
                                    key={`${build.id}-${file.path}`}
                                    data-open={i < filesDone}
                                    className="z-strip"
                                />
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

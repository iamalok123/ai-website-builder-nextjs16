"use client";

import { useRef } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { BUILDS } from "@/lib/data";
import { sendToHeroPrompt } from "@/lib/landing-prompt";
import { BuildShot } from "./BuildShot";

export function ExamplesSection() {
    const railRef = useRef<HTMLUListElement>(null);

    const move = (direction: 1 | -1) => {
        const rail = railRef.current;
        const card = rail?.firstElementChild;
        if (!rail || !card) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        rail.scrollBy({
            left: direction * (card.clientWidth + 20),
            behavior: reduced ? "auto" : "smooth",
        });
    };

    return (
        <section id="examples" className="overflow-hidden pb-24 text-z-ink sm:pb-36">
            <div className="mx-auto mb-10 flex max-w-330 items-end justify-between gap-6 px-5 sm:px-8">
                <div>
                    <h2 className="z-h2">Made with one prompt each</h2>
                    <p className="mt-4 max-w-[52ch] text-lg leading-relaxed text-z-muted">
                        Each app came from the prompt below it, with no retouching. Take one and make it your own.
                    </p>
                </div>
                <div className="hidden shrink-0 gap-2 sm:flex">
                    {([-1, 1] as const).map((direction) => (
                        <button
                            key={direction}
                            type="button"
                            onClick={() => move(direction)}
                            aria-label={direction === 1 ? "Next examples" : "Previous examples"}
                            className="grid size-12 cursor-pointer place-items-center rounded-lg border border-z-line text-z-ink transition-colors hover:border-z-ink/50 hover:bg-z-surface"
                        >
                            {direction === 1 ? <ArrowRight className="size-5" /> : <ArrowLeft className="size-5" />}
                        </button>
                    ))}
                </div>
            </div>

            <ul
                ref={railRef}
                className="no-scrollbar flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-px-5 px-5 sm:scroll-px-[max(2rem,calc((100vw-82.5rem)/2+2rem))] sm:px-[max(2rem,calc((100vw-82.5rem)/2+2rem))]"
            >
                {BUILDS.map((build) => (
                    <li key={build.id} className="group flex w-[min(82vw,33rem)] shrink-0 snap-start flex-col">
                        <div className="overflow-hidden rounded-2xl border border-z-line bg-z-surface">
                            <BuildShot
                                build={build}
                                className="transition-transform duration-700 ease-out-expo group-hover:scale-[1.035]"
                            />
                        </div>
                        <h3 className="mt-5 font-display text-2xl font-medium tracking-[-0.02em]">{build.name}</h3>
                        <p className="mt-2 text-[17px] leading-relaxed text-pretty text-z-muted">{build.prompt}</p>
                        <button
                            type="button"
                            onClick={() => sendToHeroPrompt(build.prompt)}
                            className="mt-auto inline-flex h-11 w-fit cursor-pointer items-center gap-2 pt-2 text-base font-medium text-z-ink underline decoration-z-accent decoration-2 underline-offset-[6px]"
                        >
                            Use this prompt
                            <ArrowRight className="size-4 transition-transform duration-300 ease-out-expo group-hover:translate-x-1" />
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}

"use client";

import { PLANS } from "@/lib/plans/catalog";
import { STARTERS } from "@/lib/data";
import { sendToHeroPrompt } from "@/lib/landing-prompt";
import { PromptComposer } from "./PromptComposer";
import { WindRibbon } from "./WindRibbon";

const HEADLINE = ["Turn a sentence", "into a working app"];

export function HeroSection() {
    return (
        <section id="hero" className="relative isolate overflow-hidden pt-28 pb-14 sm:pt-34 sm:pb-16">
            <WindRibbon path="hero" className="z-hero-ribbon -z-10" />

            <div className="mx-auto flex max-w-3xl flex-col items-center px-5 text-center sm:px-8">
                <h1 className="font-display text-[clamp(2rem,10.4vw,5rem)] leading-[1.02] font-medium tracking-[-0.035em] text-z-ink">
                    {HEADLINE.map((line, index) => (
                        <span key={line} className="z-line block" style={{ "--i": index } as React.CSSProperties}>
                            <span>{line}</span>{" "}
                        </span>
                    ))}
                </h1>
                <p className="mt-5 max-w-xl text-lg leading-relaxed text-balance text-z-muted sm:text-xl">
                    Zephyre writes the React code, starts it in a cloud sandbox and shows you the result. Refine
                    it by chatting, then download the source.
                </p>
            </div>

            <div className="mx-auto mt-9 w-full max-w-2xl px-4 sm:mt-11 sm:px-8" data-composer>
                <PromptComposer full />
            </div>

            <div className="mx-auto mt-5 flex max-w-4xl flex-wrap justify-center gap-2 px-4 sm:px-8">
                {STARTERS.map(({ label, prompt }, index) => (
                    <button
                        key={label}
                        type="button"
                        onClick={() => sendToHeroPrompt(prompt)}
                        className={`h-10 cursor-pointer rounded-lg border border-z-line bg-z-canvas px-3.5 text-[15px] text-z-ink transition-colors hover:border-z-ink/50 hover:bg-z-surface ${
                            index > 3 ? "max-sm:hidden" : ""
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            <p className="mt-6 px-5 text-center text-[15px] text-z-muted">
                <span className="rounded bg-z-canvas px-2 py-0.5">
                    {PLANS.free.credits} free credits every month. No credit card required.
                </span>
            </p>
        </section>
    );
}

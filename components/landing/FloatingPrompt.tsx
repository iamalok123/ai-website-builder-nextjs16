"use client";

import { useEffect, useState } from "react";
import { ArrowUp, Loader2 } from "lucide-react";
import { sendToHeroPrompt, updateLandingPrompt, useLandingPrompt } from "@/lib/landing-prompt";
import { useStartProject } from "./useStartProject";

/** Keeps the prompt within reach between the two full prompt boxes, and steps aside for them. */
export function FloatingPrompt() {
    const { prompt } = useLandingPrompt();
    const { start, waiting } = useStartProject();
    const [shown, setShown] = useState(false);

    useEffect(() => {
        const boxes = document.querySelectorAll("#hero [data-composer], #cta, footer");
        const visible = new Set<Element>();
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (entry.isIntersecting) visible.add(entry.target);
                else visible.delete(entry.target);
            }
            setShown(visible.size === 0);
        });
        boxes.forEach((box) => observer.observe(box));
        return () => observer.disconnect();
    }, []);

    return (
        <form
            inert={!shown}
            data-shown={shown}
            onSubmit={(event) => {
                event.preventDefault();
                if (!start()) sendToHeroPrompt("");
            }}
            className="z-float fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-lg items-center gap-2 rounded-xl border border-z-line bg-z-surface p-1.5 pl-4 shadow-[0_16px_44px_-14px_rgb(13_27_46/0.4)] focus-within:border-z-ink/50 dark:shadow-[0_16px_44px_-10px_rgb(0_0_0/0.8)]"
        >
            <input
                value={prompt}
                onChange={(event) => updateLandingPrompt({ prompt: event.target.value })}
                aria-label="Describe the app you want to build"
                placeholder="Describe your app…"
                className="h-10 min-w-0 flex-1 bg-transparent text-base text-z-ink caret-z-accent outline-none placeholder:text-z-muted"
            />
            <button
                type="submit"
                aria-label="Generate"
                aria-busy={waiting}
                className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg bg-z-accent text-z-accent-ink transition-colors hover:bg-z-accent-hover"
            >
                {waiting ? <Loader2 className="size-4.5 animate-spin" /> : <ArrowUp className="size-4.5" />}
            </button>
        </form>
    );
}

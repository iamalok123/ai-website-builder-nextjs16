import { useSyncExternalStore } from "react";
import { PENDING_PROJECT_KEY } from "@/lib/run-client";
import type { AttachedFile } from "@/types/workspace";

/**
 * One prompt shared by every prompt box on the landing page (hero, floating bar, closing section),
 * so text typed in one place is there in the others and gallery buttons can fill it.
 */
interface LandingPrompt {
    prompt: string;
    webSearch: boolean;
    files: AttachedFile[];
}

const EMPTY: LandingPrompt = { prompt: "", webSearch: false, files: [] };

let state = EMPTY;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export function updateLandingPrompt(
    patch: Partial<LandingPrompt> | ((prev: LandingPrompt) => Partial<LandingPrompt>)
) {
    state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
    listeners.forEach((listener) => listener());
}

export const getLandingPrompt = () => state;

export function useLandingPrompt() {
    return useSyncExternalStore(subscribe, getLandingPrompt, () => EMPTY);
}

/** Fill the hero prompt box and bring it into view. */
export function sendToHeroPrompt(prompt: string) {
    updateLandingPrompt({ prompt });
    const box = document.querySelector<HTMLTextAreaElement>("#hero textarea");
    if (!box) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    box.focus({ preventScroll: true });
}

export function workspaceTarget(prompt: string, webSearch: boolean) {
    return `/workspace?prompt=${encodeURIComponent(prompt)}${webSearch ? "&webSearch=1" : ""}`;
}

/**
 * The workspace reads this after sign-in, because attachments cannot travel in the URL.
 * Tells what the browser had room for.
 */
export function persistPendingProject({ prompt, webSearch, files }: LandingPrompt): "all" | "prompt" | "nothing" {
    const store = (attachedFiles: AttachedFile[]) => {
        try {
            sessionStorage.setItem(
                PENDING_PROJECT_KEY,
                JSON.stringify({
                    prompt: prompt.trim(),
                    ...(webSearch ? { useWebSearch: true } : {}),
                    ...(attachedFiles.length > 0 ? { attachedFiles } : {}),
                })
            );
            return true;
        } catch {
            return false;
        }
    };
    if (store(files)) return "all";
    try {
        // An older prompt must not be built in place of this one.
        sessionStorage.removeItem(PENDING_PROJECT_KEY);
    } catch {}
    return files.length > 0 && store([]) ? "prompt" : "nothing";
}

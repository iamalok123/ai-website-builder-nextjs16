"use client";

import { toast } from "sonner";

/** Lets any button that meets a signed-out answer offer the way back in, without knowing how. */
let handler: (() => void) | null = null;

export function onSessionEnded(next: () => void): () => void {
    handler = next;
    return () => {
        if (handler === next) handler = null;
    };
}

export const sessionEnded = () => handler?.();

interface ActionAnswer {
    error?: string;
    signedOut?: boolean;
}

/** Says why a server action didn't work. */
export function explainFailure(answer: ActionAnswer | null | undefined, fallback: string): void {
    if (answer?.signedOut) sessionEnded();
    else toast.error(answer?.error || fallback);
}

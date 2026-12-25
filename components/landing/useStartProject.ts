"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useSession } from "@/components/auth/session-context";
import { getLandingPrompt, persistPendingProject, workspaceTarget } from "@/lib/landing-prompt";

const MAX_LINK_LENGTH = 1_900;

/** Starts a build from the shared landing prompt, going through sign-in first when needed. */
export function useStartProject() {
    const { status, openSignIn } = useSession();
    const isLoaded = status !== "loading";
    const router = useRouter();
    // A click made before the session has loaded is remembered and carried out once it has.
    const [queued, setQueued] = useState(false);

    const go = () => {
        const { prompt, webSearch } = getLandingPrompt();
        const link = workspaceTarget(prompt.trim(), webSearch);
        // A long prompt does not fit in an address. The workspace reads the saved copy instead.
        const target = link.length > MAX_LINK_LENGTH ? "/workspace" : link;
        if (status === "signed-in") router.push(target);
        else openSignIn({ returnTo: target });
    };

    const runQueued = useEffectEvent(() => {
        setQueued(false);
        go();
    });

    useEffect(() => {
        if (!queued || !isLoaded) return;
        const timer = setTimeout(runQueued, 0);
        return () => clearTimeout(timer);
    }, [queued, isLoaded]);

    /** Returns false when there is no prompt to start from. */
    const start = () => {
        const current = getLandingPrompt();
        if (!current.prompt.trim()) return false;
        const kept = persistPendingProject(current);
        if (kept !== "all" && current.files.length > 0) {
            toast.info("Your files are too large to carry over. Add them again in the workspace.");
        }
        if (isLoaded) go();
        else setQueued(true);
        return true;
    };

    return { start, waiting: queued };
}

"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth, useClerk } from "@clerk/nextjs";
import { getLandingPrompt, persistPendingProject, workspaceTarget } from "@/lib/landing-prompt";

/** Starts a build from the shared landing prompt, going through sign-in first when needed. */
export function useStartProject() {
    const { isSignedIn, isLoaded } = useAuth();
    const { openSignIn } = useClerk();
    const router = useRouter();
    // A click made before Clerk has loaded is remembered and carried out once it has.
    const [queued, setQueued] = useState(false);

    const go = () => {
        const { prompt, webSearch } = getLandingPrompt();
        const target = workspaceTarget(prompt.trim(), webSearch);
        if (isSignedIn) router.push(target);
        else openSignIn({ forceRedirectUrl: target, signUpForceRedirectUrl: target });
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
        persistPendingProject(current);
        if (isLoaded) go();
        else setQueued(true);
        return true;
    };

    return { start, waiting: queued };
}

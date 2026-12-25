"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { currentPath, SessionContext, type AuthMode, type Session } from "@/components/auth/session-context";
import { clearAccount, refreshAccount } from "@/lib/account-store";
import { authClient } from "@/lib/auth/client";
import { onSessionEnded } from "@/lib/auth/session-ended";

const AuthDialog = dynamic(() => import("@/components/auth/AuthDialog").then((m) => m.AuthDialog), { ssr: false });

const SIGNED_OUT_TOAST = "signed-out";
/** Waits before asking again who is signed in, when the server didn't answer. */
const RETRY_MS = [1_000, 3_000, 8_000];

/** The workspace can hold unsaved work, so it is never reloaded without asking. */
const holdsWork = () => window.location.pathname.startsWith("/workspace");
const showsPrivateData = () => /^\/(projects|password)(\/|$)/.test(window.location.pathname);

interface DialogState {
    open: boolean;
    mode: AuthMode;
    returnTo: string;
    /** Keeps this page as it is after signing in. */
    stay?: boolean;
}

export function AuthProvider({ children }: { children: ReactNode }) {
    const { data, isPending, error, refetch } = authClient.useSession();
    const [dialog, setDialog] = useState<DialogState | null>(null);
    const [retries, setRetries] = useState(0);
    const user = data?.user;
    const userId = user?.id ?? null;

    // Not getting an answer is not the same as being signed out.
    const waiting = isPending || (error !== null && retries < RETRY_MS.length);
    useEffect(() => {
        if (!error || userId || retries >= RETRY_MS.length) return;
        const timer = setTimeout(() => {
            setRetries((count) => count + 1);
            void refetch();
        }, RETRY_MS[retries]);
        return () => clearTimeout(timer);
    }, [error, userId, retries, refetch]);

    const askToSignInAgain = useEffectEvent(() => {
        toast.error("You're signed out.", {
            id: SIGNED_OUT_TOAST,
            description: "Log in to keep working. What you have on this page stays.",
            duration: Infinity,
            action: {
                label: "Log in",
                onClick: () => setDialog({ open: true, mode: "sign-in", returnTo: currentPath(), stay: holdsWork() }),
            },
        });
        // The header may still show the person who was signed in.
        void refetch();
    });
    useEffect(() => onSessionEnded(() => askToSignInAgain()), []);

    /** The last person seen on this page, also after they signed out. */
    const lastUser = useRef<string | null>(null);
    const signingOut = useRef(false);
    const onUserChange = useEffectEvent((next: string | null) => {
        const previous = lastUser.current;
        if (next) lastUser.current = next;
        if (previous === null) return;

        if (next === null) {
            clearAccount();
            if (signingOut.current) return;
            // Signed out in another tab, on another device, or after a month.
            if (holdsWork()) askToSignInAgain();
            else if (showsPrivateData()) window.location.reload();
            return;
        }
        toast.dismiss(SIGNED_OUT_TOAST);
        if (next === previous) {
            void refreshAccount();
            return;
        }
        clearAccount();
        // Everything on this page belongs to somebody else.
        if (holdsWork() || showsPrivateData()) window.location.assign(new URL("/projects", window.location.origin));
        else void refreshAccount();
    });
    useEffect(() => {
        if (!waiting) onUserChange(userId);
    }, [userId, waiting]);

    // The Back button can bring back a page from before signing in or out.
    useEffect(() => {
        const onPageShow = (event: PageTransitionEvent) => {
            if (!event.persisted) return;
            signingOut.current = false;
            void refetch();
        };
        window.addEventListener("pageshow", onPageShow);
        return () => window.removeEventListener("pageshow", onPageShow);
    }, [refetch]);

    const session = useMemo<Session>(
        () => ({
            status: user ? "signed-in" : waiting ? "loading" : "signed-out",
            name: user?.name ?? "",
            email: user?.email ?? "",
            imageUrl: user?.image ?? "",
            openSignIn: ({ returnTo, mode = "sign-in" } = {}) =>
                setDialog({ open: true, mode, returnTo: returnTo ?? currentPath() }),
            signOut: async () => {
                signingOut.current = true;
                const answer = await authClient.signOut().catch(() => null);
                if (!answer || answer.error) {
                    signingOut.current = false;
                    toast.error("Couldn't sign you out. Check your internet and try again.");
                    return;
                }
                try {
                    // An unfinished prompt here would otherwise be built for the next person on this computer.
                    sessionStorage.clear();
                } catch {
                    // Some private windows have no storage, so there is nothing to clear.
                }
                // A full load clears everything the last person had on screen.
                window.location.assign(new URL("/", window.location.origin));
            },
        }),
        [user, waiting]
    );

    const closeDialog = () => setDialog((previous) => previous && { ...previous, open: false });
    const stayHere = () => {
        toast.dismiss(SIGNED_OUT_TOAST);
        closeDialog();
        void refetch();
    };

    return (
        <SessionContext.Provider value={session}>
            {children}
            {dialog ? (
                <AuthDialog
                    open={dialog.open}
                    mode={dialog.mode}
                    returnTo={dialog.returnTo}
                    onSignedIn={dialog.stay ? stayHere : undefined}
                    onOpenChange={(open) => setDialog((previous) => previous && { ...previous, open })}
                />
            ) : null}
        </SessionContext.Provider>
    );
}

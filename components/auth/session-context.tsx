"use client";

import { createContext, useContext } from "react";

export type AuthMode = "sign-in" | "sign-up";

export interface OpenSignInOptions {
    /** Path to open after signing in. Defaults to the current page. */
    returnTo?: string;
    mode?: AuthMode;
}

/** What the interface knows about the signed-in person, whichever system signs them in. */
export interface Session {
    status: "loading" | "signed-in" | "signed-out";
    name: string;
    email: string;
    imageUrl: string;
    openSignIn: (options?: OpenSignInOptions) => void;
    signOut: () => Promise<void>;
    /** Opens account settings, when the sign-in system has its own screen for them. */
    manageAccount?: () => void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
    const session = useContext(SessionContext);
    if (!session) throw new Error("useSession needs an auth provider above it");
    return session;
}

export function currentPath(): string {
    return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

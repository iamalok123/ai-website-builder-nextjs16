"use client";

import { useMemo, type ReactNode } from "react";
import { ClerkProvider, useClerk, useUser } from "@clerk/nextjs";
import { currentPath, SessionContext, type Session } from "@/components/auth/session-context";

/** Clerk's own screens read the same tokens, so they follow the theme. */
const appearance = {
    variables: {
        colorPrimary: "var(--z-ink)",
        colorPrimaryForeground: "var(--z-canvas)",
        colorBackground: "var(--z-surface)",
        colorForeground: "var(--z-ink)",
        colorMuted: "var(--z-canvas)",
        colorMutedForeground: "var(--z-muted)",
        colorInput: "var(--z-surface)",
        colorInputForeground: "var(--z-ink)",
        colorNeutral: "var(--z-ink)",
        colorDanger: "var(--z-bad)",
        colorSuccess: "var(--z-good)",
        fontFamily: "var(--font-funnel-sans)",
        borderRadius: "0.5rem",
    },
};

function ClerkSession({ children }: { children: ReactNode }) {
    const { user, isLoaded, isSignedIn } = useUser();
    const clerk = useClerk();

    const session = useMemo<Session>(
        () => ({
            status: !isLoaded ? "loading" : isSignedIn ? "signed-in" : "signed-out",
            name: user?.fullName || user?.firstName || "",
            email: user?.primaryEmailAddress?.emailAddress ?? "",
            imageUrl: user?.imageUrl ?? "",
            openSignIn: ({ returnTo, mode } = {}) => {
                const target = returnTo ?? currentPath();
                if (mode === "sign-up") clerk.openSignUp({ forceRedirectUrl: target, signInForceRedirectUrl: target });
                else clerk.openSignIn({ forceRedirectUrl: target, signUpForceRedirectUrl: target });
            },
            signOut: () => clerk.signOut({ redirectUrl: "/" }),
            manageAccount: () => clerk.openUserProfile(),
        }),
        [clerk, isLoaded, isSignedIn, user]
    );

    return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
    return (
        <ClerkProvider appearance={appearance}>
            <ClerkSession>{children}</ClerkSession>
        </ClerkProvider>
    );
}

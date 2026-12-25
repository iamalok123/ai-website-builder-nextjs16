"use client";

import { useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { currentPath, SessionContext, type AuthMode, type Session } from "@/components/auth/session-context";
import { authClient } from "@/lib/auth/client";

const AuthDialog = dynamic(() => import("@/components/auth/AuthDialog").then((m) => m.AuthDialog), { ssr: false });

export function AuthProvider({ children }: { children: ReactNode }) {
    const { data, isPending } = authClient.useSession();
    const [dialog, setDialog] = useState<{ open: boolean; mode: AuthMode; returnTo: string } | null>(null);
    const user = data?.user;

    const session = useMemo<Session>(
        () => ({
            status: user ? "signed-in" : isPending ? "loading" : "signed-out",
            name: user?.name ?? "",
            email: user?.email ?? "",
            imageUrl: user?.image ?? "",
            openSignIn: ({ returnTo, mode = "sign-in" } = {}) =>
                setDialog({ open: true, mode, returnTo: returnTo ?? currentPath() }),
            signOut: async () => {
                const { error } = await authClient.signOut();
                if (error) {
                    toast.error("Couldn't sign you out. Please try again.");
                    return;
                }
                // A full load clears everything the last person had on screen.
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                window.location.assign("/");
            },
        }),
        [user, isPending]
    );

    return (
        <SessionContext.Provider value={session}>
            {children}
            {dialog ? (
                <AuthDialog
                    {...dialog}
                    onOpenChange={(open) => setDialog((previous) => previous && { ...previous, open })}
                />
            ) : null}
        </SessionContext.Provider>
    );
}

"use client";

import { useState } from "react";
import { AUTH_TEXT, AuthForm, type AuthView } from "@/components/auth/AuthForm";
import type { AuthMode } from "@/components/auth/session-context";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface AuthDialogProps {
    open: boolean;
    mode: AuthMode;
    returnTo: string;
    /** Runs after signing in, instead of loading a page. */
    onSignedIn?: () => void;
    onOpenChange: (open: boolean) => void;
}

export function AuthDialog({ open, mode, returnTo, onSignedIn, onOpenChange }: AuthDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] gap-5 overflow-y-auto rounded-2xl bg-z-canvas p-6 text-z-ink sm:max-w-md sm:p-8">
                {/* Unmounts when closed, so it always opens on the requested view. */}
                <DialogBody mode={mode} returnTo={returnTo} onSignedIn={onSignedIn} />
            </DialogContent>
        </Dialog>
    );
}

function DialogBody({ mode, returnTo, onSignedIn }: Pick<AuthDialogProps, "mode" | "returnTo" | "onSignedIn">) {
    const [view, setView] = useState<AuthView>(mode);
    return (
        <>
            <DialogHeader>
                <DialogTitle className="pr-8 font-display text-3xl font-medium tracking-[-0.03em]">
                    {AUTH_TEXT[view].title}
                </DialogTitle>
                <DialogDescription className="text-base text-z-muted">{AUTH_TEXT[view].description}</DialogDescription>
            </DialogHeader>
            <AuthForm view={view} onViewChange={setView} returnTo={returnTo} onSignedIn={onSignedIn} />
        </>
    );
}

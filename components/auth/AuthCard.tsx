"use client";

import { useState, type ReactNode } from "react";
import { AUTH_TEXT, AuthForm, redirectErrorText, type AuthView } from "@/components/auth/AuthForm";

/** The frame of every page about signing in. */
export function AuthFrame({ title, description, children }: { title: string; description: string; children: ReactNode }) {
    return (
        <div className="w-full max-w-md rounded-2xl border border-z-line bg-z-canvas p-6 sm:p-8">
            <h1 className="font-display text-3xl font-medium tracking-[-0.03em]">{title}</h1>
            <p className="mt-2 mb-6 text-base text-z-muted">{description}</p>
            {children}
        </div>
    );
}

/** The sign-in form as a page. */
export function AuthCard({
    initialView,
    returnTo,
    errorCode,
}: {
    initialView: AuthView;
    returnTo: string;
    errorCode?: string;
}) {
    const [view, setView] = useState(initialView);
    return (
        <AuthFrame {...AUTH_TEXT[view]}>
            <AuthForm
                view={view}
                onViewChange={setView}
                returnTo={returnTo}
                initialError={redirectErrorText(errorCode)}
            />
        </AuthFrame>
    );
}


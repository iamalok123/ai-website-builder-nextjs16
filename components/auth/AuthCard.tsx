"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AUTH_TEXT, AuthForm, Field, Notices, redirectErrorText, type AuthView } from "@/components/auth/AuthForm";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";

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
    passwordChanged = false,
}: {
    initialView: AuthView;
    returnTo: string;
    errorCode?: string;
    passwordChanged?: boolean;
}) {
    const [view, setView] = useState(initialView);
    return (
        <AuthFrame {...AUTH_TEXT[view]}>
            <AuthForm
                view={view}
                onViewChange={setView}
                returnTo={returnTo}
                initialError={redirectErrorText(errorCode)}
                initialNotice={passwordChanged ? "Password saved. Log in with it now." : null}
            />
        </AuthFrame>
    );
}

export function ResetPasswordCard({ token }: { token: string }) {
    const router = useRouter();
    const [password, setPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const submit = async () => {
        setBusy(true);
        setError(null);
        const result = await authClient.resetPassword({ newPassword: password, token }).catch(() => ({ error: {} }));
        if (!result.error) {
            router.replace("/sign-in?reset=1");
            return;
        }
        setError("That link has expired or was already used. Ask for a new one from the log in page.");
        setBusy(false);
    };

    return (
        <AuthFrame title="Choose a new password" description="You'll be signed out on your other devices.">
            <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                }}
            >
                <Notices error={error} />
                <Field
                    label="New password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    hint="At least 8 characters."
                />
                <Button type="submit" disabled={busy} className="h-11 rounded-lg bg-z-ink text-base text-z-canvas hover:bg-z-ink/85">
                    {busy ? <Spinner data-icon="inline-start" /> : null}
                    Save password
                </Button>
            </form>
        </AuthFrame>
    );
}

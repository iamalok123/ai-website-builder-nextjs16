"use client";

import { useState } from "react";
import Link from "next/link";
import { AuthFrame } from "@/components/auth/AuthCard";
import { errorText, Field, Notices } from "@/components/auth/AuthForm";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

/** Lets someone signed in add a password to their account, or change it. */
export function PasswordCard({ email, hasPassword, needsCurrent }: { email: string; hasPassword: boolean; needsCurrent: boolean }) {
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(false);

    const submit = async () => {
        setBusy(true);
        setError(null);
        try {
            const result = await authClient.$fetch("/password/save", {
                method: "POST",
                body: { newPassword: next, ...(needsCurrent ? { currentPassword: current } : {}) },
            });
            // No current password was asked for, so what ran out is the ten minutes after Google.
            if (!needsCurrent && (result.error as { code?: string } | null)?.code === "INVALID_PASSWORD") {
                setError("It's been a while since you confirmed with Google. Please confirm once more below, then choose the password.");
            } else if (result.error) setError(errorText(result.error));
            else setSaved(true);
        } catch {
            setError("Couldn't connect. Check your internet and try again.");
        }
        setBusy(false);
    };

    if (saved) {
        return (
            <AuthFrame title="Password saved" description={`Log in with ${email} and this password, or with Google. Both open the same account.`}>
                <Link
                    href="/projects"
                    className={cn(buttonVariants(), "h-11 w-full rounded-lg bg-z-ink text-base text-z-canvas hover:bg-z-ink/85")}
                >
                    Go to your projects
                </Link>
            </AuthFrame>
        );
    }

    return (
        <AuthFrame
            title={hasPassword ? "Change your password" : "Add a password"}
            description={`For ${email}. You'll be signed out on your other devices.`}
        >
            <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                }}
            >
                <Notices error={error} />
                {/* Tells password managers which account this belongs to. */}
                <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
                {needsCurrent ? (
                    <Field
                        label="Current password"
                        type="password"
                        value={current}
                        onChange={setCurrent}
                        autoComplete="current-password"
                        maxLength={128}
                    />
                ) : null}
                <Field
                    label="New password"
                    type="password"
                    value={next}
                    onChange={setNext}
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
            <p className="mt-5 text-center text-[15px] text-z-muted">
                {needsCurrent ? "Don't remember it? " : "Not the account you wanted? "}
                <Link href="/forgot-password" className="font-medium text-z-ink underline underline-offset-4 hover:text-z-accent-text">
                    {needsCurrent ? "Confirm with Google instead" : "Choose a Google account again"}
                </Link>
            </p>
        </AuthFrame>
    );
}

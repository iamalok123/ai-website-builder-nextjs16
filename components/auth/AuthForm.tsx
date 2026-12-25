"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { MailIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";
import { AUTH_METHODS, SENDS_EMAIL } from "@/lib/auth/mode";
import { cn } from "@/lib/utils";

export type AuthView = "sign-in" | "sign-up" | "forgot" | "check-email" | "reset-sent";

export const AUTH_TEXT: Record<AuthView, { title: string; description: string }> = {
    "sign-in": { title: "Log in", description: "Your projects are where you left them." },
    "sign-up": { title: "Create your account", description: "Free every month. No credit card required." },
    forgot: { title: "Reset your password", description: SENDS_EMAIL ? "We'll email you a link to choose a new one." : "Confirm it's you with Google, then choose a new one." },
    "check-email": { title: "Check your email", description: "Open the link we sent to finish." },
    "reset-sent": { title: "Check your email", description: "If an account uses that address, a link is on its way." },
};

type AuthError = { code?: string; status?: number; message?: string };

const ERROR_TEXT: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD:
        "That email and password don't match. If you usually continue with Google, do that, then add a password from your account menu.",
    INVALID_PASSWORD: "The current password isn't right.",
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
        "This email already has an account. Log in, or continue with Google and add a password from your account menu.",
    INVALID_EMAIL: "Enter a valid email address.",
    EMAIL_NOT_ACCEPTED: "This email address can't be used. Check the spelling, or use your everyday address.",
    SIGN_UP_BLOCKED: "This sign-up was blocked. Try again in a normal browser window, or continue with Google.",
    PASSWORD_TOO_SHORT: "Use at least 8 characters for the password.",
    PASSWORD_TOO_LONG: "Use 128 characters or fewer for the password.",
};

export function errorText(error: AuthError): string {
    if (error.status === 429) return "Too many tries. Wait a while, then try again, or continue with Google.";
    return ERROR_TEXT[error.code ?? ""] ?? "Something went wrong. Please try again.";
}

/** Codes that come back in the address after Google. */
export function redirectErrorText(code: string | undefined): string | null {
    if (!code) return null;
    if (code === "access_denied") return "Sign-in was cancelled.";
    if (code === "account_not_linked" || code === "unable_to_link_account") {
        return "An account with this email already exists. Log in the way you did before.";
    }
    if (code === "email_not_found") return "That account doesn't share an email address. Try another way to sign in.";
    if (/token|expired/i.test(code)) return "That link has expired. Ask for a new one.";
    return "Sign-in didn't finish. Please try again.";
}

/** A full load, so everything on screen belongs to the person who just signed in. */
function leaveFor(path: string) {
    window.location.assign(absolute(path));
    // Only the part after # differs, which a browser treats as the same page.
    if (path.includes("#")) window.location.reload();
}

const absolute = (path: string) => new URL(path, window.location.origin).toString();

interface AuthFormProps {
    view: AuthView;
    onViewChange: (view: AuthView) => void;
    returnTo: string;
    initialError?: string | null;
    initialNotice?: string | null;
}

export function AuthForm({ view, onViewChange, returnTo, initialError = null, initialNotice = null }: AuthFormProps) {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(initialError);
    const [notice, setNotice] = useState<string | null>(initialNotice);
    const [busy, setBusy] = useState<string | null>(null);

    const show = (next: AuthView) => {
        setError(null);
        setNotice(null);
        onViewChange(next);
    };

    /** Runs one request, keeping the buttons locked until it ends. */
    const run = async (key: string, action: () => Promise<{ error: AuthError | null }>, onDone?: () => void) => {
        setBusy(key);
        setError(null);
        setNotice(null);
        try {
            const result = await action();
            if (result.error?.code === "EMAIL_NOT_VERIFIED") show("check-email");
            else if (result.error) setError(errorText(result.error));
            else {
                onDone?.();
                // The browser is about to leave for the next page, so the button stays busy.
                if (!onDone) return;
            }
        } catch {
            setError("Couldn't connect. Check your internet and try again.");
        }
        setBusy(null);
    };

    /** Without email, a forgotten password is replaced after confirming with Google. */
    const socialReturn = view === "forgot" ? "/password" : returnTo;
    const continueWith = (provider: "google") =>
        run(provider, () =>
            authClient.signIn.social({
                provider,
                callbackURL: absolute(socialReturn),
                errorCallbackURL: absolute(`/sign-in?next=${encodeURIComponent(socialReturn)}`),
            })
        );

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        const address = email.trim();
        if (view === "sign-up") {
            void run(
                "email",
                () => authClient.signUp.email({ name: name.trim(), email: address, password, callbackURL: absolute(returnTo) }),
                () => (SENDS_EMAIL ? show("check-email") : leaveFor(returnTo))
            );
        } else if (view === "forgot") {
            void run(
                "email",
                () => authClient.requestPasswordReset({ email: address, redirectTo: absolute("/reset-password") }),
                () => show("reset-sent")
            );
        } else {
            void run("email", () => authClient.signIn.email({ email: address, password, callbackURL: absolute(returnTo) }));
        }
    };

    if (view === "check-email" || view === "reset-sent") {
        return (
            <div className="flex flex-col gap-4 text-base">
                <p className="flex items-center gap-3 rounded-lg bg-z-sunken px-4 py-3 wrap-anywhere">
                    <MailIcon className="size-5 shrink-0 text-z-accent-text" />
                    {email}
                </p>
                <p className="text-z-muted">Nothing there after a minute? Look in spam.</p>
                <Notices error={error} notice={notice} />
                {view === "check-email" ? (
                    <Button
                        variant="outline"
                        className="h-11 rounded-lg text-base"
                        disabled={busy !== null}
                        onClick={() =>
                            run(
                                "email",
                                () => authClient.sendVerificationEmail({ email: email.trim(), callbackURL: absolute(returnTo) }),
                                () => setNotice("Sent again.")
                            )
                        }
                    >
                        {busy ? <Spinner data-icon="inline-start" /> : null}
                        Send it again
                    </Button>
                ) : null}
                <TextButton onClick={() => show("sign-in")}>Back to log in</TextButton>
            </div>
        );
    }

    const forgotByGoogle = view === "forgot" && !SENDS_EMAIL;
    const withEmail = AUTH_METHODS.includes("email") && !forgotByGoogle;
    const socials = view === "forgot" && SENDS_EMAIL ? [] : (["google"] as const).filter((m) => AUTH_METHODS.includes(m));

    return (
        <div className="flex flex-col gap-5">
            <Notices error={error} notice={notice} />
            {forgotByGoogle ? (
                <p className="text-[15px] text-z-muted">
                    Use the Google account with the same email address. Your projects and credits stay as they are.
                </p>
            ) : null}
            {socials.length > 0 ? (
                <div className="flex flex-col gap-2.5">
                    {socials.map((provider) => (
                        <Button
                            key={provider}
                            variant="outline"
                            disabled={busy !== null}
                            aria-busy={busy === provider}
                            onClick={() => continueWith(provider)}
                            className="h-11 rounded-lg bg-z-surface text-base font-medium"
                        >
                            {busy === provider ? <Spinner /> : <GoogleMark />}
                            Continue with Google
                        </Button>
                    ))}
                </div>
            ) : null}

            {socials.length > 0 && withEmail ? (
                <div className="flex items-center gap-3 text-sm text-z-muted">
                    <span className="h-px flex-1 bg-z-line" />
                    or use your email
                    <span className="h-px flex-1 bg-z-line" />
                </div>
            ) : null}

            {withEmail ? (
                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                    {view === "sign-up" ? (
                        <Field label="Name" value={name} onChange={setName} autoComplete="name" maxLength={80} />
                    ) : null}
                    <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" maxLength={254} />
                    {view !== "forgot" ? (
                        <Field
                            label="Password"
                            type="password"
                            value={password}
                            onChange={setPassword}
                            autoComplete={view === "sign-up" ? "new-password" : "current-password"}
                            minLength={view === "sign-up" ? 8 : undefined}
                            maxLength={128}
                            hint={view === "sign-up" ? "At least 8 characters." : undefined}
                            action={
                                view === "sign-in" ? (
                                    <TextButton onClick={() => show("forgot")} className="text-sm">
                                        Forgot password?
                                    </TextButton>
                                ) : undefined
                            }
                        />
                    ) : null}
                    <Button
                        type="submit"
                        disabled={busy !== null}
                        aria-busy={busy === "email"}
                        className="h-11 rounded-lg bg-z-ink text-base text-z-canvas hover:bg-z-ink/85"
                    >
                        {busy === "email" ? <Spinner data-icon="inline-start" /> : null}
                        {view === "sign-up" ? "Create account" : view === "forgot" ? "Email me a link" : "Log in"}
                    </Button>
                </form>
            ) : null}

            <p className="text-center text-[15px] text-z-muted">
                {view === "forgot" ? (
                    <TextButton onClick={() => show("sign-in")}>Back to log in</TextButton>
                ) : view === "sign-in" ? (
                    <>
                        New here? <TextButton onClick={() => show("sign-up")}>Create an account</TextButton>
                    </>
                ) : (
                    <>
                        Have an account? <TextButton onClick={() => show("sign-in")}>Log in</TextButton>
                    </>
                )}
            </p>
        </div>
    );
}

export function Notices({ error, notice }: { error?: string | null; notice?: string | null }) {
    return (
        <div aria-live="polite" className="empty:hidden">
            {error ? <p className="rounded-lg bg-destructive/10 px-4 py-3 text-[15px] text-destructive">{error}</p> : null}
            {notice ? <p className="rounded-lg bg-z-sunken px-4 py-3 text-[15px]">{notice}</p> : null}
        </div>
    );
}

export function Field({
    label,
    value,
    onChange,
    hint,
    action,
    ...input
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    hint?: string;
    action?: ReactNode;
    type?: string;
    autoComplete?: string;
    minLength?: number;
    maxLength?: number;
}) {
    const id = useId();
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={id} className="text-[15px] font-medium">
                    {label}
                </label>
                {action}
            </div>
            <Input
                id={id}
                required
                value={value}
                onChange={(event) => onChange(event.target.value)}
                aria-describedby={hint ? `${id}-hint` : undefined}
                className="h-11 rounded-lg bg-z-surface text-base md:text-base"
                {...input}
            />
            {hint ? (
                <p id={`${id}-hint`} className="text-sm text-z-muted">
                    {hint}
                </p>
            ) : null}
        </div>
    );
}

function TextButton({ onClick, className, children }: { onClick: () => void; className?: string; children: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn("cursor-pointer rounded font-medium text-z-ink underline underline-offset-4 hover:text-z-accent-text", className)}
        >
            {children}
        </button>
    );
}

function GoogleMark() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81Z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.93-2.92l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.72-4.95h-4v3.1A12 12 0 0 0 12 24Z" />
            <path fill="#FBBC05" d="M5.28 14.28a7.2 7.2 0 0 1 0-4.56v-3.1h-4a12 12 0 0 0 0 10.76l4-3.1Z" />
            <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.43-3.44A11.97 11.97 0 0 0 1.28 6.62l4 3.1C6.22 6.88 8.87 4.77 12 4.77Z" />
        </svg>
    );
}

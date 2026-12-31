"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { InAppNotice } from "@/components/auth/InAppNotice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth/client";
import { AUTH_METHODS } from "@/lib/auth/mode";
import { cn } from "@/lib/utils";

export type AuthView = "sign-in" | "sign-up" | "forgot";

export const AUTH_TEXT: Record<AuthView, { title: string; description: string }> = {
    "sign-in": { title: "Log in", description: "Your projects are where you left them." },
    "sign-up": { title: "Create your account", description: "Free every month. No credit card required." },
    forgot: { title: "Reset your password", description: "Confirm it's you with Google, then choose a new one." },
};

type AuthError = { code?: string; status?: number; message?: string };

const ERROR_TEXT: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD:
        "That email and password don't match. No account yet? Create one below. If you usually continue with Google, do that, then add a password from your account menu.",
    INVALID_PASSWORD: "The current password isn't right.",
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
        "This email already has an account. Log in, or continue with Google and add a password from your account menu.",
    UNAUTHORIZED: "You're signed out. Log in again, then choose the password.",
    INVALID_EMAIL: "Enter a valid email address.",
    EMAIL_NOT_ACCEPTED: "This email address can't be used. Check the spelling, or use your everyday address.",
    SIGN_UP_BLOCKED: "This sign-up was blocked. Try again in a normal browser window, or continue with Google.",
    PASSWORD_TOO_SHORT: "Use at least 8 characters for the password.",
    PASSWORD_TOO_LONG: "Use 128 characters or fewer for the password.",
};

export function errorText(error: AuthError, view?: AuthView): string {
    if (error.code === "ACCOUNT_TRIES_USED") {
        return "Too many tries for this account. Continue with Google, or try again in an hour.";
    }
    if (error.status === 429) {
        return view === "sign-up"
            ? "Too many new accounts from your network. Continue with Google, or try again in an hour."
            : "Too many tries from your network. Wait a minute, then try again.";
    }
    const known = ERROR_TEXT[error.code ?? ""];
    if (known) return known;
    if (error.status && error.status >= 500) return "Zephyre can't be reached right now. Please try again in a minute.";
    return "Something went wrong. Please try again.";
}

/** Codes that come back in the address after Google. */
export function redirectErrorText(code: string | undefined): string | null {
    if (!code) return null;
    if (code === "access_denied") return "Sign-in was cancelled.";
    if (code === "account_not_linked" || code === "unable_to_link_account") {
        return "An account with this email already exists. Log in the way you did before.";
    }
    if (code === "email_not_found") return "That account doesn't share an email address. Try another way to sign in.";
    if (code === "signup_disabled") {
        return "No Zephyre account uses that Google account. Choose the one with the email you signed up with, or create a new account.";
    }
    return "Sign-in didn't finish. Please try again.";
}

/** A full load, so everything on screen belongs to the person who just signed in. */
function leaveFor(path: string) {
    const { location, history } = window;
    const target = new URL(path, location.origin);
    if (target.pathname !== location.pathname || target.search !== location.search) {
        location.assign(target);
        return;
    }
    // Only the part after # can differ here, and a browser doesn't load the page again for that.
    history.replaceState(history.state, "", target);
    location.reload();
}

/** A browser that refuses cookies forgets the sign-in at once, which looks like nothing happened. */
async function wasForgotten(): Promise<boolean> {
    const answer = await authClient.getSession().catch(() => null);
    return answer !== null && !answer.error && !answer.data;
}

/** Leaving can fail or be cancelled, so the buttons don't stay locked for good. */
const UNLOCK_AFTER_MS = 15_000;

const absolute = (path: string) => new URL(path, window.location.origin).toString();

interface AuthFormProps {
    view: AuthView;
    onViewChange: (view: AuthView) => void;
    returnTo: string;
    initialError?: string | null;
    /** Runs instead of loading the next page, so work on this page stays. */
    onSignedIn?: () => void;
}

export function AuthForm({ view, onViewChange, returnTo, initialError = null, onSignedIn }: AuthFormProps) {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(initialError);
    const [busy, setBusy] = useState<string | null>(null);

    const unlockTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => {
        // The Back button can bring this page back exactly as it was left, with its buttons locked.
        const onPageShow = (event: PageTransitionEvent) => {
            if (event.persisted) setBusy(null);
        };
        window.addEventListener("pageshow", onPageShow);
        return () => {
            window.removeEventListener("pageshow", onPageShow);
            clearTimeout(unlockTimer.current);
        };
    }, []);

    const show = (next: AuthView) => {
        setError(null);
        onViewChange(next);
    };

    /** Runs one request, keeping the buttons locked until it ends or the next page opens. */
    const run = async (key: string, action: () => Promise<{ error: AuthError | null }>) => {
        clearTimeout(unlockTimer.current);
        setBusy(key);
        setError(null);
        try {
            const result = await action();
            if (result.error) setError(errorText(result.error, view));
            else if (key === "email" && (await wasForgotten())) {
                setError("Your browser didn't keep the login. Allow cookies for this site, then try again.");
            } else {
                if (key === "email") (onSignedIn ?? (() => leaveFor(returnTo)))();
                unlockTimer.current = setTimeout(() => setBusy(null), UNLOCK_AFTER_MS);
                return;
            }
        } catch {
            setError("Couldn't connect. Check your internet and try again.");
        }
        setBusy(null);
    };

    /** A forgotten password is replaced after confirming with Google, which must not open a new account. */
    const forgot = view === "forgot";
    const continueWith = (provider: "google") =>
        run(provider, () =>
            authClient.signIn.social({
                provider,
                callbackURL: absolute(forgot ? "/password" : returnTo),
                errorCallbackURL: absolute(forgot ? "/forgot-password" : `/sign-in?next=${encodeURIComponent(returnTo)}`),
                requestSignUp: !forgot,
            })
        );

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        const address = email.trim();
        void run("email", () =>
            view === "sign-up"
                ? authClient.signUp.email({ name: name.trim(), email: address, password })
                : authClient.signIn.email({ email: address, password })
        );
    };

    const withEmail = AUTH_METHODS.includes("email") && !forgot;
    const socials = (["google"] as const).filter((m) => AUTH_METHODS.includes(m));

    return (
        <div className="flex flex-col gap-5">
            <Notices error={error} />
            <InAppNotice path={forgot ? "/forgot-password" : `/${view}?next=${encodeURIComponent(returnTo)}`} emailWorks={withEmail} />
            {forgot ? (
                <div className="flex flex-col gap-2 text-[15px] text-z-muted">
                    <p>Use the Google account with the same email address. Your projects and credits stay as they are.</p>
                    <p>
                        No Google account with that address yet?{" "}
                        <a
                            href="https://accounts.google.com/signup"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-z-ink underline underline-offset-4 hover:text-z-accent-text"
                        >
                            Create one for free
                        </a>{" "}
                        with the address you signed up with, then come back.
                    </p>
                </div>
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
                    <Button
                        type="submit"
                        disabled={busy !== null}
                        aria-busy={busy === "email"}
                        className="h-11 rounded-lg bg-z-ink text-base text-z-canvas hover:bg-z-ink/85"
                    >
                        {busy === "email" ? <Spinner data-icon="inline-start" /> : null}
                        {view === "sign-up" ? "Create account" : "Log in"}
                    </Button>
                </form>
            ) : null}

            <p className="text-center text-[15px] text-z-muted">
                {forgot ? (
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

export function Notices({ error }: { error?: string | null }) {
    return (
        <div aria-live="polite" className="empty:hidden">
            {error ? <p className="rounded-lg bg-destructive/10 px-4 py-3 text-[15px] text-destructive">{error}</p> : null}
        </div>
    );
}

export function Field({
    label,
    value,
    onChange,
    hint,
    action,
    type,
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
    const isPassword = type === "password";
    const [shown, setShown] = useState(false);
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={id} className="text-[15px] font-medium">
                    {label}
                </label>
                {action}
            </div>
            <div className="relative">
                <Input
                    id={id}
                    required
                    type={isPassword && shown ? "text" : type}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    aria-describedby={hint ? `${id}-hint` : undefined}
                    // Edge draws an eye of its own, which would sit next to ours.
                    className={cn("h-11 rounded-lg bg-z-surface text-base md:text-base", isPassword && "pr-12 [&::-ms-reveal]:hidden")}
                    {...input}
                    {...(isPassword ? { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } : {})}
                />
                {isPassword ? (
                    <button
                        type="button"
                        onClick={() => setShown(!shown)}
                        aria-label={shown ? "Hide password" : "Show password"}
                        className="absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center rounded-lg text-z-muted transition-colors hover:text-z-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-z-accent-text"
                    >
                        {shown ? <EyeOffIcon aria-hidden="true" className="size-5" /> : <EyeIcon aria-hidden="true" className="size-5" />}
                    </button>
                ) : null}
            </div>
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

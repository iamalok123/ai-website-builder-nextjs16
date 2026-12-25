/**
 * Which sign-in system this build uses. next.config.ts decides it once, at build time,
 * so the server, the proxy and the browser can never disagree.
 *
 * Clerk stays in charge until the Better Auth secret and the Google keys are set,
 * because every existing account signs in with Google.
 */
export type AuthProviderName = "clerk" | "better-auth";
export type AuthMethod = "google" | "github" | "email";

export const AUTH_PROVIDER: AuthProviderName =
    process.env.NEXT_PUBLIC_AUTH_PROVIDER === "better-auth" ? "better-auth" : "clerk";

export const isBetterAuth = AUTH_PROVIDER === "better-auth";

export const AUTH_METHODS: readonly AuthMethod[] = (process.env.NEXT_PUBLIC_AUTH_METHODS ?? "")
    .split(",")
    .filter((m): m is AuthMethod => m === "google" || m === "github" || m === "email");

type Env = Record<string, string | undefined>;

export function appUrlFrom(env: Env): string | undefined {
    // Render sets RENDER_EXTERNAL_URL itself, so BETTER_AUTH_URL is only needed for a custom domain.
    return (env.BETTER_AUTH_URL || env.RENDER_EXTERNAL_URL)?.replace(/\/+$/, "") || undefined;
}

export function isEmailConfigured(env: Env): boolean {
    // Messages written to a file or a log are for local work, never for the live site.
    if (env.EMAIL_PROVIDER === "console") return !env.RENDER;
    return Boolean(
        env.EMAIL_PROVIDER === "gmail" &&
            env.GMAIL_SENDER &&
            env.GMAIL_CLIENT_ID &&
            env.GMAIL_CLIENT_SECRET &&
            env.GMAIL_REFRESH_TOKEN
    );
}

/** Reads the settings and decides what sign-in can offer. Used by next.config.ts. */
export function resolveAuthSetup(env: Env): { provider: AuthProviderName; methods: AuthMethod[] } {
    const methods: AuthMethod[] = [];
    if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) methods.push("google");
    if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) methods.push("github");
    if (isEmailConfigured(env)) methods.push("email");
    const ready = Boolean(env.BETTER_AUTH_SECRET && appUrlFrom(env) && methods.includes("google"));
    return ready ? { provider: "better-auth", methods } : { provider: "clerk", methods: [] };
}

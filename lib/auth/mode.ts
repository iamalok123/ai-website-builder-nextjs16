/**
 * Which ways of signing in this build offers. next.config.ts decides it once, at build
 * time, so the server and the browser can never disagree.
 */
export type AuthMethod = "google" | "email";

export const AUTH_METHODS: readonly AuthMethod[] = (process.env.NEXT_PUBLIC_AUTH_METHODS ?? "")
    .split(",")
    .filter((m): m is AuthMethod => m === "google" || m === "email");

type Env = Record<string, string | undefined>;

export function appUrlFrom(env: Env): string | undefined {
    // Render sets RENDER_EXTERNAL_URL itself, so BETTER_AUTH_URL is only needed for a custom domain.
    const url = (env.BETTER_AUTH_URL || env.RENDER_EXTERNAL_URL)?.replace(/\/+$/, "") || undefined;
    // The development server moves to the next port when its own is taken, and says so in PORT.
    if (env.NODE_ENV === "development" && env.PORT && url && /^http:\/\/localhost(:\d+)?$/.test(url)) {
        return `http://localhost:${env.PORT}`;
    }
    return url;
}

export function resolveAuthMethods(env: Env): AuthMethod[] {
    const methods: AuthMethod[] = [];
    if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) methods.push("google");
    methods.push("email");
    return methods;
}

/** What is still missing before anyone could sign in. Empty when everything is ready. */
export function missingAuthSettings(env: Env): string[] {
    return [
        ...(env.BETTER_AUTH_SECRET ? [] : ["BETTER_AUTH_SECRET"]),
        ...(appUrlFrom(env) ? [] : ["BETTER_AUTH_URL"]),
        // Every account from before December 2026 signs in with Google.
        ...(resolveAuthMethods(env).includes("google") ? [] : ["GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"]),
    ];
}

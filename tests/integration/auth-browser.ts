import { randomUUID } from "node:crypto";
import { vi } from "vitest";

export const ORIGIN = "http://localhost:3000";
export const password = "correct horse battery";
export const newEmail = () => `${randomUUID()}@example.test`;

/** Sets the login settings, then loads the real login code. Each test file gets its own copy. */
export async function loadAuth(settings: Record<string, string>) {
    Object.assign(process.env, {
        BETTER_AUTH_SECRET: "test-only-secret-that-is-long-enough-0000",
        BETTER_AUTH_URL: ORIGIN,
        GOOGLE_CLIENT_ID: "google-id",
        GOOGLE_CLIENT_SECRET: "google-secret",
        RENDER: "",
        ...settings,
    });
    handler = (await import("@/lib/auth/server")).auth.handler;
}

let handler: (req: Request) => Promise<Response>;
let ip = 0;
// Test files run against one database, so their made-up addresses must not meet in the rate limiter.
const network = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

/** A browser: keeps cookies between requests and has its own address. */
export function browser(address = `${network}.${++ip}`) {
    const jar = new Map<string, string>();
    return {
        jar,
        async go(url: string, body?: object, origin = ORIGIN) {
            const res = await handler(
                new Request(url.startsWith("http") ? url : `${ORIGIN}/api/auth${url}`, {
                    method: body ? "POST" : "GET",
                    headers: {
                        origin,
                        "x-forwarded-for": address,
                        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
                        ...(body ? { "content-type": "application/json" } : {}),
                    },
                    body: body ? JSON.stringify(body) : undefined,
                })
            );
            for (const line of res.headers.getSetCookie()) {
                const [pair] = line.split(";");
                const at = pair.indexOf("=");
                if (/max-age=0/i.test(line)) jar.delete(pair.slice(0, at));
                else jar.set(pair.slice(0, at), pair.slice(at + 1));
            }
            return res;
        },
        async user() {
            return (await (await this.go("/get-session")).json())?.user ?? null;
        },
    };
}

/** Runs the whole Google redirect, with Google's token answer replaced. */
export async function google(
    b: ReturnType<typeof browser>,
    claims: { sub: string; email: string; email_verified: boolean },
    forgotPassword = false
) {
    const start = await (await b.go("/sign-in/social", {
        provider: "google",
        // The same request as components/auth/AuthForm.tsx sends.
        callbackURL: `${ORIGIN}${forgotPassword ? "/password" : "/projects"}`,
        errorCallbackURL: `${ORIGIN}${forgotPassword ? "/forgot-password" : "/sign-in"}`,
        requestSignUp: !forgotPassword,
    })).json();
    const state = new URL(start.url).searchParams.get("state");
    const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const id_token = `${part({ alg: "RS256" })}.${part({ iss: "https://accounts.google.com", aud: "google-id", iat: now, exp: now + 3600, name: "Go", picture: "", ...claims })}.x`;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
        Response.json({ access_token: "a", id_token, token_type: "Bearer", expires_in: 3600, scope: "openid email" })
    );
    const res = await b.go(`/callback/google?code=c&state=${state}`);
    vi.restoreAllMocks();
    return res.headers.get("location") ?? "";
}

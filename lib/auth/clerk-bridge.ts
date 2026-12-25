import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint, createAuthMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { createClerkClient } from "@clerk/nextjs/server";
import { db } from "@/lib/prisma";
import { CLERK_COOKIE } from "@/lib/auth/clerk-cookies";
import { safeReturnPath } from "@/lib/auth/return-path";

/**
 * Temporary: turns a valid Clerk session into a normal one, so people who were signed in
 * before the move stay signed in. It never creates accounts. Set CLERK_BRIDGE=off to stop
 * it, and delete it together with Clerk.
 */
export function isBridgeOn(): boolean {
    return (
        process.env.CLERK_BRIDGE !== "off" &&
        Boolean(process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)
    );
}

async function verifiedClerkId(request: Request): Promise<string | null> {
    const clerk = createClerkClient({
        secretKey: process.env.CLERK_SECRET_KEY,
        publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    });
    const state = await clerk.authenticateRequest(request);
    return state.isSignedIn ? state.toAuth().userId : null;
}

type CookieContext = {
    headers?: Headers;
    setCookie: (name: string, value: string, options: { path: string; maxAge: number }) => unknown;
};

/** Without this, the bridge would sign someone straight back in after they sign out. */
function clearClerkCookies(ctx: CookieContext) {
    for (const pair of (ctx.headers?.get("cookie") ?? "").split(";")) {
        const name = pair.split("=")[0].trim();
        if (CLERK_COOKIE.test(name)) ctx.setCookie(name, "", { path: "/", maxAge: 0 });
    }
}

export const clerkBridge = () =>
    ({
        id: "clerk-bridge",
        endpoints: {
            clerkBridge: createAuthEndpoint("/clerk-bridge", { method: "GET" }, async (ctx) => {
                const next = safeReturnPath(ctx.query?.next, "/");
                const request = ctx.request;
                const clerkId =
                    isBridgeOn() && request
                        ? await verifiedClerkId(request).catch(() => null)
                        : null;
                const row = clerkId
                    ? await db.user.findUnique({ where: { clerkId }, select: { id: true } })
                    : null;
                const user = row ? await ctx.context.internalAdapter.findUserById(row.id) : null;
                clearClerkCookies(ctx);
                if (!user) throw ctx.redirect(`/sign-in?next=${encodeURIComponent(next)}`);
                const session = await ctx.context.internalAdapter.createSession(user.id);
                await setSessionCookie(ctx, { session, user });
                throw ctx.redirect(next);
            }),
        },
        hooks: {
            after: [
                {
                    matcher: (ctx) => ctx.path === "/sign-out",
                    handler: createAuthMiddleware(async (ctx) => {
                        clearClerkCookies(ctx);
                    }),
                },
            ],
        },
    }) satisfies BetterAuthPlugin;

import arcjet, { detectBot, shield } from "@arcjet/next";
import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";


// Global Arcjet client 
// Runs on every request. Looser than the route-level client — allows search
// engines and link previews so the landing page gets indexed and
// Slack/Twitter unfurls work.

const aj = arcjet({
    key: process.env.ARCJET_KEY || "ajkey_placeholder",
    rules: [
        shield({ mode: "LIVE" }),
        detectBot({
            mode: "LIVE",
            allow: ["CATEGORY:SEARCH_ENGINE", "CATEGORY:PREVIEW"],
        }),
    ],
});

let hasWarnedMissingArcjetKey = false;

const CLIENT_IP_HEADERS = ["x-forwarded-for", "x-real-ip", "true-client-ip", "cf-connecting-ip", "x-client-ip"];

/**
 * Render's edge always adds X-Forwarded-For to public traffic. A production request
 * without any client-IP header comes from inside Render's network (startup or
 * health probes); Arcjet cannot fingerprint it and would only log an error.
 */
export function hasClientIp(headers: Headers): boolean {
    return CLIENT_IP_HEADERS.some((name) => Boolean(headers.get(name)?.trim()));
}

export default clerkMiddleware(async (auth, req) => {
    const pathname = req.nextUrl.pathname;

    // Allow health pings, Inngest (signed) calls, and Clerk/Svix webhook deliveries cleanly without bot interception
    if (
        pathname.startsWith("/api/health") ||
        pathname.startsWith("/api/webhooks") ||
        pathname.startsWith("/api/inngest")
    ) {
        return NextResponse.next();
    }

    // Reserve Arcjet's 10k/mo free quota for actual SSR page visits and route-level AI endpoints
    // (/api/gen-ai-code and /api/improve run dedicated Arcjet protection in-route; skip API subresources/prefetches here)
    const isApiRoute = pathname.startsWith("/api/");
    const isPrefetch =
        req.headers.get("next-router-prefetch") === "1" ||
        req.headers.get("purpose") === "prefetch";

    const isInternalProbe = process.env.NODE_ENV === "production" && !hasClientIp(req.headers);

    if (!isApiRoute && !isPrefetch && !isInternalProbe) {
        if (process.env.ARCJET_KEY) {
            try {
                const decision = await aj.protect(req);
                if (decision.isErrored?.()) {
                    console.warn("[Proxy/Arcjet] Arcjet decision errored, failing open:", decision.reason);
                } else if (decision.isDenied()) {
                    return new NextResponse(
                        "<!doctype html><html><body style='background:#09090b;color:#f4f4f5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0'><div style='text-align:center;padding:24px'><h2>Access Denied (403)</h2><p style='color:#a1a1aa'>Request blocked by security policy.</p></div></body></html>",
                        { status: 403, headers: { "content-type": "text/html; charset=utf-8" } }
                    );
                }
            } catch (err) {
                console.warn("[Proxy/Arcjet] Arcjet check failed, failing open:", err);
            }
        } else if (process.env.NODE_ENV === "production" && !hasWarnedMissingArcjetKey) {
            hasWarnedMissingArcjetKey = true;
            console.warn("[Security] ARCJET_KEY is not configured in production; global bot/shield protection is inactive.");
        }
    }

    // Clerk auth guard — redirect unauthenticated users away from /workspace and /projects
    const { userId, redirectToSignIn } = await auth();
    const isProtected = pathname.startsWith("/workspace") || pathname.startsWith("/projects");

    if (!userId && isProtected) {
        return redirectToSignIn();
    }

    return NextResponse.next();
});


export const config = {
    matcher: [
        // Skip Next.js internals and all static files, unless found in search params
        '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
        // Always run for API routes
        '/(api|trpc)(.*)',
        // Always run for Clerk-specific frontend API routes
        '/__clerk/(.*)',
    ],
}
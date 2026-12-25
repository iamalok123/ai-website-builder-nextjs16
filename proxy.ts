import arcjet, { detectBot, shield } from "@arcjet/next";
import { clerkMiddleware } from "@clerk/nextjs/server";
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { mayHaveClerkSession } from "@/lib/auth/clerk-cookies";
import { isBetterAuth } from "@/lib/auth/mode";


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

const isProtected = (pathname: string) => pathname.startsWith("/workspace") || pathname.startsWith("/projects");

function toSignIn(req: NextRequest) {
    const url = new URL("/sign-in", req.url);
    url.searchParams.set("next", `${req.nextUrl.pathname}${req.nextUrl.search}`);
    return NextResponse.redirect(url);
}

/** Bot and attack protection. Returns a response only when the request must stop here. */
async function guardRequest(req: NextRequest): Promise<NextResponse | null> {
    const pathname = req.nextUrl.pathname;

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

    return null;
}

/** Health pings, signed Inngest calls and signed webhooks never carry a user. */
const isMachineRoute = (pathname: string) =>
    ["/api/health", "/api/webhooks", "/api/inngest"].some((prefix) => pathname.startsWith(prefix));

const withClerk = clerkMiddleware(async (auth, req) => {
    if (isMachineRoute(req.nextUrl.pathname)) return NextResponse.next();
    const blocked = await guardRequest(req);
    if (blocked) return blocked;

    const { userId } = await auth();
    if (!userId && isProtected(req.nextUrl.pathname)) return toSignIn(req);
    return NextResponse.next();
});

/** Lets Clerk check an old session, then hands it over to the new system. */
const withClerkBridge = clerkMiddleware(async (auth, req) => {
    const { userId } = await auth();
    const next = `${req.nextUrl.pathname}${req.nextUrl.search}`;
    if (userId) {
        const url = new URL("/api/auth/clerk-bridge", req.url);
        url.searchParams.set("next", next);
        return NextResponse.redirect(url);
    }
    return isProtected(req.nextUrl.pathname) ? toSignIn(req) : NextResponse.next();
});

const bridgeIsOn = () =>
    process.env.CLERK_BRIDGE !== "off" &&
    Boolean(process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

async function withBetterAuth(req: NextRequest, event: NextFetchEvent) {
    const { pathname } = req.nextUrl;
    if (isMachineRoute(pathname)) return NextResponse.next();
    const blocked = await guardRequest(req);
    if (blocked) return blocked;

    // A cookie proves nothing by itself. Pages, actions and routes do the real check.
    if (pathname.startsWith("/api/") || getSessionCookie(req, { cookiePrefix: "zephyre" })) {
        return NextResponse.next();
    }
    const isPageVisit = req.method === "GET" && req.headers.get("next-router-prefetch") !== "1";
    const isAuthPage = /^\/(sign-in|sign-up|forgot-password|reset-password)(\/|$)/.test(pathname);
    if (isPageVisit && !isAuthPage && bridgeIsOn() && mayHaveClerkSession(req.cookies.getAll())) {
        return withClerkBridge(req, event);
    }
    return isProtected(pathname) ? toSignIn(req) : NextResponse.next();
}

export default isBetterAuth ? withBetterAuth : withClerk;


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
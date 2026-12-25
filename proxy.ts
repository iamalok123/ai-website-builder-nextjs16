import arcjet, { detectBot, shield } from "@arcjet/next";
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { looksAutomatedOrHostile, withinPageLimit } from "@/lib/page-guard";


// Global Arcjet client 
// Runs on every request. Looser than the route-level client — allows search
// engines and link previews so the landing page gets indexed and
// Slack/Twitter unfurls work.

// On a developer computer every request comes from 127.0.0.1, so one busy test run would make
// Arcjet lock the developer out of every page. There it only reports what it would have done.
const mode = process.env.NODE_ENV === "development" ? "DRY_RUN" : "LIVE";

const aj = arcjet({
    key: process.env.ARCJET_KEY || "ajkey_placeholder",
    rules: [
        shield({ mode }),
        detectBot({
            mode,
            allow: ["CATEGORY:SEARCH_ENGINE", "CATEGORY:PREVIEW"],
        }),
    ],
});

const refusePage = () =>
    new NextResponse(
        "<!doctype html><html><body style='background:#09090b;color:#f4f4f5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0'><div style='text-align:center;padding:24px'><h2>Access Denied (403)</h2><p style='color:#a1a1aa'>Request blocked by security policy.</p></div></body></html>",
        { status: 403, headers: { "content-type": "text/html; charset=utf-8" } }
    );

let hasWarnedMissingArcjetKey = false;

const errorMessage = (reason: unknown) => (reason as { message?: string } | undefined)?.message ?? "unknown error";

const CLIENT_IP_HEADERS = ["x-forwarded-for", "x-real-ip", "true-client-ip", "cf-connecting-ip", "x-client-ip"];

/**
 * Render's edge always adds X-Forwarded-For to public traffic. A production request
 * without any client-IP header comes from inside Render's network (startup or
 * health probes); Arcjet cannot fingerprint it and would only log an error.
 */
export function hasClientIp(headers: Headers): boolean {
    return CLIENT_IP_HEADERS.some((name) => Boolean(headers.get(name)?.trim()));
}

const isProtected = (pathname: string) => ["/workspace", "/projects", "/password"].some((prefix) => pathname.startsWith(prefix));

function toSignIn(req: NextRequest) {
    const url = new URL("/sign-in", req.url);
    const from = new URL(req.nextUrl);
    from.searchParams.delete("_rsc");
    url.searchParams.set("next", `${from.pathname}${from.search}`);
    return NextResponse.redirect(url);
}

/** Bot and attack protection. Returns a response only when the request must stop here. */
async function guardRequest(req: NextRequest): Promise<NextResponse | null> {
    const pathname = req.nextUrl.pathname;

    // Reserve Arcjet's 10k/mo free quota for actual SSR page visits and route-level AI endpoints
    // (/api/gen-ai-code and /api/improve run dedicated Arcjet protection in-route; skip API subresources/prefetches here)
    const isApiRoute = pathname.startsWith("/api/");
    const isPrefetch = req.method === "GET" && req.headers.has("next-router-prefetch");

    const isInternalProbe = process.env.NODE_ENV === "production" && !hasClientIp(req.headers);

    if (!isApiRoute && !isInternalProbe) {
        const isProduction = process.env.NODE_ENV === "production";
        if (isProduction && !withinPageLimit(req.headers)) {
            return new NextResponse("Too many requests. Please wait a minute.", { status: 429, headers: { "retry-after": "60" } });
        }
        let answered = false;
        // Any client can claim to be prefetching, so those requests still get our own check below.
        if (isPrefetch) {
            // Arcjet's monthly quota is kept for real visits.
        } else if (process.env.ARCJET_KEY) {
            try {
                const decision = await aj.protect(req);
                if (decision.isErrored?.()) {
                    // One line per event. The full object fills the logs without saying more.
                    console.warn("[Proxy/Arcjet] No answer, using our own check:", errorMessage(decision.reason));
                } else {
                    answered = true;
                    if (decision.isDenied()) return refusePage();
                }
            } catch (err) {
                console.warn("[Proxy/Arcjet] Arcjet check failed, using our own check:", errorMessage(err));
            }
        } else if (process.env.NODE_ENV === "production" && !hasWarnedMissingArcjetKey) {
            hasWarnedMissingArcjetKey = true;
            console.warn("[Security] ARCJET_KEY is not configured in production; global bot/shield protection is inactive.");
        }
        if (isProduction && !answered && looksAutomatedOrHostile(req.nextUrl, req.headers)) return refusePage();
    }

    return null;
}

/** Health pings, signed Inngest calls and signed webhooks never carry a user. */
const isMachineRoute = (pathname: string) =>
    ["/api/health", "/api/webhooks", "/api/inngest"].some((prefix) => pathname.startsWith(prefix));

export default async function proxy(req: NextRequest) {
    const { pathname } = req.nextUrl;
    if (isMachineRoute(pathname)) return NextResponse.next();
    const blocked = await guardRequest(req);
    if (blocked) return blocked;

    // A cookie proves nothing by itself. Pages, actions and routes do the real check.
    // An open page that saves something needs to hear "signed out", not get the sign-in page as an answer.
    const isAction = req.method === "POST" && req.headers.has("next-action");
    if (isProtected(pathname) && !isAction && !getSessionCookie(req, { cookiePrefix: "zephyre" })) return toSignIn(req);
    return NextResponse.next();
}


export const config = {
    matcher: [
        // Skip Next.js internals and all static files, unless found in search params
        '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
        // Always run for API routes
        '/(api|trpc)(.*)',
    ],
}
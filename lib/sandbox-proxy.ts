import { NextRequest, NextResponse } from "next/server";
import { getIdentity } from "@/lib/auth/viewer";
import type { Identity } from "@/lib/auth/legacy-ids";
import { verifySandboxOwnership } from "@/lib/e2b";
import {
    extractE2bSandboxIdFromHost,
    isAllowedE2bProxyHost,
} from "@/lib/security";

const VALID_SANDBOX_ID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;

function buildProxyFetchShim(proxyBasePath: string): string {
    const safeBase = JSON.stringify(proxyBasePath);
    return `<script>(function(){var B=${safeBase};function rw(u){if(typeof u==="string"&&u.charAt(0)==="/"&&u.charAt(1)!=="/"&&u.indexOf(B+"/")!==0&&u!==B){return B+u;}return u;}if(typeof window!=="undefined"){var of=window.fetch;if(typeof of==="function"){window.fetch=function(i,n){if(typeof i==="string"){return of.call(this,rw(i),n);}if(typeof Request!=="undefined"&&i instanceof Request){try{var p=new URL(i.url,window.location.href);if(p.origin===window.location.origin){var r=rw(p.pathname);if(r!==p.pathname){return of.call(this,new Request(r+p.search,i),n);}}}catch(_){}}return of.call(this,i,n);};}if(typeof XMLHttpRequest!=="undefined"&&XMLHttpRequest.prototype){var oo=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){var a=Array.prototype.slice.call(arguments);if(typeof u==="string"){a[1]=rw(u);}return oo.apply(this,a);};}}})();</script>`;
}

/**
 * Escapes base path segments for safe negative-lookahead regex construction.
 */
function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Rewrites root-relative asset URLs, CSS url() refs, and JS/TS ESM imports so
 * multi-file Vite and Python apps render properly under `/api/sandbox/proxy/[sandboxId]/`.
 */
export function rewriteProxyResponseBody(
    bodyText: string,
    contentType: string,
    proxyBasePath: string
): string {
    const normalizedBase = proxyBasePath.replace(/\/+$/, "");
    const baseEscaped = escapeRegex(normalizedBase);
    const lowerType = contentType.toLowerCase();

    const rewriteModuleSpecifiers = (code: string) => {
        // Rewrite ESM imports/re-exports (`from "/..."`, `import "/..."`, `import("/...")`, `export ... from "/..."`)
        const lookahead = `/(?!\\/|${baseEscaped.slice(1)}(?:\\/|$))`;
        return code
            .replace(new RegExp(`(\\b(?:from|import)\\s*["'])${lookahead}`, "g"), `$1${normalizedBase}/`)
            .replace(new RegExp(`(\\bimport\\s*\\(\\s*["'])${lookahead}`, "g"), `$1${normalizedBase}/`)
            .replace(new RegExp(`(@import\\s+["'])${lookahead}`, "g"), `$1${normalizedBase}/`);
    };

    const rewriteCssUrls = (css: string) => {
        const lookahead = `/(?!\\/|${baseEscaped.slice(1)}(?:\\/|$))`;
        return css
            .replace(new RegExp(`(url\\(\\s*["']?)${lookahead}`, "gi"), `$1${normalizedBase}/`)
            .replace(new RegExp(`(@import\\s+["'])${lookahead}`, "gi"), `$1${normalizedBase}/`);
    };

    if (lowerType.includes("text/html")) {
        const lookahead = `/(?!\\/|${baseEscaped.slice(1)}(?:\\/|$))`;
        let html = bodyText.replace(
            new RegExp(`(\\b(?:src|href|action|poster)\\s*=\\s*["'])${lookahead}`, "gi"),
            `$1${normalizedBase}/`
        );

        // Rewrite Vite inline module script imports (e.g. `/@react-refresh`, `/src/main.jsx`)
        html = html.replace(
            /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi,
            (_match, openTag: string, inner: string, closeTag: string) => {
                if (!inner.trim()) return `${openTag}${inner}${closeTag}`;
                return `${openTag}${rewriteModuleSpecifiers(inner)}${closeTag}`;
            }
        );

        const shim = buildProxyFetchShim(normalizedBase);
        if (/<head\b[^>]*>/i.test(html)) {
            html = html.replace(/<head\b[^>]*>/i, (headTag) => `${headTag}${shim}`);
        } else {
            html = `${shim}${html}`;
        }
        return html;
    }

    if (
        lowerType.includes("javascript") ||
        lowerType.includes("ecmascript") ||
        lowerType.includes("typescript")
    ) {
        return rewriteModuleSpecifiers(bodyText);
    }

    if (lowerType.includes("text/css")) {
        return rewriteCssUrls(bodyText);
    }

    return bodyText;
}

function shouldRewriteContentType(contentType: string): boolean {
    const lower = contentType.toLowerCase();
    return (
        lower.includes("text/html") ||
        lower.includes("javascript") ||
        lower.includes("ecmascript") ||
        lower.includes("typescript") ||
        lower.includes("text/css")
    );
}

interface ForwardSandboxProxyOptions {
    req: NextRequest;
    targetUrl: URL;
    sandboxId: string | null;
    proxyBasePath?: string;
}

async function authorizeProxyRequest(
    sandboxId: string | null,
    owner: Identity
): Promise<NextResponse | null> {
    if (!sandboxId) {
        return NextResponse.json(
            { error: "Forbidden: missing sandbox identifier" },
            { status: 403 }
        );
    }

    const access = await verifySandboxOwnership(sandboxId, owner);
    if (access === "forbidden") {
        return NextResponse.json(
            { error: "Forbidden: you do not own this sandbox" },
            { status: 403 }
        );
    }
    if (access === "not_found") {
        return NextResponse.json(
            { error: "Sandbox is not running or has expired.", code: "SANDBOX_EXPIRED" },
            { status: 404 }
        );
    }
    return null;
}

export async function forwardSandboxProxyRequest({
    req,
    targetUrl,
    sandboxId,
    proxyBasePath,
}: ForwardSandboxProxyOptions): Promise<NextResponse> {
    const identity = await getIdentity();
    if (!identity) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
        return NextResponse.json(
            { error: "Forbidden: target protocol must be HTTP or HTTPS" },
            { status: 403 }
        );
    }

    if (!isAllowedE2bProxyHost(targetUrl.hostname)) {
        return NextResponse.json(
            { error: "Forbidden: target host is not a valid E2B sandbox domain" },
            { status: 403 }
        );
    }

    const resolvedSandboxId = sandboxId || extractE2bSandboxIdFromHost(targetUrl.hostname);
    const authError = await authorizeProxyRequest(resolvedSandboxId, identity);
    if (authError) {
        return authError;
    }

    try {
        const upstreamHeaders = new Headers();
        const accept = req.headers.get("accept");
        if (accept) upstreamHeaders.set("accept", accept);
        const contentType = req.headers.get("content-type");
        if (contentType) upstreamHeaders.set("content-type", contentType);
        const userAgent = req.headers.get("user-agent");
        if (userAgent) upstreamHeaders.set("user-agent", userAgent);

        const cookieToken = resolvedSandboxId
            ? req.cookies.get(`zephyre_e2b_${resolvedSandboxId}`)?.value || ""
            : "";
        if (cookieToken) {
            upstreamHeaders.set("e2b-traffic-access-token", cookieToken);
        }

        const hasBody =
            req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS";
        const bodyBuffer = hasBody ? await req.arrayBuffer() : undefined;

        const upstreamRes = await fetch(targetUrl.toString(), {
            method: req.method,
            headers: upstreamHeaders,
            body: bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
            cache: "no-store",
            redirect: "manual",
        });

        // Prevent SSRF via upstream 3xx redirects pointing outside allowed E2B domains
        let rewrittenLocation: string | null = null;
        if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
            const location = upstreamRes.headers.get("location");
            if (location) {
                try {
                    const redirectUrl = new URL(location, targetUrl);
                    if (
                        (redirectUrl.protocol !== "http:" && redirectUrl.protocol !== "https:") ||
                        !isAllowedE2bProxyHost(redirectUrl.hostname)
                    ) {
                        return NextResponse.json(
                            { error: "Forbidden: blocked redirect outside E2B sandbox domains" },
                            { status: 403 }
                        );
                    }
                    if (proxyBasePath && redirectUrl.origin === targetUrl.origin) {
                        rewrittenLocation = `${proxyBasePath.replace(/\/+$/, "")}${redirectUrl.pathname}${redirectUrl.search}`;
                    }
                } catch {
                    return NextResponse.json({ error: "Invalid upstream redirect URL" }, { status: 400 });
                }
            }
        }

        const responseHeaders = new Headers();
        upstreamRes.headers.forEach((value, key) => {
            const lowerKey = key.toLowerCase();
            if (
                lowerKey === "x-frame-options" ||
                lowerKey === "content-security-policy" ||
                lowerKey === "content-length" ||
                lowerKey === "content-encoding" ||
                lowerKey === "transfer-encoding"
            ) {
                return;
            }
            responseHeaders.set(key, value);
        });

        if (rewrittenLocation) {
            responseHeaders.set("location", rewrittenLocation);
        }

        responseHeaders.set("Access-Control-Allow-Origin", "*");
        if (req.method === "OPTIONS") {
            responseHeaders.set(
                "Access-Control-Allow-Methods",
                "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS"
            );
            responseHeaders.set(
                "Access-Control-Allow-Headers",
                "Content-Type, Authorization, e2b-traffic-access-token"
            );
        }

        const upstreamType = upstreamRes.headers.get("content-type") || "";
        if (proxyBasePath && req.method !== "HEAD" && shouldRewriteContentType(upstreamType)) {
            const rawText = await upstreamRes.text();
            const rewrittenBody = rewriteProxyResponseBody(rawText, upstreamType, proxyBasePath);
            return new NextResponse(rewrittenBody, {
                status: upstreamRes.status,
                statusText: upstreamRes.statusText,
                headers: responseHeaders,
            });
        }

        return new NextResponse(upstreamRes.body, {
            status: upstreamRes.status,
            statusText: upstreamRes.statusText,
            headers: responseHeaders,
        });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Proxy request failed";
        return NextResponse.json(
            { error: `Failed to reach E2B sandbox upstream: ${message}` },
            { status: 502 }
        );
    }
}

export function resolvePathProxyTarget(
    req: NextRequest,
    sandboxId: string,
    pathSegments?: string[]
): { targetUrl?: URL; errorResponse?: NextResponse } {
    if (!VALID_SANDBOX_ID_REGEX.test(sandboxId)) {
        return {
            errorResponse: NextResponse.json(
                { error: "Invalid sandbox identifier" },
                { status: 400 }
            ),
        };
    }

    const cookieOrigin = req.cookies.get(`zephyre_e2b_host_${sandboxId}`)?.value;
    let baseOrigin = `https://3000-${sandboxId}.e2b.app`;
    if (cookieOrigin) {
        try {
            const parsedOrigin = new URL(cookieOrigin);
            if (
                (parsedOrigin.protocol === "https:" || parsedOrigin.protocol === "http:") &&
                isAllowedE2bProxyHost(parsedOrigin.hostname)
            ) {
                baseOrigin = parsedOrigin.origin;
            }
        } catch {
            // Fall back to canonical E2B host format
        }
    }

    const segments = pathSegments ?? [];
    for (const seg of segments) {
        if (seg === "." || seg === ".." || seg.includes("\0") || seg.includes("\\")) {
            return {
                errorResponse: NextResponse.json(
                    { error: "Invalid sandbox proxy path" },
                    { status: 400 }
                ),
            };
        }
    }

    const joinedPath = segments.join("/");
    const reqUrl = new URL(req.url);
    const targetUrl = new URL(`/${joinedPath}${reqUrl.search}`, baseOrigin);
    return { targetUrl };
}

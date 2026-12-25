/** Allows only paths on this site, so a link can never send someone elsewhere after sign-in. */
export function safeReturnPath(value: unknown, fallback = "/"): string {
    if (typeof value !== "string" || value.length > 2048) return fallback;
    if (!value.startsWith("/") || /[\\\u0000-\u001f]/.test(value)) return fallback;
    try {
        const base = "http://site.invalid";
        const url = new URL(value, base);
        if (url.origin !== base || url.pathname.startsWith("//")) return fallback;
        // Auth pages and endpoints would loop.
        if (/^\/(api|sign-in|sign-up|forgot-password|reset-password)(\/|$)/.test(url.pathname)) return fallback;
        return `${url.pathname}${url.search}${url.hash}`;
    } catch {
        return fallback;
    }
}

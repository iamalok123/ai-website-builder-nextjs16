import { allowRequest } from "@/lib/rate-limit";

/** Far above what people do, even many behind one office or mobile network. */
const PAGE_LIMIT = [{ max: 600, windowMs: 60_000 }];

const SCRIPT_CLIENTS =
    /^(?:node|undici|axios|okhttp|java|ruby|perl|php)\b|curl|wget|python|scrapy|go-http-client|libwww|httpclient|node-fetch|headless|phantomjs|selenium|puppeteer|playwright|sqlmap|nikto|nmap|masscan|zgrab|nuclei|dirbuster|gobuster/i;
const SEARCH_AND_PREVIEW =
    /googlebot|google-inspectiontool|bingbot|duckduckbot|applebot|yandexbot|baiduspider|slackbot|twitterbot|facebookexternalhit|linkedinbot|discordbot|whatsapp|telegrambot/i;
/** Files and tools this site doesn't have. Only scanners ask for them. */
const SCANNER_PATH = /\.\.[\\/]|\/etc\/passwd|\/(?:\.env|\.git|wp-admin|wp-login|phpmyadmin|xmlrpc)/i;

/** On Render only its own network can set this header, so a visitor can't pretend to be someone else. */
export function visitorAddress(headers: Headers): string {
    const value = process.env.RENDER ? headers.get("cf-connecting-ip") : headers.get("x-forwarded-for")?.split(",")[0];
    return value?.trim() || "unknown";
}

export function withinPageLimit(headers: Headers): boolean {
    const address = visitorAddress(headers);
    return address === "unknown" || allowRequest(`page:${address}`, PAGE_LIMIT);
}

/** The check for when Arcjet has no answer. Simpler than Arcjet, but it never waits for anyone. */
export function looksAutomatedOrHostile(url: URL, headers: Headers): boolean {
    const agent = headers.get("user-agent")?.trim() ?? "";
    if (!agent || (SCRIPT_CLIENTS.test(agent) && !SEARCH_AND_PREVIEW.test(agent))) return true;

    // The part after "?" is left alone: it can hold what someone typed, such as a prompt about <script> tags.
    let path = url.pathname;
    try {
        path = decodeURIComponent(path);
    } catch {
        // A broken escape is checked as it was sent.
    }
    return SCANNER_PATH.test(path);
}

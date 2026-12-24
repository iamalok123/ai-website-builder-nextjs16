import { isSafeExternalUrl } from "@/lib/security";

export const TAVILY_API_BASE_URL = "https://api.tavily.com";

export type TavilySearchDepth = "ultra-fast" | "fast" | "basic" | "advanced";
export type TavilyTopic = "general" | "news" | "finance";

export interface TavilySearchResult {
    title: string;
    url: string;
    content: string;
    score?: number;
    rawContent?: string | null;
    publishedDate?: string | null;
    favicon?: string | null;
}

export interface TavilySearchResponse {
    query: string;
    answer: string | null;
    results: TavilySearchResult[];
    responseTime?: string;
    creditsUsed?: number;
}

export interface TavilyExtractResult {
    url: string;
    rawContent: string;
    images?: string[];
    favicon?: string | null;
}

export interface TavilyExtractResponse {
    results: TavilyExtractResult[];
    failedResults: Array<{ url: string; error: string }>;
    responseTime?: string;
    creditsUsed?: number;
}

export interface TavilySourceItem {
    title: string;
    url: string;
    snippet?: string;
    favicon?: string;
}

export function isTavilyConfigured(): boolean {
    return Boolean(process.env.TAVILY_API_KEY?.trim());
}

/**
 * Returns the configured Tavily API key or throws an explicit configuration error
 * (no fallback search provider is used).
 */
export function requireTavilyApiKey(): string {
    const key = process.env.TAVILY_API_KEY?.trim();
    if (!key) {
        throw new Error(
            "TAVILY_API_KEY is not configured. Add TAVILY_API_KEY to your environment variables."
        );
    }
    return key;
}

function safeHostnameTitle(rawUrl: string): string {
    try {
        return new URL(rawUrl).hostname.replace(/^www\./, "");
    } catch {
        return rawUrl;
    }
}

/**
 * Calls Tavily's official `POST /search` endpoint with Bearer auth.
 */
/** Small in-memory cache (per server process) so repeated prompts don't re-pay for the same research. */
const RESEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const RESEARCH_CACHE_MAX = 200;
const researchCache = new Map<string, { expiresAt: number; value: unknown }>();

function cacheGet<T>(key: string): T | undefined {
    const hit = researchCache.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt < Date.now()) {
        researchCache.delete(key);
        return undefined;
    }
    // Refresh recency for LRU eviction
    researchCache.delete(key);
    researchCache.set(key, hit);
    return hit.value as T;
}

function cacheSet(key: string, value: unknown): void {
    researchCache.set(key, { expiresAt: Date.now() + RESEARCH_CACHE_TTL_MS, value });
    while (researchCache.size > RESEARCH_CACHE_MAX) {
        const oldest = researchCache.keys().next().value;
        if (oldest === undefined) break;
        researchCache.delete(oldest);
    }
}

/** Visible for tests. */
export function clearTavilyCache(): void {
    researchCache.clear();
}

const BUILD_PREAMBLE =
    /^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:build|create|make|design|generate|develop|code|write|i\s+(?:want|need)|give\s+me)\b[^.]*?\b(?:website|web\s*site|web\s*app|app|application|landing\s*page|page|site|dashboard|portal|platform|store|shop|clone|tool)\s+(?:for|about|of|that|which|to|on)\s+/i;

/**
 * Turns a build request into 1-2 focused search queries without an LLM call:
 * "Build a landing page for a boutique florist in Lisbon with an order form"
 * → ["boutique florist in Lisbon", "boutique florist in Lisbon website design examples"].
 */
export function planResearchQueries(prompt: string, max = 2): string[] {
    let topic = prompt.replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
    topic = topic.replace(BUILD_PREAMBLE, "");
    topic = topic.replace(/^(?:a|an|the|my|our)\s+/i, "");
    // Feature lists after "with ..." describe the UI, not the subject to research.
    const subject = topic.split(/\s+(?:with|including|that has|which has|featuring|where)\s+/i)[0].replace(/[.!?]+$/, "").trim();
    const queries: string[] = [];
    const core = (subject.length >= 3 ? subject : topic).slice(0, 160);
    if (core) queries.push(core);
    if (core && max > 1) queries.push(`${core} website design examples`);
    return Array.from(new Set(queries)).slice(0, max);
}

const INSTRUCTION_LIKE =
    /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|prompts|messages)|\b(?:system\s+prompt|developer\s+message)\b|\byou\s+are\s+(?:now\s+)?(?:a|an|the)\s+(?:ai|assistant|chatbot|language\s+model)\b|<\/?(?:system|instructions?|file|edit|delete|deps|summary|title)\b[^>]*>/gi;

/** Removes text in web content that tries to address or instruct the model. */
export function sanitizeWebEvidence(text: string): string {
    return text.replace(INSTRUCTION_LIKE, "[removed]");
}

export async function searchWithTavily(options: {
    query: string;
    searchDepth?: TavilySearchDepth;
    topic?: TavilyTopic;
    maxResults?: number;
    includeAnswer?: boolean;
    includeRawContent?: boolean;
    signal?: AbortSignal;
}): Promise<TavilySearchResponse> {
    const apiKey = requireTavilyApiKey();
    const cleanQuery = options.query.trim().slice(0, 1500);
    if (!cleanQuery) {
        throw new Error("Tavily search query cannot be empty.");
    }

    const timeoutSignal = AbortSignal.timeout(20_000);
    const signal = options.signal
        ? AbortSignal.any([options.signal, timeoutSignal])
        : timeoutSignal;

    const response = await fetch(`${TAVILY_API_BASE_URL}/search`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        },
        signal,
        body: JSON.stringify({
            query: cleanQuery,
            search_depth: options.searchDepth ?? "basic",
            topic: options.topic ?? "general",
            max_results: Math.max(1, Math.min(options.maxResults ?? 5, 10)),
            include_answer: options.includeAnswer ?? true,
            include_raw_content: options.includeRawContent ?? false,
        }),
    });

    if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        const detail =
            (errPayload &&
                typeof errPayload === "object" &&
                "detail" in errPayload &&
                typeof errPayload.detail === "string" &&
                errPayload.detail) ||
            (errPayload &&
                typeof errPayload === "object" &&
                "error" in errPayload &&
                typeof errPayload.error === "string" &&
                errPayload.error) ||
            `Tavily search failed (${response.status})`;
        const err = new Error(detail) as Error & { status?: number };
        err.status = response.status;
        throw err;
    }

    const raw = (await response.json()) as {
        query?: string;
        answer?: string | null;
        results?: Array<{
            title?: string;
            url?: string;
            content?: string;
            score?: number;
            raw_content?: string | null;
            published_date?: string | null;
            favicon?: string | null;
        }>;
        response_time?: string;
        usage?: { credits?: number };
    };

    const sanitizedResults: TavilySearchResult[] = [];
    for (const item of raw.results ?? []) {
        if (typeof item?.url !== "string" || !isSafeExternalUrl(item.url, false)) {
            continue;
        }
        sanitizedResults.push({
            title: item.title?.trim() || safeHostnameTitle(item.url),
            url: item.url,
            content: typeof item.content === "string" ? item.content.trim() : "",
            score: typeof item.score === "number" ? item.score : undefined,
            rawContent: typeof item.raw_content === "string" ? item.raw_content : null,
            publishedDate: typeof item.published_date === "string" ? item.published_date : null,
            favicon:
                typeof item.favicon === "string" && isSafeExternalUrl(item.favicon, false)
                    ? item.favicon
                    : null,
        });
    }

    return {
        query: raw.query || cleanQuery,
        answer: typeof raw.answer === "string" && raw.answer.trim() ? raw.answer.trim() : null,
        results: sanitizedResults,
        responseTime: raw.response_time,
        creditsUsed: raw.usage?.credits,
    };
}

/**
 * Calls Tavily's official `POST /extract` endpoint for clean markdown extraction
 * on SSRF-validated public URLs (up to 20 URLs per request).
 */
export async function extractWithTavily(options: {
    urls: string[];
    query?: string;
    extractDepth?: "basic" | "advanced";
    signal?: AbortSignal;
}): Promise<TavilyExtractResponse> {
    const apiKey = requireTavilyApiKey();
    const safeUrls = Array.from(
        new Set(options.urls.map((u) => u.trim()).filter((u) => isSafeExternalUrl(u, false)))
    ).slice(0, 20);

    if (safeUrls.length === 0) {
        return { results: [], failedResults: [] };
    }

    const timeoutSignal = AbortSignal.timeout(25_000);
    const signal = options.signal
        ? AbortSignal.any([options.signal, timeoutSignal])
        : timeoutSignal;

    const response = await fetch(`${TAVILY_API_BASE_URL}/extract`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        },
        signal,
        body: JSON.stringify({
            urls: safeUrls,
            extract_depth: options.extractDepth ?? "basic",
            format: "markdown",
            include_favicon: true,
            ...(options.query?.trim()
                ? { query: options.query.trim().slice(0, 1000), chunks_per_source: 3 }
                : {}),
        }),
    });

    if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        const detail =
            (errPayload &&
                typeof errPayload === "object" &&
                "detail" in errPayload &&
                typeof errPayload.detail === "string" &&
                errPayload.detail) ||
            `Tavily extract failed (${response.status})`;
        const err = new Error(detail) as Error & { status?: number };
        err.status = response.status;
        throw err;
    }

    const raw = (await response.json()) as {
        results?: Array<{
            url?: string;
            raw_content?: string;
            images?: string[];
            favicon?: string | null;
        }>;
        failed_results?: Array<{ url?: string; error?: string }>;
        response_time?: string;
        usage?: { credits?: number };
    };

    const results: TavilyExtractResult[] = [];
    for (const entry of raw.results ?? []) {
        if (typeof entry?.url !== "string" || !isSafeExternalUrl(entry.url, false)) {
            continue;
        }
        results.push({
            url: entry.url,
            rawContent: typeof entry.raw_content === "string" ? entry.raw_content : "",
            images: Array.isArray(entry.images) ? entry.images : undefined,
            favicon:
                typeof entry.favicon === "string" && isSafeExternalUrl(entry.favicon, false)
                    ? entry.favicon
                    : null,
        });
    }

    const failedResults = (raw.failed_results ?? [])
        .filter((f): f is { url: string; error: string } => typeof f?.url === "string")
        .map((f) => ({ url: f.url, error: String(f.error || "Extraction failed") }));

    return {
        results,
        failedResults,
        responseTime: raw.response_time,
        creditsUsed: raw.usage?.credits,
    };
}

export const extractUrlsWithTavily = extractWithTavily;

/**
 * Executes Tavily search + optional URL extraction in parallel, producing deduplicated sources
 * and compact markdown evidence suitable for grounding Gemini builds & research briefs.
 */
export async function runTavilyResearchBundle(options: {
    queries: string[];
    urls?: string[];
    depth?: "standard" | "max";
    intentQuery?: string;
    signal?: AbortSignal;
}): Promise<{
    sources: TavilySourceItem[];
    answers: string[];
    evidenceContext: string;
    executedQueries: string[];
    extractedUrls: string[];
}> {
    const depth = options.depth ?? "standard";
    const cleanQueries = Array.from(
        new Set(options.queries.map((q) => q.trim()).filter((q) => q.length >= 2))
    ).slice(0, depth === "max" ? 4 : 3);
    const cleanUrls = Array.from(
        new Set((options.urls ?? []).map((u) => u.trim()).filter((u) => isSafeExternalUrl(u, false)))
    ).slice(0, 6);

    if (cleanQueries.length === 0 && cleanUrls.length === 0) {
        return {
            sources: [],
            answers: [],
            evidenceContext: "",
            executedQueries: [],
            extractedUrls: [],
        };
    }

    const cachedSearch = async (query: string): Promise<TavilySearchResponse> => {
        const key = `search:${depth}:${query.toLowerCase()}`;
        const hit = cacheGet<TavilySearchResponse>(key);
        if (hit) return hit;
        const res = await searchWithTavily({
            query,
            searchDepth: depth === "max" ? "advanced" : "basic",
            maxResults: depth === "max" ? 6 : 4,
            includeAnswer: true,
            includeRawContent: depth === "max",
            signal: options.signal,
        });
        cacheSet(key, res);
        return res;
    };
    const cachedExtract = async (): Promise<TavilyExtractResponse> => {
        if (cleanUrls.length === 0) return { results: [], failedResults: [] };
        const key = `extract:${depth}:${[...cleanUrls].sort().join("|")}:${options.intentQuery ?? ""}`;
        const hit = cacheGet<TavilyExtractResponse>(key);
        if (hit) return hit;
        const res = await extractWithTavily({
            urls: cleanUrls,
            extractDepth: depth === "max" ? "advanced" : "basic",
            query: options.intentQuery,
            signal: options.signal,
        });
        cacheSet(key, res);
        return res;
    };

    // One failing request (rate limit, timeout) must not throw away the others.
    const settled = await Promise.allSettled([...cleanQueries.map(cachedSearch), cachedExtract()]);
    const searchResponses: TavilySearchResponse[] = [];
    let extractResponse: TavilyExtractResponse = { results: [], failedResults: [] };
    const failures: unknown[] = [];
    settled.forEach((result, idx) => {
        if (result.status === "rejected") {
            failures.push(result.reason);
            return;
        }
        if (idx < cleanQueries.length) searchResponses.push(result.value as TavilySearchResponse);
        else extractResponse = result.value as TavilyExtractResponse;
    });
    const expectedCalls = cleanQueries.length + (cleanUrls.length > 0 ? 1 : 0);
    if (failures.length > 0 && failures.length >= expectedCalls) {
        throw failures[0] instanceof Error ? failures[0] : new Error(String(failures[0]));
    }
    if (failures.length > 0) {
        console.warn(`[tavily] ${failures.length} of ${expectedCalls} research request(s) failed; using the rest.`);
    }

    const sourceMap = new Map<string, TavilySourceItem>();
    const answers: string[] = [];
    const contextSections: string[] = [];

    for (const sr of searchResponses) {
        if (sr.answer) {
            answers.push(sr.answer);
            contextSections.push(`### Search Query: "${sr.query}"\nSummary: ${sr.answer}`);
        } else {
            contextSections.push(`### Search Query: "${sr.query}"`);
        }

        for (const item of sr.results) {
            const excerpt = (item.rawContent || item.content || "").slice(
                0,
                depth === "max" ? 2400 : 1000
            );
            if (!sourceMap.has(item.url)) {
                sourceMap.set(item.url, {
                    title: item.title,
                    url: item.url,
                    snippet: excerpt.slice(0, 260),
                    favicon: item.favicon ?? undefined,
                });
            }
            if (excerpt) {
                contextSections.push(
                    `- **${item.title}** (${item.url})\n  ${excerpt.replace(/\s+/g, " ").trim()}`
                );
            }
        }
    }

    const extractedUrls: string[] = [];
    if (extractResponse.results.length > 0) {
        contextSections.push("### Extracted URL Contents");
        for (const ext of extractResponse.results) {
            extractedUrls.push(ext.url);
            const title = safeHostnameTitle(ext.url);
            const snippet = ext.rawContent.slice(0, depth === "max" ? 3200 : 1600);
            if (!sourceMap.has(ext.url)) {
                sourceMap.set(ext.url, {
                    title,
                    url: ext.url,
                    snippet: snippet.slice(0, 260),
                    favicon: ext.favicon ?? undefined,
                });
            }
            if (snippet.trim()) {
                contextSections.push(
                    `- **${ext.url}**\n  ${snippet.replace(/\s+/g, " ").trim()}`
                );
            }
        }
    }

    return {
        sources: Array.from(sourceMap.values()),
        answers,
        evidenceContext: sanitizeWebEvidence(contextSections.join("\n")).slice(0, 24_000),
        executedQueries: searchResponses.map((s) => s.query),
        extractedUrls,
    };
}

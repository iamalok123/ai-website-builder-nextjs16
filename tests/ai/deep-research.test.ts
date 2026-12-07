import { describe, it, expect, vi, afterEach } from "vitest";
import {
    appendVerifiedSourcesSection,
    buildResearchSynthesisPrompt,
} from "@/lib/deep-research";
import {
    extractWithTavily,
    isTavilyConfigured,
    runTavilyResearchBundle,
    searchWithTavily,
} from "@/lib/tavily";

describe("Tavily Web Research & Synthesis Helpers", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        delete process.env.TAVILY_API_KEY;
    });

    it("requires TAVILY_API_KEY without fallback and filters SSRF-unsafe URLs", async () => {
        delete process.env.TAVILY_API_KEY;
        expect(isTavilyConfigured()).toBe(false);
        await expect(searchWithTavily({ query: "linear app ui" })).rejects.toThrow(
            "TAVILY_API_KEY is not configured"
        );

        process.env.TAVILY_API_KEY = "tvly-test-key";
        expect(isTavilyConfigured()).toBe(true);

        const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    query: "linear app ui",
                    answer: "Linear uses monochrome surfaces with crisp 1px borders.",
                    results: [
                        {
                            title: "Linear Design",
                            url: "https://linear.app/features",
                            content: "Clean keyboard-first UI.",
                            favicon: "https://linear.app/favicon.ico",
                        },
                        {
                            title: "Internal SSRF",
                            url: "http://127.0.0.1:8080/admin",
                            content: "Blocked",
                        },
                    ],
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            )
        );

        const res = await searchWithTavily({
            query: "linear app ui",
            searchDepth: "basic",
        });

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(res.answer).toContain("monochrome surfaces");
        expect(res.results).toHaveLength(1);
        expect(res.results[0].url).toBe("https://linear.app/features");
    });

    it("extracts markdown content via Tavily /extract and runs parallel search+extract bundles", async () => {
        process.env.TAVILY_API_KEY = "tvly-test-key";
        const fetchSpy = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        query: "ai observability",
                        answer: "Trace trees and token timelines.",
                        results: [
                            {
                                title: "Langfuse Docs",
                                url: "https://langfuse.com/docs",
                                content: "Open source LLM observability.",
                            },
                        ],
                    }),
                    { status: 200 }
                )
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        results: [
                            {
                                url: "https://stripe.com/docs",
                                raw_content: "# Stripe API Reference\nClean 3-column layout.",
                                favicon: "https://stripe.com/favicon.ico",
                            },
                        ],
                        failed_results: [],
                    }),
                    { status: 200 }
                )
            );

        const bundle = await runTavilyResearchBundle({
            queries: ["ai observability"],
            urls: ["https://stripe.com/docs", "http://127.0.0.1:3000/secret"],
            depth: "standard",
        });

        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(bundle.sources.map((s) => s.url)).toEqual([
            "https://langfuse.com/docs",
            "https://stripe.com/docs",
        ]);
        expect(bundle.extractedUrls).toEqual(["https://stripe.com/docs"]);
        expect(bundle.evidenceContext).toContain("Stripe API Reference");

        const emptyExtract = await extractWithTavily({
            urls: ["http://127.0.0.1:8080/internal"],
        });
        expect(emptyExtract.results).toEqual([]);
    });

    it("constructs grounded synthesis prompts and appends missing verified sources", () => {
        const prompt = buildResearchSynthesisPrompt({
            topic: "Build an AI observability platform",
            workspaceContext: {
                title: "TracePulse",
                stack: "react-vite",
                filePaths: ["/src/App.jsx"],
            },
            searchResponses: [
                {
                    query: "ai observability",
                    answer: "Trace trees",
                    results: [
                        {
                            title: "Langfuse",
                            url: "https://langfuse.com",
                            content: "LLM tracing",
                        },
                    ],
                },
            ],
        });

        expect(prompt).toContain("TracePulse");
        expect(prompt).toContain("VERIFIED TAVILY WEB SEARCH RESULTS");

        const withSources = appendVerifiedSourcesSection("Summary findings.", [
            { title: "Langfuse", url: "https://langfuse.com" },
        ]);
        expect(withSources).toContain("### Verified Sources");
        expect(withSources).toContain("[Langfuse](https://langfuse.com)");
    });
});

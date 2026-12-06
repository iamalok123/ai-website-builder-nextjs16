import { describe, it, expect, vi, afterEach } from "vitest";
import {
    buildDeepResearchAgentConfig,
    buildDeepResearchInput,
    buildDeepResearchPrompt,
    extractDeepResearchState,
    resolveDeepResearchAgents,
    STANDARD_DEEP_RESEARCH_AGENT,
    MAX_DEEP_RESEARCH_AGENT,
} from "@/lib/deep-research";

describe("Deep Research Agent Helpers", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        delete process.env.GEMINI_DEEP_RESEARCH_AGENT;
        delete process.env.GEMINI_DEEP_RESEARCH_MAX_AGENT;
    });

    it("resolves Standard and Max Deep Research agent fallback chains cleanly", () => {
        expect(resolveDeepResearchAgents("standard")).toEqual([STANDARD_DEEP_RESEARCH_AGENT]);
        expect(resolveDeepResearchAgents("max")).toEqual([
            MAX_DEEP_RESEARCH_AGENT,
            STANDARD_DEEP_RESEARCH_AGENT,
        ]);

        process.env.GEMINI_DEEP_RESEARCH_MAX_AGENT = STANDARD_DEEP_RESEARCH_AGENT;
        expect(resolveDeepResearchAgents("max")).toEqual([STANDARD_DEEP_RESEARCH_AGENT]);
    });

    it("builds official Deep Research agent_config with thinking summaries, visualization, and optional planning", () => {
        expect(buildDeepResearchAgentConfig()).toEqual({
            type: "deep-research",
            thinking_summaries: "auto",
            visualization: "auto",
        });

        expect(buildDeepResearchAgentConfig({ collaborativePlanning: true })).toEqual({
            type: "deep-research",
            thinking_summaries: "auto",
            visualization: "auto",
            collaborative_planning: true,
        });
    });

    it("constructs grounded prompts for initial, collaborative planning, and follow-up turns", () => {
        const initial = buildDeepResearchPrompt({
            topic: "Build an AI observability platform like https://linear.app",
            safeUrls: ["https://linear.app"],
            workspaceContext: {
                title: "TracePulse",
                stack: "react-vite",
                filePaths: ["/src/App.jsx", "/src/components/MetricsChart.jsx"],
            },
        });
        expect(initial).toContain("https://linear.app");
        expect(initial).toContain("TracePulse");
        expect(initial).toContain("explicitly state that it is unavailable");

        const plan = buildDeepResearchPrompt({
            topic: "SaaS billing analytics",
            collaborativePlanning: true,
        });
        expect(plan).toContain("Research Plan");

        const followUp = buildDeepResearchPrompt({
            topic: "Focus on enterprise SOC2 tiers",
            previousInteractionId: "int_prev_1",
        });
        expect(followUp).toContain("Continue and refine the prior research session");
    });

    it("hydrates multimodal image/PDF inputs under SSRF & 12 MB RAM bounds", async () => {
        const fetchSpy = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(
                new Response(Buffer.from("png-bytes"), {
                    status: 200,
                    headers: { "content-type": "image/png" },
                })
            );

        const result = await buildDeepResearchInput("Analyze competitor UI", [
            {
                name: "mockup.png",
                type: "image/png",
                url: "https://cdn.example.com/mockup.png",
            },
            {
                name: "secret.png",
                type: "image/png",
                url: "http://127.0.0.1:8080/internal.png",
            },
            {
                name: "schema.sql",
                type: "text/plain",
                content: "CREATE TABLE plans (id TEXT);",
            },
        ]);

        expect(Array.isArray(result)).toBe(true);
        const blocks = result as Array<{ type: string; mime_type?: string; text?: string }>;
        expect(blocks.filter((b) => b.type === "image")).toHaveLength(1);
        expect(blocks[blocks.length - 1]?.type).toBe("text");
        expect(blocks[blocks.length - 1]?.text).toContain("CREATE TABLE plans");
        expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it("extracts live thoughts, search queries, URLs, citations, visualizations, and usage from steps", () => {
        const state = extractDeepResearchState({
            id: "int_123",
            status: "completed",
            steps: [
                {
                    type: "thought",
                    summary: [{ type: "text", text: "Comparing Stripe Billing and Lago pricing models" }],
                },
                {
                    type: "google_search_call",
                    arguments: { queries: ["Stripe billing pricing 2026", "Lago open source pricing"] },
                },
                {
                    type: "url_context_call",
                    arguments: {
                        urls: [
                            "https://stripe.com/pricing",
                            "http://169.254.169.254/latest/meta-data",
                        ],
                    },
                },
                {
                    type: "model_output",
                    content: [
                        { type: "image", data: "abc", mime_type: "image/png" },
                        {
                            type: "text",
                            text: "## Market Benchmarks\nUsage-based metering leads SaaS monetization.",
                            annotations: [
                                {
                                    type: "url_citation",
                                    title: "Stripe Pricing",
                                    url: "https://stripe.com/pricing",
                                },
                                {
                                    type: "url_citation",
                                    title: "Internal",
                                    url: "http://127.0.0.1/secret",
                                },
                            ],
                        },
                    ],
                },
            ],
            usage: {
                total_input_tokens: 1200,
                total_output_tokens: 800,
                total_thought_tokens: 450,
                total_tokens: 2450,
            },
        });

        expect(state.progress.latestThought).toBe("Comparing Stripe Billing and Lago pricing models");
        expect(state.progress.searchQueries).toEqual([
            "Stripe billing pricing 2026",
            "Lago open source pricing",
        ]);
        expect(state.progress.fetchedUrls).toEqual(["https://stripe.com/pricing"]);
        expect(state.sources).toEqual([
            { title: "Stripe Pricing", url: "https://stripe.com/pricing" },
        ]);
        expect(state.visualizationsCount).toBe(1);
        expect(state.usage?.totalTokens).toBe(2450);
        expect(state.brief).toContain("Usage-based metering leads SaaS monetization.");
        expect(state.brief).toContain("### Verified Sources");
        expect(state.brief).toContain("[Stripe Pricing](https://stripe.com/pricing)");
    });
});

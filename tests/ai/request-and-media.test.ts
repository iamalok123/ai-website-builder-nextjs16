import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import {
    GenAiCodeRequestSchema,
    ImproveRequestSchema,
    ResearchRequestSchema,
    extractSafePromptUrls,
    parseJsonBodyWithSchema,
} from "@/lib/ai-request-schema";
import {
    clearMediaHealthCache,
    healBrokenUnsplashUrls,
} from "@/lib/media-resolver";

describe("AI Request Boundary Validation & Media Link Resolver", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        clearMediaHealthCache();
    });

    it("enforces Zod schemas and byte limits across generation, improve, and research endpoints", async () => {
        const oversizedReq = new NextRequest("http://localhost/api/gen-ai-code", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "content-length": String(25 * 1024 * 1024),
            },
            body: JSON.stringify({}),
        });
        const tooBig = await parseJsonBodyWithSchema(oversizedReq, GenAiCodeRequestSchema);
        expect(tooBig.ok).toBe(false);
        if (!tooBig.ok) {
            expect(tooBig.response.status).toBe(413);
        }

        const missingMsgReq = new NextRequest("http://localhost/api/gen-ai-code", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: "u_1", messages: [] }),
        });
        const missingRes = await parseJsonBodyWithSchema(missingMsgReq, GenAiCodeRequestSchema);
        expect(missingRes.ok).toBe(false);
        if (!missingRes.ok) {
            expect(missingRes.response.status).toBe(400);
        }

        const validImprove = ImproveRequestSchema.safeParse({
            userId: "u_1",
            workspaceId: "ws_1",
            userRequest: "Add dark mode toggle",
            useWebSearch: true,
        });
        expect(validImprove.success).toBe(true);

        const shortResearch = ResearchRequestSchema.safeParse({
            userId: "u_1",
            topic: "ab",
        });
        expect(shortResearch.success).toBe(false);
    });

    it("extracts only SSRF-safe non-storage public URLs from prompts", () => {
        const urls = extractSafePromptUrls(
            "Clone https://linear.app/features and inspect http://169.254.169.254/latest/meta-data, http://127.0.0.1:3000/secret, https://yzlvsdhhsgpkjzlczqma.supabase.co/storage/v1/object/public/workspace-images/a/b.png, and https://stripe.com/pricing."
        );
        expect(urls).toEqual([
            "https://linear.app/features",
            "https://stripe.com/pricing",
        ]);
    });

    it("replaces confirmed 404 Unsplash URLs with curated healthy domain imagery while keeping healthy links", async () => {
        const brokenUrl = "https://images.unsplash.com/photo-0000000000000-broken";
        const validUrl = "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=1200";

        vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
            const url = String(input);
            if (url === brokenUrl) {
                return new Response(null, { status: 404 });
            }
            return new Response(null, { status: 200 });
        });

        const updated = await healBrokenUnsplashUrls(
            {
                "/src/data/mockData.js": {
                    code: `export const ITEMS = [{ img: "${brokenUrl}" }, { img: "${validUrl}" }];`,
                },
            },
            "Fintech Trading Portfolio"
        );

        expect(updated["/src/data/mockData.js"].code).not.toContain(brokenUrl);
        expect(updated["/src/data/mockData.js"].code).toContain(validUrl);
        expect(updated["/src/data/mockData.js"].code).toContain("https://images.unsplash.com/photo-");
    });
});

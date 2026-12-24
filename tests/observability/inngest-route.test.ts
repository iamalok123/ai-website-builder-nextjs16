import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";

const sdkHandler = vi.fn(async () => new Response("sdk", { status: 200 }));

vi.mock("inngest/next", () => ({
    serve: () => ({ GET: sdkHandler, POST: sdkHandler, PUT: sdkHandler }),
}));
vi.mock("@/lib/inngest/functions", () => ({ inngestFunctions: [] }));

describe("/api/inngest guard", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        sdkHandler.mockClear();
    });

    it("returns 503 when Inngest is not configured", async () => {
        vi.stubEnv("INNGEST_SIGNING_KEY", "");
        vi.stubEnv("INNGEST_DEV", "");
        const { GET } = await import("@/app/api/inngest/route");
        const res = await GET(new NextRequest("https://app.test/api/inngest"), {});
        expect(res.status).toBe(503);
        expect(sdkHandler).not.toHaveBeenCalled();
    });

    it("answers unsigned GETs with 401 without calling the SDK", async () => {
        vi.stubEnv("INNGEST_SIGNING_KEY", "signkey-prod-test");
        vi.stubEnv("INNGEST_DEV", "");
        const { GET } = await import("@/app/api/inngest/route");
        const res = await GET(new NextRequest("https://app.test/api/inngest"), {});
        expect(res.status).toBe(401);
        expect(sdkHandler).not.toHaveBeenCalled();
    });

    it("passes signed GETs and all PUT/POST requests to the SDK", async () => {
        vi.stubEnv("INNGEST_SIGNING_KEY", "signkey-prod-test");
        vi.stubEnv("INNGEST_DEV", "");
        const { GET, PUT, POST } = await import("@/app/api/inngest/route");
        await GET(new NextRequest("https://app.test/api/inngest", { headers: { "x-inngest-signature": "t=1&s=abc" } }), {});
        await PUT(new NextRequest("https://app.test/api/inngest", { method: "PUT" }), {});
        await POST(new NextRequest("https://app.test/api/inngest", { method: "POST", body: "{}" }), {});
        expect(sdkHandler).toHaveBeenCalledTimes(3);
    });

    it("leaves local dev mode to the SDK", async () => {
        vi.stubEnv("INNGEST_SIGNING_KEY", "");
        vi.stubEnv("INNGEST_DEV", "1");
        const { GET } = await import("@/app/api/inngest/route");
        await GET(new NextRequest("http://localhost:3000/api/inngest"), {});
        expect(sdkHandler).toHaveBeenCalledTimes(1);
    });
});

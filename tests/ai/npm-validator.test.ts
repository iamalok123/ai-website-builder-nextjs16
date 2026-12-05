import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { clearNpmValidationCache, validateDependencies } from "@/lib/npm-validator";

describe("validateDependencies", () => {
    beforeEach(() => {
        clearNpmValidationCache();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it("uses HEAD lookups first, falls back to GET on 405, and caches valid/404 results within TTL", async () => {
        const fetchSpy = vi
            .spyOn(globalThis, "fetch")
            .mockImplementation(async (input, init) => {
                const url = typeof input === "string" ? input : input.toString();
                const method = init?.method || "GET";
                if (url.includes("/zod/latest")) {
                    if (method === "HEAD") return new Response(null, { status: 405 });
                    return new Response(JSON.stringify({ name: "zod" }), { status: 200 });
                }
                if (url.includes("/totally-fake-pkg-xyz/latest")) {
                    return new Response(null, { status: 404 });
                }
                return new Response(null, { status: 404 });
            });

        const first = await validateDependencies({
            zod: "^3.23.0",
            "totally-fake-pkg-xyz": "^1.0.0",
            react: "^19.0.0",
        });

        expect(first).toEqual({
            zod: "^3.23.0",
            react: "^19.0.0",
        });
        expect(fetchSpy).toHaveBeenCalledTimes(3);
        const zodCalls = fetchSpy.mock.calls.filter(([url]) => String(url).includes("/zod/latest"));
        expect(zodCalls.map(([, init]) => (init as RequestInit)?.method)).toEqual(["HEAD", "GET"]);

        // Second lookup within 10 minutes uses cache without issuing network calls
        const second = await validateDependencies({
            zod: "^3.23.0",
            "totally-fake-pkg-xyz": "^1.0.0",
        });
        expect(second).toEqual({ zod: "^3.23.0" });
        expect(fetchSpy).toHaveBeenCalledTimes(3);
    });

    it("expires cached lookups after 10 minutes", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));

        const fetchSpy = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValue(new Response(null, { status: 200 }));

        await validateDependencies({ dayjs: "^1.11.0" });
        expect(fetchSpy).toHaveBeenCalledTimes(1);

        // Advance past 10-minute TTL
        vi.advanceTimersByTime(10 * 60 * 1000 + 1);

        await validateDependencies({ dayjs: "^1.11.0" });
        expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
});

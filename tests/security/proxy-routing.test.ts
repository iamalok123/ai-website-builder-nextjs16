import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockAjProtect = vi.fn();

vi.mock("@arcjet/next", () => ({
  default: () => ({
    protect: (...args: unknown[]) => mockAjProtect(...args),
  }),
  detectBot: vi.fn(() => ({})),
  shield: vi.fn(() => ({})),
}));

describe("Proxy Quota Protection & Auth Routing (proxy.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ARCJET_KEY = "ajkey_test_123";
    mockAjProtect.mockResolvedValue({
      isErrored: () => false,
      isDenied: () => false,
    });
  });

  it("skips Arcjet calls for /api/sandbox/proxy subresources, AI routes, and router prefetches while protecting page loads", async () => {
    const { default: middleware } = await import("@/proxy");

    // 1. Private sandbox proxy subresource must NOT trigger global Arcjet
    await middleware(
      new NextRequest("http://localhost/api/sandbox/proxy/sb_1/src/App.jsx"));
    expect(mockAjProtect).not.toHaveBeenCalled();

    // 2. /api/gen-ai-code uses dedicated route-level Arcjet, so global middleware must NOT double-count
    await middleware(
      new NextRequest("http://localhost/api/gen-ai-code", { method: "POST" }));
    expect(mockAjProtect).not.toHaveBeenCalled();

    // 3. Prefetch hover request must NOT consume Arcjet quota
    await middleware(
      new NextRequest("http://localhost/projects", {
        headers: { "next-router-prefetch": "1" },
      }));
    expect(mockAjProtect).not.toHaveBeenCalled();

    // 4. Genuine page navigation DOES invoke Arcjet global shield + bot check
    await middleware(new NextRequest("http://localhost/"));
    expect(mockAjProtect).toHaveBeenCalledTimes(1);
  });

  it("skips Arcjet in production for internal requests without a client IP", async () => {
    const { default: middleware } = await import("@/proxy");
    vi.stubEnv("NODE_ENV", "production");
    try {
      await middleware(new NextRequest("http://localhost/"));
      expect(mockAjProtect).not.toHaveBeenCalled();

      await middleware(
        new NextRequest("http://localhost/", { headers: { "x-forwarded-for": "203.0.113.7" } }));
      expect(mockAjProtect).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("sends signed-out visitors of private pages to sign-in and remembers where they were going", async () => {
    const { default: middleware } = await import("@/proxy");
    const res = await middleware(new NextRequest("http://localhost/workspace?id=ws_1"));
    expect((res as Response).status).toBe(307);
    expect((res as Response).headers.get("location")).toBe("http://localhost/sign-in?next=%2Fworkspace%3Fid%3Dws_1");
  });

  it("lets a session cookie through and ignores cookies left by the old sign-in", async () => {
    const { default: middleware } = await import("@/proxy");
    const visit = async (cookie: string) =>
      (await middleware(new NextRequest("http://localhost/projects", { headers: { cookie } }))) as Response;
    expect((await visit("zephyre.session_token=abc")).headers.get("location")).toBeNull();
    expect((await visit("__client_uat=1700000000; __session=old")).headers.get("location")).toContain("/sign-in?next=%2Fprojects");
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockAjProtect = vi.fn();
const mockClerkAuth = vi.fn();

vi.mock("@arcjet/next", () => ({
  default: () => ({
    protect: (...args: unknown[]) => mockAjProtect(...args),
  }),
  detectBot: vi.fn(() => ({})),
  shield: vi.fn(() => ({})),
}));

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: (handler: (auth: () => Promise<unknown>, req: NextRequest) => unknown) => {
    return (req: NextRequest) => handler(() => mockClerkAuth(), req);
  },
}));

describe("Proxy Quota Protection & Auth Routing (proxy.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ARCJET_KEY = "ajkey_test_123";
    mockAjProtect.mockResolvedValue({
      isErrored: () => false,
      isDenied: () => false,
    });
    mockClerkAuth.mockResolvedValue({
      userId: "clerk_user_1",
    });
  });

  it("skips Arcjet calls for /api/sandbox/proxy subresources, AI routes, and router prefetches while protecting page loads", async () => {
    const { default: middleware } = await import("@/proxy");

    // 1. Private sandbox proxy subresource must NOT trigger global Arcjet
    await middleware(
      new NextRequest("http://localhost/api/sandbox/proxy/sb_1/src/App.jsx"),
      {} as never
    );
    expect(mockAjProtect).not.toHaveBeenCalled();

    // 2. /api/gen-ai-code uses dedicated route-level Arcjet, so global middleware must NOT double-count
    await middleware(
      new NextRequest("http://localhost/api/gen-ai-code", { method: "POST" }),
      {} as never
    );
    expect(mockAjProtect).not.toHaveBeenCalled();

    // 3. Prefetch hover request must NOT consume Arcjet quota
    await middleware(
      new NextRequest("http://localhost/projects", {
        headers: { "next-router-prefetch": "1" },
      }),
      {} as never
    );
    expect(mockAjProtect).not.toHaveBeenCalled();

    // 4. Genuine page navigation DOES invoke Arcjet global shield + bot check
    await middleware(new NextRequest("http://localhost/"), {} as never);
    expect(mockAjProtect).toHaveBeenCalledTimes(1);
  });

  it("skips Arcjet in production for internal requests without a client IP", async () => {
    const { default: middleware } = await import("@/proxy");
    vi.stubEnv("NODE_ENV", "production");
    try {
      await middleware(new NextRequest("http://localhost/"), {} as never);
      expect(mockAjProtect).not.toHaveBeenCalled();

      await middleware(
        new NextRequest("http://localhost/", { headers: { "x-forwarded-for": "203.0.113.7" } }),
        {} as never
      );
      expect(mockAjProtect).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("sends signed-out visitors of private pages to sign-in and remembers where they were going", async () => {
    const { default: middleware } = await import("@/proxy");
    mockClerkAuth.mockResolvedValueOnce({
      userId: null,
    });

    const res = await middleware(new NextRequest("http://localhost/workspace?id=ws_1"), {} as never);
    expect((res as Response).status).toBe(307);
    expect((res as Response).headers.get("location")).toBe("http://localhost/sign-in?next=%2Fworkspace%3Fid%3Dws_1");
  });

  it("with Better Auth, needs a session cookie and hands old Clerk sessions to the bridge", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_AUTH_PROVIDER", "better-auth");
    vi.stubEnv("CLERK_SECRET_KEY", "sk_test_x");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_x");
    try {
      const { default: middleware } = await import("@/proxy");
      const visit = async (cookie: string) =>
        (await middleware(new NextRequest("http://localhost/projects", { headers: { cookie } }), {} as never)) as Response;

      expect((await visit("")).headers.get("location")).toContain("/sign-in?next=%2Fprojects");
      expect((await visit("zephyre.session_token=abc")).headers.get("location")).toBeNull();
      expect((await visit("__client_uat=1700000000")).headers.get("location")).toContain("/api/auth/clerk-bridge?next=%2Fprojects");
      expect((await visit("__client_uat=0")).headers.get("location")).toContain("/sign-in");

      vi.stubEnv("CLERK_BRIDGE", "off");
      expect((await visit("__client_uat=1700000000")).headers.get("location")).toContain("/sign-in");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

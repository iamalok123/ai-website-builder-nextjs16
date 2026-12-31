import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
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

  it("runs for pages only, so API request bodies are never kept in memory before their check", async () => {
    const { config } = await import("@/proxy");
    const runs = (path: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: `http://localhost${path}` });
    for (const page of ["/", "/workspace?id=ws_1", "/projects", "/password", "/apis", "/.env", "/wp-login"]) expect(runs(page), page).toBe(true);
    for (const path of ["/api/gen-ai-code", "/api/sandbox", "/api/sandbox/proxy/sb_1/src/App.jsx", "/api/inngest", "/api/auth/sign-in/email", "/_next/static/x.js"]) {
      expect(runs(path), path).toBe(false);
    }
  });

  it("spends an Arcjet check on a visit, not on a prefetch", async () => {
    const { default: middleware } = await import("@/proxy");
    await middleware(new NextRequest("http://localhost/projects", { headers: { "next-router-prefetch": "1" } }));
    expect(mockAjProtect).not.toHaveBeenCalled();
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

  describe("in production, when Arcjet has no answer", () => {
    const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
    const status = async (path: string, agent = CHROME, extra: Record<string, string> = {}) => {
      const { default: middleware } = await import("@/proxy");
      const headers = { "x-forwarded-for": "203.0.113.9", "user-agent": agent, ...extra };
      return ((await middleware(new NextRequest(`http://localhost${path}`, { headers }))) as Response).status;
    };
    beforeEach(() => {
      vi.stubEnv("NODE_ENV", "production");
      vi.spyOn(console, "warn").mockImplementation(() => {});
      mockAjProtect.mockResolvedValue({ isErrored: () => true, isDenied: () => false, reason: { message: "timeout" } });
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    });

    it("lets people, search engines and link previews in", async () => {
      expect(await status("/")).toBe(200);
      expect(await status("/sign-in?next=%2Fworkspace%3Fid%3Dabc")).toBe(200);
      expect(await status("/sign-in?next=" + encodeURIComponent("/workspace?prompt=explain <script> and UNION SELECT in ../lib"))).toBe(200);
      expect(await status("/", "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1")).toBe(200);
      expect(await status("/", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(200);
      expect(await status("/", "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)")).toBe(200);
    });

    it("refuses scripts and attack addresses, also when they claim to be a prefetch", async () => {
      for (const agent of ["curl/8.8.0", "python-requests/2.32", "node", "sqlmap/1.8", ""]) expect(await status("/", agent), agent).toBe(403);
      for (const path of ["/.env", "/wp-login", "/a%2F..%2F..%2Fetc%2Fpasswd", "/.git/config"]) {
        expect(await status(path), path).toBe(403);
      }
      expect(await status("/", "curl/8.8.0", { "next-router-prefetch": "1" })).toBe(403);
    });

    it("slows down one address that opens hundreds of pages a minute", async () => {
      const results = [];
      for (let i = 0; i < 601; i++) results.push(await status("/"));
      expect(results.filter((s) => s === 200)).toHaveLength(600);
      expect(results.at(-1)).toBe(429);
    });
  });

  it("sends signed-out visitors of private pages to sign-in and remembers where they were going", async () => {
    const { default: middleware } = await import("@/proxy");
    const res = await middleware(new NextRequest("http://localhost/workspace?id=ws_1"));
    expect((res as Response).status).toBe(307);
    expect((res as Response).headers.get("location")).toBe("http://localhost/sign-in?next=%2Fworkspace%3Fid%3Dws_1");
  });

  it("lets a save from an open page reach the real check, and nothing else", async () => {
    const { default: middleware } = await import("@/proxy");
    const send = async (method: string, headers: Record<string, string>) =>
      ((await middleware(new NextRequest("http://localhost/workspace?id=ws_1", { method, headers }))) as Response).status;
    expect(await send("POST", { "next-action": "abc" })).toBe(200);
    expect(await send("POST", {})).toBe(307);
    expect(await send("GET", { "next-action": "abc" })).toBe(307);
  });

  it("lets a session cookie through and ignores cookies left by the old sign-in", async () => {
    const { default: middleware } = await import("@/proxy");
    const visit = async (cookie: string) =>
      (await middleware(new NextRequest("http://localhost/projects", { headers: { cookie } }))) as Response;
    expect((await visit("zephyre.session_token=abc")).headers.get("location")).toBeNull();
    expect((await visit("__client_uat=1700000000; __session=old")).headers.get("location")).toContain("/sign-in?next=%2Fprojects");
  });
});

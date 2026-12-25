import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const protectRun = vi.fn();
const protectSignUp = vi.fn();
const listSandboxes = vi.fn();
const pauseSandbox = vi.fn();
const authHandler = vi.fn(async (req: Request) => Response.json({ ok: Boolean(req) }));

vi.mock("@/lib/arcjet", async (original) => ({
    ...(await original<typeof import("@/lib/arcjet")>()),
    aj: { protect: protectRun },
    signUpGuard: { protect: protectSignUp },
}));
vi.mock("@/lib/auth/server", () => ({ auth: { handler: authHandler } }));
vi.mock("@/lib/auth/viewer", () => ({ getIdentity: async () => ({ userId: "u1" }) }));
vi.mock("@/lib/e2b", () => ({ verifySandboxOwnership: async () => "authorized" }));
vi.mock("e2b", async (original) => ({
    ...(await original<typeof import("e2b")>()),
    Sandbox: { list: () => ({ nextItems: listSandboxes }), pause: pauseSandbox },
}));

const STORAGE = "https://files.example.co";

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ARCJET_KEY", "ajkey_test");
    vi.stubEnv("E2B_SANDBOX_API_KEY", "e2b_test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", STORAGE);
    vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

/** A body without a declared length, sent in pieces. Counts how much was really read. */
function endless(pieceBytes: number, pieces: number) {
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (sent === pieces) return controller.close();
            sent++;
            controller.enqueue(new Uint8Array(pieceBytes).fill(97));
        },
    });
    return { stream, sent: () => sent };
}
const post = (url: string, body: BodyInit, headers: Record<string, string> = {}) =>
    new Request(url, { method: "POST", body, headers, duplex: "half" } as RequestInit);

describe("previews opened through our own address", () => {
    it("run in an origin of their own and can't set cookies, clear storage or change policies", async () => {
        vi.spyOn(globalThis, "fetch").mockResolvedValue(
            new Response("<html><head></head></html>", {
                headers: {
                    "content-type": "text/html",
                    "set-cookie": "zephyre.session_token=attacker",
                    "clear-site-data": '"*"',
                    "service-worker-allowed": "/",
                    "content-security-policy": "default-src *",
                    etag: "abc",
                },
            })
        );
        const { GET } = await import("@/app/api/sandbox/proxy/[sandboxId]/[[...path]]/route");
        const res = await GET(new NextRequest("http://localhost/api/sandbox/proxy/sb_mine/"), {
            params: Promise.resolve({ sandboxId: "sb_mine" }),
        });
        const policy = res.headers.get("content-security-policy") ?? "";
        expect(policy).toMatch(/^sandbox /);
        expect(policy).not.toContain("allow-same-origin");
        expect(policy).not.toContain("allow-top-navigation");
        for (const name of ["set-cookie", "clear-site-data", "service-worker-allowed"]) {
            expect(res.headers.get(name)).toBeNull();
        }
        expect(res.headers.get("etag")).toBe("abc");
    });

    it("don't show internal errors", async () => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("connect ECONNREFUSED 10.1.2.3:443"));
        const { GET } = await import("@/app/api/sandbox/proxy/[sandboxId]/[[...path]]/route");
        const res = await GET(new NextRequest("http://localhost/api/sandbox/proxy/sb_mine/"), {
            params: Promise.resolve({ sandboxId: "sb_mine" }),
        });
        expect(res.status).toBe(502);
        expect(await res.text()).not.toContain("10.1.2.3");
    });
});

describe("downloads made by the server", () => {
    it("only happen from our own upload folder", async () => {
        const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("png"));
        const { fetchUploadedBinary } = await import("@/lib/media-resolver");
        for (const url of [
            "http://169.254.169.254/latest/meta-data",
            "https://private-address.attacker.test/x.png",
            `${STORAGE}.attacker.test/storage/v1/object/public/workspace-images/a.png`,
            `https://files.example.co@attacker.test/storage/v1/object/public/workspace-images/a.png`,
            `${STORAGE}/storage/v1/object/public/workspace-images/../../../../../rest/v1/users`,
            `${STORAGE}/rest/v1/users`,
            "not a url",
        ]) {
            expect(await fetchUploadedBinary(url, "image/png"), url).toBeNull();
        }
        expect(fetchSpy).not.toHaveBeenCalled();
        const own = await fetchUploadedBinary(`${STORAGE}/storage/v1/object/public/workspace-images/u/a.png`, "image/png");
        expect(own?.byteLength).toBe(3);
    });

    it("refuse other spellings of private addresses", async () => {
        const { isSafeExternalUrl } = await import("@/lib/security");
        for (const url of [
            "http://localhost./",
            "http://app.localhost/",
            "http://2130706433/",
            "http://0x7f.1/",
            "http://[::ffff:127.0.0.1]/",
            "http://[fd00::1]/",
            "http://[fe80::1]/",
            "http://198.18.0.1/",
            "http://224.0.0.1/",
        ]) {
            expect(isSafeExternalUrl(url), url).toBe(false);
        }
        expect(isSafeExternalUrl("https://stripe.com/pricing")).toBe(true);
    });
});

describe("request size", () => {
    it("stops reading at the limit when no length was declared", async () => {
        const { readBodyText } = await import("@/lib/request-body");
        const body = endless(1024, 10_000);
        expect(await readBodyText(post("http://localhost/x", body.stream), 8 * 1024)).toBeNull();
        expect(body.sent()).toBeLessThan(20);
    });

    it("keeps characters whole across pieces", async () => {
        const { readBodyText } = await import("@/lib/request-body");
        const bytes = new TextEncoder().encode("₹🙂");
        const stream = new ReadableStream({
            start(c) {
                for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
                c.close();
            },
        });
        expect(await readBodyText(post("http://localhost/x", stream), 100)).toBe("₹🙂");
    });
});

describe("AI runs when Arcjet can't answer", () => {
    it("continue, but only up to this server's own limit for each person", async () => {
        protectRun.mockResolvedValue({ isErrored: () => true, isDenied: () => false, reason: {} });
        const { checkArcjetProtection } = await import("@/lib/ai-route-guard");
        const run = (userId: string) =>
            checkArcjetProtection({ req: post("http://localhost/x", "{}"), userId, promptText: "hi", contextLabel: "t" });
        for (let i = 0; i < 10; i++) expect(await run("a")).toBeNull();
        expect((await run("a"))?.status).toBe(429);
        expect(await run("b")).toBeNull();
        expect(protectRun).toHaveBeenCalledTimes(11);
    });

    it("opens the limit again after the window", async () => {
        const { allowRequest } = await import("@/lib/rate-limit");
        const rule = [{ max: 2, windowMs: 1000 }];
        expect([0, 1, 2, 1002].map((now) => allowRequest("k", rule, now))).toEqual([true, true, false, true]);
    });
});

describe("sign-up", () => {
    const url = "http://localhost/api/auth/sign-up/email";
    const body = JSON.stringify({ name: "A", email: "a@throwaway.test", password: "long enough" });
    const send = async (target = url, payload: BodyInit = body) =>
        (await import("@/app/api/auth/[...all]/route")).POST(
            new Request(target, { method: "POST", headers: { "content-type": "application/json" }, body: payload })
        );

    it("refuses throwaway addresses and scripts before an account exists", async () => {
        protectSignUp.mockResolvedValueOnce({ isDenied: () => true, reason: { isEmail: () => true } });
        const res = await send();
        expect([res.status, (await res.json()).code]).toEqual([403, "EMAIL_NOT_ACCEPTED"]);
        protectSignUp.mockResolvedValueOnce({ isDenied: () => true, reason: { isEmail: () => false } });
        expect((await (await send()).json()).code).toBe("SIGN_UP_BLOCKED");
        expect(authHandler).not.toHaveBeenCalled();
    });

    it("passes the same request on when allowed or when Arcjet fails, and only checks sign-ups", async () => {
        protectSignUp.mockResolvedValueOnce({ isDenied: () => false }).mockRejectedValueOnce(new Error("down"));
        expect((await send()).status).toBe(200);
        expect(await authHandler.mock.calls[0][0].text()).toBe(body);
        expect((await send()).status).toBe(200);
        expect((await send("http://localhost/api/auth/sign-in/email")).status).toBe(200);
        expect(protectSignUp).toHaveBeenCalledTimes(2);
    });

    it("refuses known throwaway inboxes without asking Arcjet", async () => {
        const res = await send(url, JSON.stringify({ email: "Someone@Mailinator.com", password: "long enough" }));
        expect((await res.json()).code).toBe("EMAIL_NOT_ACCEPTED");
        expect(protectSignUp).not.toHaveBeenCalled();
    });

    it("refuses huge requests", async () => {
        expect((await send(url, "x".repeat(20_000))).status).toBe(413);
        expect(authHandler).not.toHaveBeenCalled();
    });
});

describe("running previews", () => {
    it("pauses one person's oldest extras and nobody else's", async () => {
        const at = (minute: number) => new Date(2026, 0, 1, 0, minute);
        listSandboxes.mockResolvedValue([
            ...[1, 2, 3, 4, 5].map((n) => ({ sandboxId: `mine${n}`, startedAt: at(n), metadata: { ownerId: "u1" } })),
            { sandboxId: "other", startedAt: at(0), metadata: { ownerId: "u2" } },
        ]);
        const { pauseExtraSandboxes } = await import("@/lib/e2b-client");
        expect(await pauseExtraSandboxes("u1", "mine5")).toBe(1);
        expect(pauseSandbox.mock.calls.map((c) => c[0])).toEqual(["mine1"]);
    });
});

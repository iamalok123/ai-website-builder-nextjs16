import { beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";

const viewer = vi.fn();
const startCheckout = vi.fn();
const processStripeEvent = vi.fn();
const createSignedUploadUrl = vi.fn();

vi.mock("@/lib/auth/viewer", () => ({
    getViewer: () => viewer(),
    unauthorized: () => new Response(null, { status: 401 }),
}));
vi.mock("@/lib/billing/checkout", () => ({
    startCheckout: (...args: unknown[]) => startCheckout(...args),
    siteUrl: () => "https://app.example.test",
}));
vi.mock("@/lib/billing/webhook", () => ({ processStripeEvent: (...args: unknown[]) => processStripeEvent(...args) }));
vi.mock("@/lib/prisma", () => ({ db: { workspace: { findFirst: async () => null } } }));
vi.mock("@supabase/supabase-js", () => ({
    createClient: () => ({
        storage: {
            from: () => ({
                createSignedUploadUrl: (path: string) => createSignedUploadUrl(path),
                getPublicUrl: (path: string) => ({ data: { publicUrl: `https://files.test/${path}` } }),
            }),
        },
    }),
}));

const SECRET = "whsec_test_secret";
const me = { userId: "user_1", emailVerified: true, plan: "standard" };
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    new Request(url, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_123");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://files.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
    viewer.mockResolvedValue(me);
    startCheckout.mockResolvedValue("https://checkout.stripe.com/c/x");
    createSignedUploadUrl.mockImplementation(async (path: string) => ({ data: { signedUrl: `https://files.test/sign/${path}` } }));
});

describe("POST /api/billing/checkout", () => {
    const url = "https://app.example.test/api/billing/checkout";
    const origin = { origin: "https://app.example.test" };

    it("passes only the product on, never a price from the browser", async () => {
        const { POST } = await import("@/app/api/billing/checkout/route");
        const res = await POST(post(url, { product: "pack_3", amount: 1, credits: 9999, userId: "someone" }, origin));
        expect(res.status).toBe(200);
        expect(startCheckout).toHaveBeenCalledWith({ userId: "user_1", product: "pack_3", returnTo: "/" });
    });

    it("refuses other sites, strangers, unconfirmed emails and unknown products", async () => {
        const { POST } = await import("@/app/api/billing/checkout/route");
        expect((await POST(post(url, { product: "pro" }, { origin: "https://evil.test" }))).status).toBe(403);
        expect((await POST(post(url, { product: "pro" }))).status).toBe(403);
        expect((await POST(post(url, { product: "pack_1" }, origin))).status).toBe(400);
        vi.stubEnv("EMAIL_PROVIDER", "console");
        viewer.mockResolvedValueOnce({ ...me, emailVerified: false });
        expect((await POST(post(url, { product: "pro" }, origin))).status).toBe(403);
        viewer.mockResolvedValueOnce(null);
        expect((await POST(post(url, { product: "pro" }, origin))).status).toBe(401);
        expect(startCheckout).not.toHaveBeenCalled();
    });
});

it("sells to an unconfirmed email while the site can't send confirmations", async () => {
    const { POST } = await import("@/app/api/billing/checkout/route");
    vi.stubEnv("EMAIL_PROVIDER", "");
    viewer.mockResolvedValueOnce({ ...me, emailVerified: false });
    const answer = await POST(post("https://app.example.test/api/billing/checkout", { product: "pro" }, { origin: "https://app.example.test" }));
    expect(answer.status).toBe(200);
});

describe("Stripe keys", () => {
    it("accepts only test keys, including one from a sandbox without an account", async () => {
        const { isBillingConfigured } = await import("@/lib/billing/stripe");
        for (const [key, ok] of [["sk_test_1", true], ["rk_test_1", true], ["rkcs_test_1", true], ["sk_live_1", false], ["rk_live_1", false], ["pk_test_1", false], ["", false]] as const) {
            vi.stubEnv("STRIPE_SECRET_KEY", key);
            expect(isBillingConfigured(), key).toBe(ok);
        }
    });

    it("refuses a live key", async () => {
        const { getStripe, isBillingConfigured } = await import("@/lib/billing/stripe");
        vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_123");
        expect(isBillingConfigured()).toBe(false);
        expect(() => getStripe()).toThrow(/aren't available/);
    });
});

describe("POST /api/webhooks/stripe", () => {
    const url = "https://app.example.test/api/webhooks/stripe";
    const signed = (event: object, secret = SECRET, timestamp?: number) => {
        const payload = JSON.stringify(event);
        const header = Stripe.webhooks.generateTestHeaderString({ payload, secret, timestamp });
        return post(url, payload, { "stripe-signature": header });
    };
    const event = { id: "evt_1", object: "event", type: "invoice.paid", livemode: false, data: { object: { id: "in_1" } } };

    it("accepts a correctly signed event and asks for a retry on failure", async () => {
        const { POST } = await import("@/app/api/webhooks/stripe/route");
        processStripeEvent.mockResolvedValueOnce("processed");
        expect((await POST(signed(event))).status).toBe(200);
        processStripeEvent.mockRejectedValueOnce(new Error("database away"));
        expect((await POST(signed(event))).status).toBe(500);
    });

    it("refuses forged, old, changed and live events", async () => {
        const { POST } = await import("@/app/api/webhooks/stripe/route");
        const changed = signed(event);
        const tampered = post(url, JSON.stringify({ ...event, id: "evt_2" }), {
            "stripe-signature": changed.headers.get("stripe-signature")!,
        });
        const old = Math.floor(Date.now() / 1000) - 3600;
        for (const req of [post(url, event), signed(event, "whsec_other"), signed(event, SECRET, old), tampered, signed({ ...event, livemode: true })]) {
            expect((await POST(req)).status).toBe(400);
        }
        expect(processStripeEvent).not.toHaveBeenCalled();
    });
});

describe("POST /api/uploads", () => {
    const url = "https://app.example.test/api/uploads";

    it("signs one random address inside the user's own folder", async () => {
        const { POST } = await import("@/app/api/uploads/route");
        const res = await POST(post(url, { type: "image/png", size: 10, workspaceId: "../someone" }));
        expect(res.status).toBe(200);
        expect(createSignedUploadUrl.mock.calls[0][0]).toMatch(/^user_1\/home\/[0-9a-f-]{36}\.png$/);
    });

    it("refuses Free plans, other file types and large files", async () => {
        const { POST } = await import("@/app/api/uploads/route");
        viewer.mockResolvedValueOnce({ ...me, plan: "free" });
        expect((await POST(post(url, { type: "image/png", size: 10 }))).status).toBe(403);
        expect((await POST(post(url, { type: "text/html", size: 10 }))).status).toBe(400);
        expect((await POST(post(url, { type: "image/png", size: 1e9 }))).status).toBe(400);
        expect(createSignedUploadUrl).not.toHaveBeenCalled();
    });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockVerifyWebhook = vi.fn();
const mockUserFindUnique = vi.fn();
const mockUserUpdate = vi.fn();
const mockUserUpdateMany = vi.fn();
const mockUserCreate = vi.fn();
const mockUserDeleteMany = vi.fn();
const mockWebhookEventFindUnique = vi.fn();
const mockWebhookEventCreate = vi.fn();

vi.mock("@clerk/nextjs/webhooks", () => ({
  verifyWebhook: (...args: unknown[]) => mockVerifyWebhook(...args),
}));

vi.mock("@/lib/prisma", () => ({
  db: {
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
      update: (...args: unknown[]) => mockUserUpdate(...args),
      updateMany: (...args: unknown[]) => mockUserUpdateMany(...args),
      create: (...args: unknown[]) => mockUserCreate(...args),
      deleteMany: (...args: unknown[]) => mockUserDeleteMany(...args),
    },
    webhookEvent: {
      findUnique: (...args: unknown[]) => mockWebhookEventFindUnique(...args),
      create: (...args: unknown[]) => mockWebhookEventCreate(...args),
    },
  },
}));

describe("Clerk Billing Webhooks & Credit Grant Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWebhookEventFindUnique.mockResolvedValue(null);
    mockWebhookEventCreate.mockResolvedValue({ id: "evt_1" });
    mockUserUpdate.mockResolvedValue({});
    mockUserUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("rejects invalid webhook signatures with HTTP 400", async () => {
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    mockVerifyWebhook.mockRejectedValueOnce(new Error("Invalid Svix signature"));

    const req = new NextRequest("http://localhost/api/webhooks/clerk", {
      method: "POST",
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockUserUpdate).not.toHaveBeenCalled();
  });

  it("deduplicates retried webhooks by svix-id without re-granting credits", async () => {
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    mockVerifyWebhook.mockResolvedValueOnce({
      type: "paymentAttempt.updated",
      data: {
        id: "pa_1",
        status: "paid",
        charge_type: "recurring",
        payer: { user_id: "clerk_1" },
        subscription_items: [
          { id: "si_1", period_start: 1764547200, plan: { slug: "pro" } },
        ],
      },
    });
    mockWebhookEventFindUnique.mockResolvedValueOnce({ id: "msg_duplicate_svix" });

    const req = new NextRequest("http://localhost/api/webhooks/clerk", {
      method: "POST",
      headers: { "svix-id": "msg_duplicate_svix" },
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockUserFindUnique).not.toHaveBeenCalled();
    expect(mockUserUpdate).not.toHaveBeenCalled();
  });

  it("keeps the account and its projects when a user is deleted in Clerk", async () => {
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    mockVerifyWebhook.mockResolvedValueOnce({ type: "user.deleted", data: { id: "clerk_1" } });
    const res = await POST(new NextRequest("http://localhost/api/webhooks/clerk", { method: "POST", headers: { "svix-id": "msg_del" }, body: "{}" }));
    expect(res.status).toBe(200);
    expect(mockUserDeleteMany).not.toHaveBeenCalled();
  });

  it("never replaces an email with an unverified one", async () => {
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    mockVerifyWebhook.mockResolvedValueOnce({
      type: "user.updated",
      data: { id: "clerk_1", first_name: "A", email_addresses: [{ email_address: "x@example.test", verification: { status: "unverified" } }] },
    });
    await POST(new NextRequest("http://localhost/api/webhooks/clerk", { method: "POST", headers: { "svix-id": "msg_upd" }, body: "{}" }));
    expect(mockUserUpdateMany).toHaveBeenCalledWith({ where: { clerkId: "clerk_1" }, data: { name: "A" } });
  });
});

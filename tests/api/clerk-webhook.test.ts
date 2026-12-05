import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockVerifyWebhook = vi.fn();
const mockAuth = vi.fn();
const mockCurrentUser = vi.fn();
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

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
  currentUser: () => mockCurrentUser(),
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

  it("refills monthly credits on recurring Pro renewal even when plan slug stayed pro", async () => {
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    mockVerifyWebhook.mockResolvedValueOnce({
      type: "paymentAttempt.updated",
      data: {
        id: "pa_month2",
        status: "paid",
        charge_type: "recurring",
        payer: { user_id: "clerk_pro_user" },
        subscription_items: [
          { id: "si_pro", period_start: 1767225600, plan: { slug: "pro" } },
        ],
      },
    });
    mockUserFindUnique.mockResolvedValueOnce({
      id: "db_pro",
      credits: 4,
      plan: "pro",
      lastCreditGrantKey: "billing:pro:si_pro:1764547200",
    });

    const req = new NextRequest("http://localhost/api/webhooks/clerk", {
      method: "POST",
      headers: { "svix-id": "msg_month2" },
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockUserUpdate).toHaveBeenCalledWith({
      where: { clerkId: "clerk_pro_user" },
      data: {
        plan: "pro",
        credits: 150,
        lastCreditGrantKey: "billing:pro:si_pro:1767225600",
      },
    });
  });

  it("does not double-grant when subscription.active fires for the same billing period after paymentAttempt.updated", async () => {
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    mockVerifyWebhook.mockResolvedValueOnce({
      type: "subscription.active",
      data: {
        id: "sub_1",
        payer: { user_id: "clerk_std_user" },
        items: [
          { id: "si_std", status: "active", period_start: 1764547200, plan: { slug: "standard" } },
        ],
      },
    });
    mockUserFindUnique.mockResolvedValueOnce({
      id: "db_std",
      credits: 48,
      plan: "standard",
      lastCreditGrantKey: "billing:standard:si_std:1764547200",
    });

    const req = new NextRequest("http://localhost/api/webhooks/clerk", {
      method: "POST",
      headers: { "svix-id": "msg_sub_active_after_paid" },
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockUserUpdate).not.toHaveBeenCalled();
  });

  it("downgrades plan to free without granting credits when subscriptionItem is canceled", async () => {
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    mockVerifyWebhook.mockResolvedValueOnce({
      type: "subscriptionItem.canceled",
      data: {
        id: "si_pro",
        payer: { user_id: "clerk_cancel_user" },
        plan: { slug: "pro" },
      },
    });

    const req = new NextRequest("http://localhost/api/webhooks/clerk", {
      method: "POST",
      headers: { "svix-id": "msg_cancel_1" },
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockUserUpdateMany).toHaveBeenCalledWith({
      where: { clerkId: "clerk_cancel_user" },
      data: { plan: "free" },
    });
  });

  it("prevents upgrade-cancel-reupgrade credit farming inside checkUser()", async () => {
    const { checkUser } = await import("@/lib/checkUser");
    const monthKey = new Date().toISOString().slice(0, 7);

    mockAuth.mockResolvedValue({
      userId: "clerk_farmer",
      has: ({ plan }: { plan: string }) => plan === "pro",
    });
    mockUserFindUnique
      .mockResolvedValueOnce({
        id: "db_farmer",
        clerkId: "clerk_farmer",
        plan: "free",
        credits: 0,
        lastCreditGrantKey: `sync:pro:${monthKey}`,
      })
      .mockResolvedValueOnce({
        id: "db_farmer",
        clerkId: "clerk_farmer",
        plan: "pro",
        credits: 0,
        lastCreditGrantKey: `sync:pro:${monthKey}`,
      });

    const result = await checkUser();
    expect(mockUserUpdateMany).toHaveBeenCalledWith({
      where: { clerkId: "clerk_farmer", plan: "free" },
      data: {
        plan: "pro",
        credits: 0,
      },
    });
    expect(result?.credits).toBe(0);
  });
});

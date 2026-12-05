import { NextRequest } from "next/server";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { db } from "@/lib/prisma";
import { PLANS } from "@/lib/constants";
import type { Plan } from "@/types/plans";

function mapClerkPlanSlug(slug?: string | null): Plan {
    if (!slug) return "free";
    const normalized = slug.trim().toLowerCase();
    if (normalized === "pro") return "pro";
    if (normalized === "standard") return "standard";
    return "free";
}

function getMonthKeyFromEpochSecondsOrMs(timestamp?: number): string {
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp <= 0) {
        return new Date().toISOString().slice(0, 7);
    }
    const ms = timestamp < 1e12 ? timestamp * 1000 : timestamp;
    return new Date(ms).toISOString().slice(0, 7);
}

async function applyPaidSubscriptionCreditGrant(options: {
    clerkId: string;
    plan: Plan;
    itemId?: string;
    periodStart?: number;
    fallbackEventId: string;
    isRecurring: boolean;
}) {
    const { clerkId, plan, itemId, periodStart, fallbackEventId, isRecurring } = options;
    if (plan === "free") return;

    const cycleIdentifier = periodStart ? String(periodStart) : fallbackEventId;
    const grantKey = `billing:${plan}:${itemId ?? "sub"}:${cycleIdentifier}`;

    const user = await db.user.findUnique({
        where: { clerkId },
        select: { id: true, credits: true, plan: true, lastCreditGrantKey: true },
    });
    if (!user) return;

    // Never double-grant if this exact period was already credited
    if (user.lastCreditGrantKey === grantKey) {
        if (user.plan !== plan) {
            await db.user.update({
                where: { clerkId },
                data: { plan },
            });
        }
        return;
    }

    // If synchronous checkUser() already granted credits on the initial checkout this month,
    // upgrade the marker to the authoritative billing key without resetting/double-granting.
    const periodMonthKey = getMonthKeyFromEpochSecondsOrMs(periodStart);
    const syncMarker = `sync:${plan}:${periodMonthKey}`;
    if (!isRecurring && user.lastCreditGrantKey === syncMarker) {
        await db.user.update({
            where: { clerkId },
            data: {
                plan,
                lastCreditGrantKey: grantKey,
            },
        });
        return;
    }

    const planCredits = PLANS[plan].credits;
    await db.user.update({
        where: { clerkId },
        data: {
            plan,
            credits: Math.max(user.credits, planCredits),
            lastCreditGrantKey: grantKey,
        },
    });
}

export async function POST(req: NextRequest) {
    let evt;
    try {
        evt = await verifyWebhook(req);
    } catch (err) {
        console.error("[Clerk Webhook] Signature verification failed:", err);
        return new Response("Verification failed", { status: 400 });
    }

    const svixId = req.headers.get("svix-id");
    const eventId =
        svixId ||
        `${evt.type}:${(evt.data as { id?: string }).id ?? "no-id"}`;

    try {
        const existingEvent = await db.webhookEvent.findUnique({
            where: { id: eventId },
            select: { id: true },
        });
        if (existingEvent) {
            return Response.json({ received: true, deduplicated: true });
        }

        switch (evt.type) {
            case "paymentAttempt.updated": {
                const { status, charge_type, payer, subscription_items, id: attemptId } = evt.data;
                const clerkId = payer?.user_id;
                if (status === "paid" && clerkId) {
                    const paidItem =
                        subscription_items?.find((item) => mapClerkPlanSlug(item.plan?.slug) !== "free") ??
                        subscription_items?.[0];
                    const plan = mapClerkPlanSlug(paidItem?.plan?.slug);
                    if (plan !== "free") {
                        await applyPaidSubscriptionCreditGrant({
                            clerkId,
                            plan,
                            itemId: paidItem?.id,
                            periodStart: paidItem?.period_start,
                            fallbackEventId: attemptId,
                            isRecurring: charge_type === "recurring",
                        });
                    }
                }
                break;
            }

            case "subscription.active": {
                const { payer, items, id: subscriptionId } = evt.data;
                const clerkId = payer?.user_id;
                if (clerkId) {
                    const activeItem =
                        items?.find(
                            (item) => item.status === "active" && mapClerkPlanSlug(item.plan?.slug) !== "free"
                        ) ??
                        items?.find((item) => item.status === "active") ??
                        items?.[0];
                    const plan = mapClerkPlanSlug(activeItem?.plan?.slug);
                    if (plan !== "free") {
                        await applyPaidSubscriptionCreditGrant({
                            clerkId,
                            plan,
                            itemId: activeItem?.id,
                            periodStart: activeItem?.period_start,
                            fallbackEventId: subscriptionId,
                            isRecurring: false,
                        });
                    }
                }
                break;
            }

            case "subscriptionItem.active": {
                const item = evt.data as typeof evt.data & {
                    payer?: { user_id?: string };
                };
                const clerkId = item.payer?.user_id;
                const plan = mapClerkPlanSlug(item.plan?.slug);
                if (clerkId && plan !== "free") {
                    await applyPaidSubscriptionCreditGrant({
                        clerkId,
                        plan,
                        itemId: item.id,
                        periodStart: item.period_start,
                        fallbackEventId: item.id,
                        isRecurring: false,
                    });
                }
                break;
            }

            case "subscriptionItem.canceled":
            case "subscriptionItem.ended": {
                const item = evt.data as typeof evt.data & {
                    payer?: { user_id?: string };
                };
                const clerkId = item.payer?.user_id;
                if (clerkId) {
                    await db.user.updateMany({
                        where: { clerkId },
                        data: { plan: "free" },
                    });
                }
                break;
            }

            case "user.updated": {
                const { id, email_addresses, first_name, last_name, username, image_url } = evt.data;
                const primaryEmail = email_addresses?.[0]?.email_address;
                const name =
                    `${first_name ?? ""} ${last_name ?? ""}`.trim() || username || "User";
                await db.user.updateMany({
                    where: { clerkId: id },
                    data: {
                        name,
                        ...(primaryEmail ? { email: primaryEmail } : {}),
                        ...(image_url ? { imageUrl: image_url } : {}),
                    },
                });
                break;
            }

            case "user.deleted": {
                if (evt.data.id) {
                    await db.user.deleteMany({
                        where: { clerkId: evt.data.id },
                    });
                }
                break;
            }

            default:
                break;
        }

        await db.webhookEvent
            .create({
                data: { id: eventId, type: evt.type },
            })
            .catch((err: unknown) => {
                const code = (err as { code?: string })?.code;
                if (code !== "P2002") throw err;
            });

        return Response.json({ received: true });
    } catch (err) {
        console.error(`[Clerk Webhook] Error handling ${evt.type}:`, err);
        return new Response("Webhook handler failed", { status: 500 });
    }
}

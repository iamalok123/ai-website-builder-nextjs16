import { NextRequest } from "next/server";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { db } from "@/lib/prisma";
import { CREDIT_TX_OPTIONS, lockAccount } from "@/lib/credits/account";
import { grantPlanCredits } from "@/lib/credits/grants";
import { isBetterAuth } from "@/lib/auth/mode";
import { ENTITLING_STATUSES } from "@/lib/billing/status";
import type { Plan } from "@/lib/plans/catalog";

function mapClerkPlanSlug(slug?: string | null): Plan {
    if (!slug) return "free";
    const normalized = slug.trim().toLowerCase();
    if (normalized === "pro") return "pro";
    if (normalized === "standard") return "standard";
    return "free";
}

function toDate(timestamp?: number | null): Date | null {
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp <= 0) return null;
    return new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A paid month: sets the plan and its end date, and refills monthly credits once per period. */
async function applyPaidPeriod(options: {
    clerkId: string;
    plan: Plan;
    itemId?: string;
    periodStart?: number | null;
    periodEnd?: number | null;
    fallbackEventId: string;
}) {
    const { clerkId, plan, itemId, periodStart, periodEnd, fallbackEventId } = options;
    if (plan === "free") return;
    const user = await db.user.findUnique({ where: { clerkId }, select: { id: true } });
    if (!user) return;

    // One spare day, so a renewal message that arrives late doesn't interrupt the plan.
    const paidUntil = new Date((toDate(periodEnd)?.getTime() ?? Date.now() + 31 * DAY_MS) + DAY_MS);
    await db.$transaction(async (tx) => {
        const account = await lockAccount(tx, user.id);
        if (!account) return;
        // A plan paid through Stripe is newer and always wins.
        const stripePlan = await tx.subscription.findFirst({
            where: { userId: user.id, status: { in: [...ENTITLING_STATUSES] } },
            select: { id: true },
        });
        if (stripePlan) return;
        await tx.user.update({
            where: { id: user.id },
            data: { plan, legacyPlanUntil: paidUntil },
            select: { id: true },
        });
        account.plan = plan;
        await grantPlanCredits(tx, account, {
            plan,
            key: `clerk:${user.id}:${itemId ?? "sub"}:${periodStart ?? fallbackEventId}`,
        });
    }, CREDIT_TX_OPTIONS);
}

/** Cancelling keeps the plan until the month that was paid for is over. */
async function endPaidPeriod(clerkId: string, periodEnd: Date) {
    await db.user.updateMany({
        where: { clerkId, legacyPlanUntil: { not: null } },
        data: { legacyPlanUntil: periodEnd },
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
                const { status, payer, subscription_items, id: attemptId } = evt.data;
                const clerkId = payer?.user_id;
                if (status === "paid" && clerkId) {
                    const paidItem =
                        subscription_items?.find((item) => mapClerkPlanSlug(item.plan?.slug) !== "free") ??
                        subscription_items?.[0];
                    const plan = mapClerkPlanSlug(paidItem?.plan?.slug);
                    if (plan !== "free") {
                        await applyPaidPeriod({
                            clerkId,
                            plan,
                            itemId: paidItem?.id,
                            periodStart: paidItem?.period_start,
                            periodEnd: paidItem?.period_end,
                            fallbackEventId: attemptId,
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
                        await applyPaidPeriod({
                            clerkId,
                            plan,
                            itemId: activeItem?.id,
                            periodStart: activeItem?.period_start,
                            periodEnd: activeItem?.period_end,
                            fallbackEventId: subscriptionId,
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
                    await applyPaidPeriod({
                        clerkId,
                        plan,
                        itemId: item.id,
                        periodStart: item.period_start,
                        periodEnd: item.period_end,
                        fallbackEventId: item.id,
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
                // Without a date, the end that is already stored stays in force.
                const endsAt = evt.type === "subscriptionItem.ended" ? new Date() : toDate(item.period_end);
                if (clerkId && endsAt) {
                    await endPaidPeriod(clerkId, endsAt);
                }
                break;
            }

            case "user.updated": {
                // After the move, profiles are managed here and Clerk's copy is out of date.
                if (isBetterAuth) break;
                const { id, email_addresses, first_name, last_name, username, image_url } = evt.data;
                const primary = email_addresses?.[0];
                // An unverified address must never replace one that people can sign in with.
                const primaryEmail =
                    primary?.verification?.status === "verified" ? primary.email_address.toLowerCase() : undefined;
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
                // Projects and payment history must outlive the old sign-in service.
                console.warn("[Clerk Webhook] A user was deleted in Clerk. Their account here was kept.");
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

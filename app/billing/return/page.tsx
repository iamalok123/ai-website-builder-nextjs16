import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2Icon, CircleAlertIcon, ClockIcon } from "lucide-react";
import { BillingRefresher } from "@/components/BillingRefresher";
import { requireViewer } from "@/lib/auth/viewer";
import { safeReturnPath } from "@/lib/auth/return-path";
import { fulfilCheckout, type FulfilResult } from "@/lib/billing/checkout";
import { db } from "@/lib/prisma";
import { PLANS, toPlan } from "@/lib/plans/catalog";
import { formatCredits } from "@/lib/plans/pricing-content";

export const metadata: Metadata = { title: "Payment - Zephyre", robots: { index: false } };

type Search = Promise<{ session_id?: string; next?: string }>;

/** Where Stripe sends people back. Usually faster than the webhook, and safe to reload. */
export default async function BillingReturnPage({ searchParams }: { searchParams: Search }) {
    const { session_id: sessionId = "", next } = await searchParams;
    const viewer = await requireViewer("/projects");
    const returnTo = safeReturnPath(next, "/projects");

    let result: FulfilResult = { status: "unknown" };
    if (/^cs_test_[A-Za-z0-9]{10,200}$/.test(sessionId)) {
        result = await fulfilCheckout(sessionId, viewer.userId).catch((err): FulfilResult => {
            console.error("[billing] return page:", err instanceof Error ? err.message : err);
            // The payment may be fine. The webhook delivers it either way.
            return { status: "processing" };
        });
    }
    const account = await db.user.findUniqueOrThrow({
        where: { id: viewer.userId },
        select: { credits: true, plan: true },
    });
    const { title, text, icon: Icon } = describe(result, PLANS[toPlan(account.plan)].label, formatCredits(account.credits));

    return (
        <div className="z-page grid min-h-dvh place-items-center bg-z-canvas px-4 pt-24 pb-12 text-z-ink">
            <div className="w-full max-w-md" role="status">
                <Icon aria-hidden="true" className="size-8 text-z-accent-text" />
                <h1 className="mt-5 font-display text-3xl font-medium tracking-[-0.03em]">{title}</h1>
                <p className="mt-3 text-lg leading-relaxed text-z-muted">{text}</p>
                <Link
                    href={returnTo}
                    className="mt-7 inline-flex h-12 items-center rounded-lg bg-z-ink px-6 text-base font-medium text-z-canvas hover:bg-z-ink/85"
                >
                    Continue
                </Link>
                {result.status === "processing" ? <BillingRefresher /> : null}
            </div>
        </div>
    );
}

function describe(result: FulfilResult, plan: string, credits: string) {
    switch (result.status) {
        case "paid":
            return {
                icon: CheckCircle2Icon,
                title: result.kind === "pack" ? `${formatCredits(result.credits)} credits added` : `You're on ${plan}`,
                text: `Your balance is ${credits} credits.`,
            };
        case "processing":
            return {
                icon: ClockIcon,
                title: "Confirming your payment",
                text: "This usually takes a few seconds. You can leave this page, and it will still arrive.",
            };
        case "unpaid":
            return { icon: CircleAlertIcon, title: "Payment not finished", text: "Nothing was charged. You can try again any time." };
        case "unknown":
            return {
                icon: CircleAlertIcon,
                title: "We couldn't find that payment",
                text: "If you paid with another account, log in with that one and open this page again.",
            };
    }
}

"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { useSession } from "@/components/auth/session-context";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAccount } from "@/lib/account-store";
import { openBillingPortal, startCheckout } from "@/lib/billing/client";
import { PLAN_KEYS, PLANS, type Plan } from "@/lib/plans/catalog";
import { comparePlans } from "@/lib/plans/entitlements";
import { creditsInWork, formatCredits, PLAN_COPY, PLAN_HIGHLIGHTS } from "@/lib/plans/pricing-content";
import { cn } from "@/lib/utils";

const FEATURED: Plan = "standard";

/** The three plans, shared by the landing page and the pricing window. */
export function PricingPlans({ compact = false }: { compact?: boolean }) {
    return (
        <div
            className={cn(
                "grid overflow-hidden rounded-2xl border border-z-line bg-z-surface",
                compact ? "md:grid-cols-3" : "lg:grid-cols-[1fr_1.15fr_1fr]"
            )}
        >
            {PLAN_KEYS.map((plan) => (
                <PlanCard key={plan} plan={plan} compact={compact} />
            ))}
        </div>
    );
}

function PlanCard({ plan, compact }: { plan: Plan; compact: boolean }) {
    const { label, price, credits } = PLANS[plan];
    const copy = PLAN_COPY[plan];
    const featured = plan === FEATURED;

    return (
        <div
            className={cn(
                "flex flex-col",
                compact ? "p-6" : "p-6 sm:p-9 lg:py-11",
                featured ? "bg-[#0d1b2e] text-[#edf3f9] dark:bg-white dark:text-black" : "text-z-ink"
            )}
        >
            <h3 className="font-display text-2xl font-medium tracking-[-0.02em]">{label}</h3>
            <p className="mt-2 text-base opacity-80">{copy.tagline}</p>
            <p className={cn("flex items-baseline gap-2", compact ? "mt-5" : "mt-8")}>
                <span
                    className={cn(
                        "font-display font-medium tracking-[-0.04em] tabular-nums",
                        compact ? "text-5xl" : "text-6xl"
                    )}
                >
                    ${price}
                </span>
                <span className="text-base opacity-80">per month</span>
            </p>

            <div className={cn("border-y border-current/20 py-4", compact ? "mt-5" : "mt-7")}>
                <p className="text-lg font-medium tabular-nums">{formatCredits(credits)} credits a month</p>
                <p className="mt-0.5 text-[15px] opacity-80">{creditsInWork(credits)}</p>
            </div>

            <div className={compact ? "mt-5" : "mt-7"}>
                <PlanAction plan={plan} featured={featured} />
            </div>

            <p className={cn("font-medium", compact ? "mt-6 text-[15px]" : "mt-8 text-base")}>{copy.includes}</p>
            <ul className={cn("flex flex-col", compact ? "mt-3 gap-2.5 text-[15px]" : "mt-4 gap-3 text-base")}>
                {PLAN_HIGHLIGHTS[plan].map((highlight) => (
                    <li key={highlight} className="flex items-start gap-3">
                        <Check aria-hidden="true" className="mt-1 size-4 shrink-0 opacity-80" />
                        {highlight}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** The one button that fits this person and this plan. */
function PlanAction({ plan, featured }: { plan: Plan; featured: boolean }) {
    const { status, openSignIn } = useSession();
    const account = useAccount(status === "signed-in");
    const [busy, setBusy] = useState(false);

    const buttonClass = cn(
        "h-12 w-full cursor-pointer rounded-lg text-base font-medium",
        featured
            ? "bg-z-accent text-z-accent-ink hover:bg-z-accent-hover"
            : "border border-z-line bg-transparent text-z-ink hover:border-z-ink/50 hover:bg-z-sunken"
    );
    const quietClass =
        "h-12 w-full rounded-lg border border-current/25 bg-transparent text-base font-medium text-inherit disabled:opacity-75";

    const leave = async (go: () => Promise<void>) => {
        setBusy(true);
        await go();
        setBusy(false);
    };

    if (status === "signed-out") {
        return (
            <Button className={buttonClass} onClick={() => openSignIn({ mode: "sign-up" })}>
                {PLAN_COPY[plan].action}
            </Button>
        );
    }
    if (status === "loading" || !account.plan) {
        return (
            <Button disabled aria-busy="true" className={quietClass}>
                {PLAN_COPY[plan].action}
            </Button>
        );
    }
    if (account.plan === plan) {
        return (
            <Button disabled className={quietClass}>
                <Check /> Your plan
            </Button>
        );
    }
    if (plan === "free") {
        // Cancelling happens on Stripe's page and takes effect when the paid month ends.
        return account.hasBilling ? (
            <Button className={buttonClass} disabled={busy} onClick={() => leave(openBillingPortal)}>
                {busy ? <Spinner /> : null}
                Manage plan
            </Button>
        ) : (
            <Button disabled className={quietClass}>
                Included in your plan
            </Button>
        );
    }
    return (
        <Button className={buttonClass} disabled={busy} aria-busy={busy} onClick={() => leave(() => startCheckout(plan))}>
            {busy ? <Spinner /> : null}
            {comparePlans(plan, account.plan) > 0 ? `Upgrade to ${PLANS[plan].label}` : `Switch to ${PLANS[plan].label}`}
        </Button>
    );
}

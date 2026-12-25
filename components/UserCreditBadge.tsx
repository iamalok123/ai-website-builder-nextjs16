"use client";

import { Zap } from "lucide-react";
import { PlanBadge } from "@/components/PlanBadge";
import { PricingModal } from "@/components/PricingModal";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccount } from "@/lib/account-store";
import { PLANS } from "@/lib/plans/catalog";
import { formatCredits } from "@/lib/plans/pricing-content";

/** The plan and balance. The monthly amount is left out when bought credits take the balance above it. */
export function UserCreditBadge() {
    const { plan, credits } = useAccount(true);
    if (!plan || credits === undefined) return <Skeleton aria-hidden="true" className="h-9 w-32 rounded-lg" />;

    const monthly = PLANS[plan].credits;
    return (
        <PricingModal>
            <span className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-z-sunken pr-1.5 pl-3 text-sm text-z-ink tabular-nums transition-colors hover:bg-z-line">
                <Zap aria-hidden="true" className="size-3.5 text-z-accent-text" />
                {formatCredits(credits)}
                {credits <= monthly ? ` / ${formatCredits(monthly)}` : ""} credits
                <PlanBadge plan={plan} className={plan === "free" ? "ml-0.5 bg-z-surface" : "ml-0.5"} />
            </span>
        </PricingModal>
    );
}

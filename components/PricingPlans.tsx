"use client";

import { useRouter } from "next/navigation";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { CheckoutButton } from "@clerk/nextjs/experimental";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PRICING_PLANS } from "@/lib/constants";
import { syncSubscriptionAfterCheckout } from "@/lib/subscription-sync";

const PLAN_ORDER: Record<string, number> = { free: 0, standard: 1, pro: 2 };

interface PricingPlansProps {
    /** Tighter spacing and type for the upgrade dialog. */
    compact?: boolean;
    onSubscribed?: () => void;
}

/** The three plans with their checkout buttons, shared by the landing page and the upgrade dialog. */
export function PricingPlans({ compact = false, onSubscribed }: PricingPlansProps) {
    const { isSignedIn, isLoaded, has, getToken } = useAuth();
    const router = useRouter();

    const activePlanKey = isSignedIn
        ? has?.({ plan: "pro" })
            ? "pro"
            : has?.({ plan: "standard" })
              ? "standard"
              : "free"
        : null;

    return (
        <div className={cn(
                "grid overflow-hidden rounded-2xl border border-z-line bg-z-surface",
                compact ? "md:grid-cols-3" : "lg:grid-cols-[1fr_1.15fr_1fr]"
            )}>
            {PRICING_PLANS.map((plan) => {
                const isActive = isSignedIn && activePlanKey === plan.key;
                const isDowngrade =
                    isSignedIn &&
                    activePlanKey !== null &&
                    !isActive &&
                    PLAN_ORDER[plan.key] < PLAN_ORDER[activePlanKey];
                const buttonLabel = isDowngrade ? "Downgrade" : plan.buttonText;
                const buttonClass = cn(
                    "h-12 w-full cursor-pointer rounded-lg text-base font-medium",
                    plan.featured
                        ? "bg-z-accent text-z-accent-ink hover:bg-z-accent-hover"
                        : "border border-z-line bg-transparent text-z-ink hover:border-z-ink/50 hover:bg-z-sunken"
                );
                const disabledClass =
                    "h-12 w-full rounded-lg border border-current/25 bg-transparent text-base font-medium text-inherit disabled:opacity-75";

                return (
                    <div
                        key={plan.key}
                        className={cn(
                            "flex flex-col",
                            compact ? "p-6" : "p-6 sm:p-9 lg:py-11",
                            plan.featured ? "bg-[#0d1b2e] text-[#edf3f9] dark:bg-white dark:text-black" : "text-z-ink"
                        )}
                    >
                        <h3 className="font-display text-2xl font-medium tracking-[-0.02em]">{plan.label}</h3>
                        <p className="mt-2 text-base opacity-80">{plan.description}</p>
                        <p className={cn("flex items-baseline gap-2", compact ? "mt-5" : "mt-8")}>
                            <span className={cn(
                                    "font-display font-medium tracking-[-0.04em] tabular-nums",
                                    compact ? "text-5xl" : "text-6xl"
                                )}>
                                ${plan.price}
                            </span>
                            <span className="text-base opacity-80">per month</span>
                        </p>

                        <div className={compact ? "mt-5" : "mt-8"}>
                            {isActive ? (
                                <Button disabled className={disabledClass}>
                                    <Check /> Current plan
                                </Button>
                            ) : !isLoaded ? (
                                <Button disabled aria-busy="true" className={disabledClass}>
                                    {plan.buttonText}
                                </Button>
                            ) : plan.price === 0 && isSignedIn ? (
                                <Button disabled className={disabledClass}>
                                    Default plan
                                </Button>
                            ) : plan.price > 0 && isSignedIn ? (
                                <CheckoutButton
                                    planId={plan.planId ?? ""}
                                    planPeriod="month"
                                    onSubscriptionComplete={() => {
                                        onSubscribed?.();
                                        void syncSubscriptionAfterCheckout(getToken).finally(() => {
                                            router.refresh();
                                        });
                                    }}
                                    checkoutProps={{
                                        appearance: { elements: { drawerRoot: { zIndex: 2000 } } },
                                    }}
                                >
                                    <Button className={buttonClass}>{buttonLabel}</Button>
                                </CheckoutButton>
                            ) : (
                                <SignInButton mode="modal">
                                    <Button className={buttonClass}>{buttonLabel}</Button>
                                </SignInButton>
                            )}
                        </div>

                        <ul className={cn("flex flex-col", compact ? "mt-6 gap-2.5 text-[15px]" : "mt-8 gap-3.5 text-base")}>
                            {plan.features.map((feature) => (
                                <li key={feature} className="flex items-start gap-3">
                                    <Check className="mt-1 size-4 shrink-0 opacity-80" />
                                    {feature}
                                </li>
                            ))}
                        </ul>
                    </div>
                );
            })}
        </div>
    );
}

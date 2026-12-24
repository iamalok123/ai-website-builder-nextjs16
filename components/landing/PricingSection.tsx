"use client";

import { useRouter } from "next/navigation";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { CheckoutButton } from "@clerk/nextjs/experimental";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PRICING_PLANS } from "@/lib/constants";
import { syncSubscriptionAfterCheckout } from "@/lib/subscription-sync";

export function PricingSection() {
    const { isSignedIn, isLoaded, has, getToken } = useAuth();
    const router = useRouter();

    const planOrder: Record<string, number> = {
        free: 0,
        standard: 1,
        pro: 2,
    };

    const activePlanKey = isSignedIn
        ? has?.({ plan: "pro" })
            ? "pro"
            : has?.({ plan: "standard" })
            ? "standard"
            : "free"
        : null;

    return (
        <section id="pricing" className="px-4 sm:px-6 pb-20 sm:pb-32 max-w-6xl mx-auto relative">
            <div className="flex flex-col items-center text-center mb-10 sm:mb-14">
                <div className="inline-flex items-center gap-2 mb-3">
                    <span className="h-px w-5 bg-linear-to-r from-transparent to-orange-500" />
                    <span className="text-xs font-semibold uppercase tracking-widest text-orange-400">
                        PRICING
                    </span>
                    <span className="h-px w-5 bg-linear-to-l from-transparent to-orange-500" />
                </div>

                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white mb-3">
                    Simple Pricing for Every Stage
                </h2>

                <p className="text-xs sm:text-sm text-zinc-400 max-w-md leading-relaxed">
                    Start free with starter credits. Upgrade when you&apos;re ready for higher capacity
                    and AI agent editing.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-7 items-stretch">
                {PRICING_PLANS.map((plan) => {
                    const isActive = isSignedIn && activePlanKey === plan.key;
                    const isDowngrade =
                        isSignedIn &&
                        activePlanKey !== null &&
                        !isActive &&
                        planOrder[plan.key] < planOrder[activePlanKey];

                    const buttonLabel = isDowngrade ? "Downgrade" : plan.buttonText || "Get Started";

                    return (
                        <div
                            key={plan.key}
                            className={cn(
                                "relative group flex flex-col justify-between rounded-3xl border p-6 sm:p-8 transition-all duration-300 overflow-visible backdrop-blur-2xl",
                                plan.featured
                                    ? "border-orange-500/40 bg-linear-to-b from-surface-raised/95 via-surface-panel/95 to-surface-canvas/95 shadow-[0_15px_50px_rgba(249,115,22,0.18)] hover:shadow-[0_25px_60px_rgba(249,115,22,0.28)] hover:border-orange-500/60 md:-translate-y-2 z-10"
                                    : "border-white/10 bg-surface-canvas/90 hover:border-zinc-700/90 hover:bg-surface-panel hover:-translate-y-1.5 shadow-2xl hover:shadow-[0_20px_50px_rgba(0,0,0,0.8)]"
                            )}
                        >
                            {plan.featured && (
                                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 z-20">
                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-400/50 bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 px-4 py-1 text-[10px] font-extrabold text-white tracking-widest uppercase shadow-[0_0_20px_rgba(249,115,22,0.45)]">
                                        Popular Plan
                                    </span>
                                </div>
                            )}

                            <div>
                                <div className="flex items-center justify-between gap-2 mb-2 pt-1">
                                    <h3 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                                        {plan.label}
                                    </h3>
                                    {isActive && (
                                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold">
                                            Active
                                        </span>
                                    )}
                                </div>

                                <p className="text-xs text-zinc-400 leading-relaxed mb-6 min-h-9.5">
                                    {plan.description}
                                </p>

                                <div className="flex items-baseline gap-1.5 mb-6">
                                    <span className="text-4xl sm:text-5xl font-black text-white tracking-tight drop-shadow-xs">
                                        ${plan.price}
                                    </span>
                                    <span className="text-xs text-zinc-400 font-medium tracking-wide">
                                        /month
                                    </span>
                                </div>

                                <div className="mb-8">
                                    {isActive ? (
                                        <Button
                                            disabled
                                            className="w-full h-11 rounded-xl text-xs font-semibold opacity-50 cursor-not-allowed border border-zinc-800 bg-transparent text-zinc-400"
                                            variant="ghost"
                                        >
                                            ✓ Current plan
                                        </Button>
                                    ) : !isLoaded ? (
                                        <Button
                                            disabled
                                            className="w-full h-11 rounded-xl text-xs font-semibold opacity-50 cursor-wait border border-zinc-800 bg-transparent text-zinc-400"
                                            variant="ghost"
                                        >
                                            Loading...
                                        </Button>
                                    ) : plan.price === 0 ? (
                                        isSignedIn ? (
                                            <Button
                                                disabled
                                                className="w-full h-11 rounded-xl text-xs font-semibold opacity-50 cursor-not-allowed border border-zinc-800 bg-transparent text-zinc-400"
                                                variant="ghost"
                                            >
                                                Default plan
                                            </Button>
                                        ) : (
                                            <SignInButton mode="modal">
                                                <Button
                                                    className="w-full h-11 rounded-xl text-xs font-semibold border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-200 hover:text-white transition-all cursor-pointer"
                                                    variant="ghost"
                                                >
                                                    {buttonLabel}
                                                </Button>
                                            </SignInButton>
                                        )
                                    ) : isSignedIn ? (
                                        <CheckoutButton
                                            planId={plan.planId}
                                            planPeriod="month"
                                            onSubscriptionComplete={() => {
                                                void syncSubscriptionAfterCheckout(getToken).finally(() => {
                                                    router.refresh();
                                                });
                                            }}
                                            checkoutProps={{
                                                appearance: {
                                                    elements: {
                                                        drawerRoot: {
                                                            zIndex: 2000,
                                                        },
                                                    },
                                                },
                                            }}
                                        >
                                            <Button
                                                className={cn(
                                                    "w-full h-11 rounded-xl text-xs font-extrabold transition-all cursor-pointer",
                                                    plan.featured
                                                        ? "bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 hover:from-orange-400 hover:to-amber-500 text-white shadow-[0_0_25px_rgba(249,115,22,0.35)] hover:shadow-[0_0_35px_rgba(249,115,22,0.5)] border-0"
                                                        : "border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-200 hover:text-white"
                                                )}
                                                variant="ghost"
                                            >
                                                {buttonLabel}
                                            </Button>
                                        </CheckoutButton>
                                    ) : (
                                        <SignInButton mode="modal">
                                            <Button
                                                className={cn(
                                                    "w-full h-11 rounded-xl text-xs font-extrabold transition-all cursor-pointer",
                                                    plan.featured
                                                        ? "bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 hover:from-orange-400 hover:to-amber-500 text-white shadow-[0_0_25px_rgba(249,115,22,0.35)] hover:shadow-[0_0_35px_rgba(249,115,22,0.5)] border-0"
                                                        : "border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-200 hover:text-white"
                                                )}
                                                variant="ghost"
                                            >
                                                {buttonLabel}
                                            </Button>
                                        </SignInButton>
                                    )}
                                </div>

                                <div>
                                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-400 mb-4">
                                        Features:
                                    </p>
                                    <div className="space-y-3">
                                        {plan.features.map((f) => (
                                            <div
                                                key={f}
                                                className="flex items-center gap-3 text-xs text-zinc-300 font-medium"
                                            >
                                                <div
                                                    className={cn(
                                                        "h-4.5 w-4.5 rounded-full shrink-0 flex items-center justify-center transition-colors",
                                                        plan.featured
                                                            ? "border border-orange-500/40 bg-orange-500/15 text-orange-400 shadow-[0_0_10px_rgba(249,115,22,0.2)]"
                                                            : "border border-zinc-700/80 bg-zinc-800/80 text-zinc-300"
                                                    )}
                                                >
                                                    <Check
                                                        className={cn(
                                                            "h-3 w-3 stroke-[2.5]",
                                                            plan.featured ? "text-orange-400" : "text-zinc-300"
                                                        )}
                                                    />
                                                </div>
                                                <span className="leading-snug">{f}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth, SignInButton } from "@clerk/nextjs";
import { CheckoutButton } from "@clerk/nextjs/experimental";
import { ArrowRight, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogTrigger,
} from "@/components/ui/dialog";
import { PRICING_PLANS } from "@/lib/constants";
import { syncSubscriptionAfterCheckout } from "@/lib/subscription-sync";


interface PricingModalProps {
    children: React.ReactNode;
    reason?: "credits" | "upgrade";
}

function useSafeAuth() {
    try {
        return useAuth();
    } catch {
        return {
            isLoaded: false,
            isSignedIn: false,
            userId: null,
            sessionId: null,
            actor: null,
            orgId: null,
            orgRole: null,
            orgSlug: null,
            has: () => false,
            signOut: async () => {},
            getToken: async () => null,
        };
    }
}

export function PricingModal({
    children,
    reason = "upgrade",
}: PricingModalProps) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const { isSignedIn, isLoaded, has, getToken } = useSafeAuth();

    const title =
        reason === "credits" ? "You're out of credits" : "Upgrade your plan";
    const description =
        reason === "credits"
            ? "You've used all your credits. Upgrade to keep building."
            : "Choose a plan that fits how much you build.";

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
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger className={"cursor-pointer"}>{children}</DialogTrigger>
            <DialogContent className="border-white/10 bg-[#0b0b0f] p-0 text-white sm:max-w-5xl max-h-[90dvh] overflow-y-auto">
                <DialogHeader className="px-6 pt-6 pb-2">
                    <DialogTitle className="font-semibold text-xl tracking-tight text-white/90">
                        <span className="bg-linear-to-r from-white via-orange-200 to-orange-500 bg-clip-text text-3xl sm:text-4xl font-extrabold tracking-tight text-transparent">
                            {title}
                        </span>
                    </DialogTitle>
                    <DialogDescription className="text-sm text-zinc-400">
                        {description}
                    </DialogDescription>
                </DialogHeader>

                <div className="grid grid-cols-1 gap-3 px-6 pb-6 sm:grid-cols-3">
                    {PRICING_PLANS.map((plan) => {
                        const isActive = isSignedIn && activePlanKey === plan.key;
                        const isDowngrade =
                            isSignedIn &&
                            activePlanKey !== null &&
                            !isActive &&
                            planOrder[plan.key] < planOrder[activePlanKey];

                        return (
                            <div
                                key={plan.key}
                                className={cn(
                                    "relative flex flex-col rounded-2xl border p-5 transition-colors",
                                    plan.featured
                                        ? "border-orange-500/50 bg-orange-500/5 shadow-[0_0_30px_rgba(249,115,22,0.12)]"
                                        : "border-white/12 bg-surface-canvas"
                                )}
                            >
                                {/* Most popular pill */}
                                {plan.featured && (
                                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                                        <span className="rounded-full border border-orange-500/30 bg-surface-canvas px-3 py-1 text-[11px] font-medium text-orange-400">
                                            Most popular
                                        </span>
                                    </div>
                                )}

                                {/* Plan name + active badge */}
                                <div className="mb-1 flex items-center gap-2">
                                    <p className="text-sm font-semibold text-white/90">
                                        {plan.label}
                                    </p>
                                    {isActive && (
                                        <span className="rounded-full border border-orange-500/25 bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium text-orange-300">
                                            Active
                                        </span>
                                    )}
                                </div>

                                {/* Description */}
                                <p className="mb-6 text-xs leading-relaxed text-zinc-400">
                                    {plan.description}
                                </p>

                                {/* Price */}
                                <div className="mb-1 flex items-baseline gap-1">
                                    <span className="font-bold text-4xl tracking-tight">
                                        {plan.price === 0 ? (
                                            <span className="text-white/90">$0</span>
                                        ) : (
                                            <span className="bg-linear-to-r from-amber-300 via-orange-400 to-orange-500 bg-clip-text text-transparent">
                                                ${plan.price}
                                            </span>
                                        )}
                                    </span>
                                    {plan.price > 0 && (
                                        <span className="text-sm text-zinc-400">/mo</span>
                                    )}
                                </div>
                                <p className="mb-6 text-xs text-zinc-500">
                                    {plan.price === 0 ? "Always free" : "Only billed monthly"}
                                </p>

                                {/* Feature list */}
                                <div className="mb-8 space-y-3 border-t border-white/6 pt-6">
                                    {plan.features.map((f) => (
                                        <div key={f} className="flex items-center gap-2.5">
                                            <div
                                                className={cn(
                                                    "flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
                                                    plan.featured ? "bg-orange-500/15" : "bg-white/8"
                                                )}
                                            >
                                                <Check
                                                    className={cn(
                                                        "h-2.5 w-2.5",
                                                        plan.featured ? "text-orange-400" : "text-white/50"
                                                    )}
                                                />
                                            </div>
                                            <span className="text-xs text-zinc-300">{f}</span>
                                        </div>
                                    ))}
                                </div>

                                {/* CTA button */}
                                <div className="mt-auto">
                                    {isActive ? (
                                        <Button
                                            disabled
                                            className="w-full rounded-full text-sm font-semibold opacity-50 cursor-not-allowed border border-white/10 bg-transparent text-white/60"
                                            variant="ghost"
                                        >
                                            ✓ Current plan
                                        </Button>
                                    ) : !isLoaded ? (
                                        <Button
                                            disabled
                                            className="w-full rounded-full text-sm font-semibold opacity-50 cursor-wait border border-white/10 bg-transparent text-white/60"
                                            variant="ghost"
                                        >
                                            Loading...
                                        </Button>
                                    ) : plan.price === 0 ? (
                                        isSignedIn ? (
                                            <Button
                                                disabled
                                                className="w-full rounded-full text-sm font-semibold opacity-50 cursor-not-allowed border border-white/10 bg-transparent text-white/60"
                                                variant="ghost"
                                            >
                                                Default plan
                                            </Button>
                                        ) : (
                                            <SignInButton mode="modal">
                                                <Button
                                                    className="w-full rounded-full text-sm font-semibold border border-white/10 bg-transparent text-white/60 hover:bg-white/6 hover:text-white/90"
                                                    variant="ghost"
                                                >
                                                    Get started free
                                                    <ArrowRight className="h-3.5 w-3.5" />
                                                </Button>
                                            </SignInButton>
                                        )
                                    ) : isSignedIn ? (
                                        <CheckoutButton
                                            planId={plan.planId}
                                            planPeriod="month"
                                            onSubscriptionComplete={() => {
                                                setOpen(false);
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
                                                    "w-full rounded-full text-sm font-semibold transition-all",
                                                    plan.featured
                                                        ? "bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 text-white hover:from-orange-400 hover:to-amber-500 shadow-[0_0_20px_rgba(249,115,22,0.3)] active:scale-95 border-0"
                                                        : "border border-white/10 bg-transparent text-white/60 hover:bg-white/6 hover:text-white/90"
                                                )}
                                                variant="ghost"
                                            >
                                                {isDowngrade ? "Downgrade" : "Upgrade"}
                                                <ArrowRight className="h-3.5 w-3.5" />
                                            </Button>
                                        </CheckoutButton>
                                    ) : (
                                        <SignInButton mode="modal">
                                            <Button
                                                className={cn(
                                                    "w-full rounded-full text-sm font-semibold transition-all",
                                                    plan.featured
                                                        ? "bg-linear-to-r from-orange-500 via-amber-500 to-orange-600 text-white hover:from-orange-400 hover:to-amber-500 shadow-[0_0_20px_rgba(249,115,22,0.3)] active:scale-95 border-0"
                                                        : "border border-white/10 bg-transparent text-white/60 hover:bg-white/6 hover:text-white/90"
                                                )}
                                                variant="ghost"
                                            >
                                                Upgrade
                                                <ArrowRight className="h-3.5 w-3.5" />
                                            </Button>
                                        </SignInButton>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </DialogContent>
        </Dialog>
    );
}

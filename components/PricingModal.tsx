"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CreditPacks } from "@/components/CreditPacks";
import { PricingPlans } from "@/components/PricingPlans";
import { useSession } from "@/components/auth/session-context";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAccount } from "@/lib/account-store";
import { PLANS } from "@/lib/plans/catalog";
import { FEATURES } from "@/lib/plans/entitlements";
import { formatCredits, PRICE_SUMMARY } from "@/lib/plans/pricing-content";
import { closePricing, openPricing, usePricingDialog, type PricingReason } from "@/lib/pricing-dialog";

/** Opens the pricing window when its content is clicked. */
export function PricingModal({ children, reason = "upgrade" }: { children: ReactNode; reason?: PricingReason }) {
    return (
        <button type="button" aria-haspopup="dialog" className="cursor-pointer" onClick={() => openPricing(reason)}>
            {children}
        </button>
    );
}

function heading(reason: PricingReason): { title: string; description: string } {
    if (reason === "credits") return { title: "Add credits", description: `Add credits or upgrade to keep building. ${PRICE_SUMMARY}` };
    if (reason === "upgrade") return { title: "Plans and credits", description: PRICE_SUMMARY };
    const { label, requires } = FEATURES[reason];
    return {
        title: `${label} ${label.endsWith("s") ? "come" : "comes"} with ${PLANS[requires].label}`,
        description: requires === "standard" ? "Included in Standard and Pro." : "Included in Pro.",
    };
}

/** Rendered once, next to the page. */
export function PricingDialog() {
    const { open, reason } = usePricingDialog();
    const { status, openSignIn } = useSession();
    const account = useAccount(status === "signed-in");
    const pathname = usePathname();
    const { title, description } = heading(reason);
    const packsFirst = reason === "credits";

    useEffect(() => closePricing, [pathname]);

    return (
        <Dialog open={open} onOpenChange={(next) => !next && closePricing()}>
            <DialogContent className="max-h-[90dvh] gap-6 overflow-y-auto rounded-2xl bg-z-canvas p-5 text-z-ink sm:max-w-5xl sm:p-7">
                <DialogHeader>
                    <DialogTitle className="pr-8 font-display text-3xl font-medium tracking-[-0.03em]">{title}</DialogTitle>
                    <DialogDescription className="max-w-[70ch] text-base text-z-muted">{description}</DialogDescription>
                    {account.plan && account.credits !== undefined ? (
                        <p className="text-base tabular-nums">
                            You&apos;re on {PLANS[account.plan].label} with {formatCredits(account.credits)} credits
                            {account.purchasedCredits ? `, ${formatCredits(account.purchasedCredits)} of them bought` : ""}.
                        </p>
                    ) : null}
                    {status === "signed-out" ? (
                        <p className="text-base">
                            Already have a plan?{" "}
                            <button
                                type="button"
                                onClick={() => {
                                    closePricing();
                                    openSignIn();
                                }}
                                className="cursor-pointer font-medium underline underline-offset-4 hover:text-z-accent-text"
                            >
                                Log in
                            </button>
                        </p>
                    ) : null}
                </DialogHeader>
                {packsFirst ? <CreditPacks /> : null}
                <PricingPlans compact />
                {packsFirst ? null : <CreditPacks />}
            </DialogContent>
        </Dialog>
    );
}

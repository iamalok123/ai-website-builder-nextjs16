"use client";

import { useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogTrigger,
} from "@/components/ui/dialog";
import { PricingPlans } from "@/components/PricingPlans";

interface PricingModalProps {
    children: React.ReactNode;
    reason?: "credits" | "upgrade";
}

export function PricingModal({ children, reason = "upgrade" }: PricingModalProps) {
    const [open, setOpen] = useState(false);
    const outOfCredits = reason === "credits";

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger className="cursor-pointer">{children}</DialogTrigger>
            <DialogContent className="max-h-[90dvh] gap-5 overflow-y-auto rounded-2xl bg-z-canvas p-5 text-z-ink sm:max-w-5xl sm:p-7">
                <DialogHeader>
                    <DialogTitle className="font-display text-3xl font-medium tracking-[-0.03em]">
                        {outOfCredits ? "You're out of credits" : "Upgrade your plan"}
                    </DialogTitle>
                    <DialogDescription className="text-base text-z-muted">
                        {outOfCredits
                            ? "Upgrade to keep building. One credit is one generation."
                            : "Choose a plan that fits how much you build."}
                    </DialogDescription>
                </DialogHeader>
                <PricingPlans compact onSubscribed={() => setOpen(false)} />
            </DialogContent>
        </Dialog>
    );
}

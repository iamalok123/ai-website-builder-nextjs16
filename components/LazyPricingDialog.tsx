"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { usePricingDialog } from "@/lib/pricing-dialog";

const PricingDialog = dynamic(() => import("@/components/PricingModal").then((m) => m.PricingDialog), { ssr: false });

/** Downloads the pricing window the first time it is opened, and keeps it so closing can animate. */
export function LazyPricingDialog() {
    const { open } = usePricingDialog();
    const [used, setUsed] = useState(false);
    if (open && !used) setUsed(true);
    return open || used ? <PricingDialog /> : null;
}

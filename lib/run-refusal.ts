"use client";

import { toast } from "sonner";
import { FEATURES, type Feature } from "@/lib/plans/entitlements";
import { openPricing } from "@/lib/pricing-dialog";

export function refuseForCredits(needed: number, available: number) {
    toast.error(`This needs ${needed} credits and you have ${available}.`);
    openPricing("credits");
}

/** Explains why the server refused a run, and offers the plan or credits that would allow it. */
export async function explainRefusal(response: Response, fallback: string): Promise<void> {
    const data = await response.json().catch(() => null);
    toast.error(data?.message || data?.error || fallback);
    if (data?.code === "INSUFFICIENT_CREDITS") openPricing("credits");
    if (data?.code === "UPGRADE_REQUIRED") openPricing(data.feature in FEATURES ? (data.feature as Feature) : "upgrade");
}

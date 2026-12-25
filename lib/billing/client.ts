"use client";

import { toast } from "sonner";
import type { ProductKey } from "@/lib/plans/catalog";

/** Leaves for Stripe. Resolves only when that did not work, so buttons can unlock again. */
async function goTo(endpoint: string, body: object): Promise<void> {
    try {
        const response = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const data = await response.json().catch(() => null);
        if (response.ok && typeof data?.url === "string") {
            window.location.assign(data.url);
            await new Promise((resolve) => setTimeout(resolve, 10_000));
            return;
        }
        toast.error(data?.message || "Couldn't open the payment page. Please try again.");
    } catch {
        toast.error("Couldn't connect. Check your internet and try again.");
    }
}

const here = () => `${window.location.pathname}${window.location.search}`;

export const startCheckout = (product: ProductKey) => goTo("/api/billing/checkout", { product, returnTo: here() });
export const openBillingPortal = () => goTo("/api/billing/portal", { returnTo: here() });

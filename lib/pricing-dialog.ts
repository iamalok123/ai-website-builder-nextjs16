"use client";

import { useSyncExternalStore } from "react";
import type { Feature } from "@/lib/plans/entitlements";

/** One pricing window for the whole app, so any locked control can open it. */
export type PricingReason = "credits" | "upgrade" | Feature;

interface PricingState {
    open: boolean;
    reason: PricingReason;
}

const CLOSED: PricingState = { open: false, reason: "upgrade" };
let state = CLOSED;
const listeners = new Set<() => void>();

const set = (next: PricingState) => {
    state = next;
    listeners.forEach((listener) => listener());
};

export const openPricing = (reason: PricingReason = "upgrade") => set({ open: true, reason });
export const closePricing = () => set({ ...state, open: false });

export function usePricingDialog(): PricingState {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        () => state,
        () => CLOSED
    );
}

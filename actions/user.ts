"use server";

import { getViewer } from "@/lib/auth/viewer";
import type { Plan } from "@/lib/plans/catalog";

export interface UserCreditInfo {
    credits: number;
    /** The part of `credits` that was bought and never expires. */
    purchasedCredits: number;
    plan: Plan;
    /** Shows the link to invoices and cards. */
    hasBilling: boolean;
    name?: string | null;
    email?: string | null;
}

export async function getUserCreditInfo(): Promise<UserCreditInfo | null> {
    try {
        const viewer = await getViewer();
        if (!viewer) return null;
        const { credits, purchasedCredits, plan, hasBilling, name, email } = viewer;
        return { credits, purchasedCredits, plan, hasBilling, name, email };
    } catch (error) {
        console.error("getUserCreditInfo error:", error);
        return null;
    }
}

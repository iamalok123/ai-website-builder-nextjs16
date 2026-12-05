"use client";

import { getUserCreditInfo, type UserCreditInfo } from "@/actions/user";

export const SUBSCRIPTION_UPDATED_EVENT = "zephyre:subscription-updated";

/**
 * Forces Clerk's session JWT claims to refresh, syncs Postgres credits/plan via
 * `getUserCreditInfo()`, and broadcasts the latest plan state across client widgets.
 */
export async function syncSubscriptionAfterCheckout(
    getToken?: ((options?: { skipCache?: boolean }) => Promise<string | null>) | null
): Promise<UserCreditInfo | null> {
    try {
        if (typeof getToken === "function") {
            await getToken({ skipCache: true }).catch(() => null);
        }
        const info = await getUserCreditInfo();
        if (info && typeof window !== "undefined") {
            window.dispatchEvent(
                new CustomEvent<UserCreditInfo>(SUBSCRIPTION_UPDATED_EVENT, { detail: info })
            );
        }
        return info;
    } catch {
        return null;
    }
}

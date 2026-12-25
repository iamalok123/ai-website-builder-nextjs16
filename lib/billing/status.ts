/** Stripe subscription states that keep plan features on. `past_due` stays on while Stripe retries the card. */
export const ENTITLING_STATUSES = ["active", "trialing", "past_due"] as const;

export function isEntitling(status: string): boolean {
    return (ENTITLING_STATUSES as readonly string[]).includes(status);
}

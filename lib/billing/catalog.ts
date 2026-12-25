import "server-only";
import type Stripe from "stripe";
import { CREDIT_PACKS, isPackKey, PLANS, PRODUCT_KEYS, type PaidPlan, type ProductKey } from "@/lib/plans/catalog";
import { getStripe } from "@/lib/billing/stripe";

/**
 * Connects our price list to Stripe. Missing products are created on first use, found
 * again by a fixed name. A new price gets a new version, so old subscribers keep theirs.
 */
const VERSION = "v1";

export function lookupKey(product: ProductKey): string {
    return isPackKey(product) ? `zephyre_${product}_${VERSION}` : `zephyre_${product}_monthly_${VERSION}`;
}

/** Works for every version of a plan's price. */
export function planFromLookupKey(key: string | null | undefined): PaidPlan | null {
    const match = /^zephyre_(standard|pro)_monthly_v\d+$/.exec(key ?? "");
    return match ? (match[1] as PaidPlan) : null;
}

export function amountCents(product: ProductKey): number {
    return (isPackKey(product) ? CREDIT_PACKS[product].price : PLANS[product].price) * 100;
}

function productName(product: ProductKey): string {
    return isPackKey(product) ? `${CREDIT_PACKS[product].credits} Zephyre credits` : `Zephyre ${PLANS[product].label}`;
}

let cache: { prices: Map<ProductKey, Stripe.Price>; expiresAt: number } | undefined;
let loading: Promise<Map<ProductKey, Stripe.Price>> | undefined;

async function loadPrices(): Promise<Map<ProductKey, Stripe.Price>> {
    const stripe = getStripe();
    const found = await stripe.prices.list({ lookup_keys: PRODUCT_KEYS.map(lookupKey), active: true, limit: 20 });
    const prices = new Map<ProductKey, Stripe.Price>();
    for (const product of PRODUCT_KEYS) {
        const key = lookupKey(product);
        const price =
            found.data.find((p) => p.lookup_key === key) ??
            (await stripe.prices.create(
                {
                    currency: "usd",
                    unit_amount: amountCents(product),
                    lookup_key: key,
                    ...(isPackKey(product) ? {} : { recurring: { interval: "month" as const } }),
                    product_data: { name: productName(product) },
                },
                { idempotencyKey: `price:${key}` }
            ));
        if (price.unit_amount !== amountCents(product) || price.currency !== "usd") {
            throw new Error(`Stripe price ${key} does not match the price shown to customers`);
        }
        prices.set(product, price);
    }
    cache = { prices, expiresAt: Date.now() + 10 * 60 * 1000 };
    return prices;
}

export async function getPrice(product: ProductKey): Promise<Stripe.Price> {
    const prices =
        cache && cache.expiresAt > Date.now()
            ? cache.prices
            : await (loading ??= loadPrices().finally(() => {
                  loading = undefined;
              }));
    return prices.get(product)!;
}

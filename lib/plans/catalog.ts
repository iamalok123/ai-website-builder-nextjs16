/**
 * Single source of truth for plans, credit packs and action prices.
 * Safe to import in the browser: it contains no secrets and no server code.
 */

export const PLAN_KEYS = ["free", "standard", "pro"] as const;
export type Plan = (typeof PLAN_KEYS)[number];
export type PaidPlan = Exclude<Plan, "free">;

export const PLANS: Record<Plan, { label: string; credits: number; price: number }> = {
    free: { label: "Free", credits: 100, price: 0 },
    standard: { label: "Standard", credits: 500, price: 15 },
    pro: { label: "Pro", credits: 1500, price: 29 },
};

/** Credits charged for one successful run. Repairs inside a run are included. */
export const ACTION_COST = { new_site: 10, polish: 5, change: 4, fix: 2 } as const;
export type CreditAction = keyof typeof ACTION_COST;
/** A run of the builder. The repair it does by itself, when a fresh build crashes in the preview, is free. */
export type RunAction = CreditAction | "auto_fix";
export const costOf = (action: RunAction): number => (action === "auto_fix" ? 0 : ACTION_COST[action]);
/** How long after a build it may still be repaired for free, and how often a day. */
export const AUTO_FIX_WINDOW_MS = 10 * 60 * 1000;
export const AUTO_FIXES_PER_DAY = 10;
export const MIN_ACTION_COST = Math.min(...Object.values(ACTION_COST));
/** The error-fix price holds for this many fixes in a row on a project. The next one costs a change. */
export const FIXES_IN_A_ROW = 3;
/** Stopping before any code appears is always free. After that, this many stops a day are. */
export const FREE_STOPS_PER_DAY = 3;
/** Failed runs are always free. After this many that already showed code in a day, new builds pause. */
export const MAX_FAILED_RUNS_PER_DAY = 10;
/** Below this balance the app gently offers more credits. */
export const LOW_CREDIT_THRESHOLD = 20;

export const PACK_KEYS = ["pack_3", "pack_5", "pack_10", "pack_20"] as const;
export type PackKey = (typeof PACK_KEYS)[number];

/** Bought credits never expire. Every pack is worth less per dollar than Standard. */
export const CREDIT_PACKS: Record<PackKey, { price: number; credits: number }> = {
    pack_3: { price: 3, credits: 80 },
    pack_5: { price: 5, credits: 140 },
    pack_10: { price: 10, credits: 300 },
    pack_20: { price: 20, credits: 640 },
};

export type ProductKey = PaidPlan | PackKey;
export const PRODUCT_KEYS = ["standard", "pro", ...PACK_KEYS] as const satisfies readonly ProductKey[];

export function toPlan(value: string | null | undefined): Plan {
    return PLAN_KEYS.find((key) => key === value) ?? "free";
}

export function isPackKey(value: string): value is PackKey {
    return (PACK_KEYS as readonly string[]).includes(value);
}

/**
 * Picks the price of a build. `savedFileCount` must come from the database, never
 * from the request, so a client cannot claim a cheaper action.
 */
export function classifyRun(input: { savedFileCount: number; isErrorReport: boolean }): CreditAction {
    if (input.savedFileCount === 0) return "new_site";
    return input.isErrorReport ? "fix" : "change";
}

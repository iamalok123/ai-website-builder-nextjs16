import { describe, expect, it } from "vitest";
import { CREDIT_PACKS, PACK_KEYS, PLAN_KEYS, PLANS } from "@/lib/plans/catalog";
import { comparePlans, FEATURES, hasFeature, PLAN_LIMITS, upgradeMessage, type Feature } from "@/lib/plans/entitlements";
import { COMPARISON, PLAN_HIGHLIGHTS } from "@/lib/plans/pricing-content";

describe("plans", () => {
    it("never give less for more money", () => {
        for (let i = 1; i < PLAN_KEYS.length; i++) {
            const [low, high] = [PLAN_KEYS[i - 1], PLAN_KEYS[i]];
            expect(comparePlans(high, low)).toBeGreaterThan(0);
            expect(PLANS[high].credits).toBeGreaterThan(PLANS[low].credits);
            for (const limit of ["versions", "concurrentBuilds", "queuePriority"] as const) {
                expect(PLAN_LIMITS[high][limit]).toBeGreaterThan(PLAN_LIMITS[low][limit]);
            }
        }
    });

    it("keep Standard a better deal than any pack, and Pro better than Standard", () => {
        const perDollar = (plan: "standard" | "pro") => PLANS[plan].credits / PLANS[plan].price;
        expect(perDollar("pro")).toBeGreaterThan(perDollar("standard"));
        for (const pack of PACK_KEYS) {
            expect(CREDIT_PACKS[pack].credits / CREDIT_PACKS[pack].price).toBeLessThan(perDollar("standard"));
        }
    });

    it("show every gated feature in the comparison, exactly as the server enforces it", () => {
        for (const key of Object.keys(FEATURES) as Feature[]) {
            const row = COMPARISON.find((r) => r.label === FEATURES[key].label);
            expect(row, key).toBeDefined();
            for (const plan of PLAN_KEYS) expect(row!.values[plan]).toBe(hasFeature(plan, key));
            expect(upgradeMessage(key)).toContain(PLANS[FEATURES[key].requires].label);
        }
        for (const plan of PLAN_KEYS) {
            expect(PLAN_HIGHLIGHTS[plan].join(" ")).toContain(`${PLAN_LIMITS[plan].versions} saved versions`);
        }
    });
});

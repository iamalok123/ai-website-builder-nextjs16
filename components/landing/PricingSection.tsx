import { CreditPacks } from "@/components/CreditPacks";
import { PlanComparison } from "@/components/PlanComparison";
import { PricingPlans } from "@/components/PricingPlans";
import { PRICE_SUMMARY } from "@/lib/plans/pricing-content";

export function PricingSection() {
    return (
        <section id="pricing" className="mx-auto max-w-330 px-4 pb-24 text-z-ink sm:px-8 sm:pb-36">
            <div className="mb-10 grid gap-5 sm:mb-14 lg:grid-cols-2 lg:items-end">
                <h2 className="z-h2">Start free, upgrade when you build more</h2>
                <p className="max-w-[48ch] text-lg leading-relaxed text-z-muted lg:justify-self-end">
                    {PRICE_SUMMARY}
                </p>
            </div>

            <PricingPlans />
            <PlanComparison />
            <div className="mt-10">
                <CreditPacks />
            </div>
        </section>
    );
}

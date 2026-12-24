import { PricingPlans } from "@/components/PricingPlans";

export function PricingSection() {
    return (
        <section id="pricing" className="mx-auto max-w-330 px-4 pb-24 text-z-ink sm:px-8 sm:pb-36">
            <div className="mb-10 grid gap-5 sm:mb-14 lg:grid-cols-2 lg:items-end">
                <h2 className="z-h2">Start free, upgrade when you build more</h2>
                <p className="max-w-[48ch] text-lg leading-relaxed text-z-muted lg:justify-self-end">
                    One credit is one generation. Every plan includes the live preview and ZIP export.
                </p>
            </div>

            <PricingPlans />
        </section>
    );
}

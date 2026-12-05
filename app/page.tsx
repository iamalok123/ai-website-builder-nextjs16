import { HeroPromptSection } from "@/components/landing/HeroPromptSection";
import { ShowcaseSection } from "@/components/landing/ShowcaseSection";
import { FeaturesSection } from "@/components/landing/FeaturesSection";
import { HowItWorksSection } from "@/components/landing/HowItWorksSection";
import { PricingSection } from "@/components/landing/PricingSection";
import { FaqSection } from "@/components/landing/FaqSection";
import { CtaAndFooterSection } from "@/components/landing/CtaAndFooterSection";

export default function Home() {
    return (
        <main className="min-h-screen bg-black text-white selection:bg-orange-500/30 selection:text-orange-200 overflow-x-clip w-full relative">
            <HeroPromptSection />
            <ShowcaseSection />
            <FeaturesSection />
            <HowItWorksSection />
            <PricingSection />
            <FaqSection />
            <CtaAndFooterSection />
        </main>
    );
}

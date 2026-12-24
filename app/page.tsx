import { HeroSection } from "@/components/landing/HeroSection";
import { BuildDemo } from "@/components/landing/BuildDemo";
import { FeaturesSection } from "@/components/landing/FeaturesSection";
import { HowItWorksSection } from "@/components/landing/HowItWorksSection";
import { ExamplesSection } from "@/components/landing/ExamplesSection";
import { PricingSection } from "@/components/landing/PricingSection";
import { FaqSection } from "@/components/landing/FaqSection";
import { CtaAndFooterSection } from "@/components/landing/CtaAndFooterSection";
import { FloatingPrompt } from "@/components/landing/FloatingPrompt";

export default function Home() {
    return (
        <div className="z-page min-h-screen w-full overflow-x-clip bg-z-canvas font-text text-z-ink">
            <HeroSection />
            <BuildDemo />
            <FeaturesSection />
            <HowItWorksSection />
            <ExamplesSection />
            <PricingSection />
            <FaqSection />
            <CtaAndFooterSection />
            <FloatingPrompt />
        </div>
    );
}

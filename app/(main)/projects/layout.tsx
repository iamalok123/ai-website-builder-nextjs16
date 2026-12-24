import { PromptComposer } from "@/components/landing/PromptComposer";
import { WindRibbon } from "@/components/landing/WindRibbon";

/** The prompt box lives in the layout, so it is usable at once and stays put while the list loads. */
export default function ProjectsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    return (
        <>
            <section className="relative isolate overflow-hidden px-4 pt-26 pb-12 sm:px-8 sm:pt-32 sm:pb-16">
                <WindRibbon path="projects" className="-z-10" />
                <h1 className="text-center font-display text-[clamp(2rem,5vw,3.5rem)] leading-[1.06] font-medium tracking-[-0.03em] text-balance">
                    What will you build next?
                </h1>
                <div className="mx-auto mt-7 max-w-2xl sm:mt-9">
                    <PromptComposer full />
                </div>
            </section>
            <section aria-label="Your projects" className="mx-auto max-w-330 px-4 pb-24 sm:px-8">
                {children}
            </section>
        </>
    );
}

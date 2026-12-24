"use client";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { FAQS } from "@/lib/data";

export function FaqSection() {
    return (
        <section
            id="faq"
            className="mx-auto grid max-w-330 gap-10 px-5 pb-24 text-z-ink sm:px-8 sm:pb-36 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20"
        >
            <h2 className="z-h2 self-start lg:sticky lg:top-32">Questions people ask first</h2>
            {/* Closed answers stay in the page, so search engines and find-in-page still reach them. */}
            <Accordion hiddenUntilFound className="border-y">
                {FAQS.map(({ question, answer }) => (
                    <AccordionItem key={question} value={question}>
                        <AccordionTrigger className="items-center gap-6 py-5.5 text-lg hover:no-underline sm:text-xl **:data-[slot=accordion-trigger-icon]:size-5">
                            {question}
                        </AccordionTrigger>
                        <AccordionContent className="max-w-[64ch] pb-7 text-[17px] leading-relaxed text-pretty text-muted-foreground">
                            {answer}
                        </AccordionContent>
                    </AccordionItem>
                ))}
            </Accordion>
        </section>
    );
}

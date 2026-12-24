import { Plus } from "lucide-react";
import { FAQS } from "@/lib/data";

export function FaqSection() {
    return (
        <section
            id="faq"
            className="mx-auto grid max-w-330 gap-10 px-5 pb-24 text-z-ink sm:px-8 sm:pb-36 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20"
        >
            <h2 className="z-h2 self-start lg:sticky lg:top-32">Questions people ask first</h2>
            <div className="border-t border-z-line">
                {FAQS.map(({ question, answer }) => (
                    <details key={question} name="faq" className="z-faq group border-b border-z-line">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-md py-5.5 text-lg font-medium sm:text-xl">
                            {question}
                            <Plus className="size-5 shrink-0 text-z-muted transition-transform duration-500 ease-out-expo group-open:rotate-45" />
                        </summary>
                        <p className="max-w-[64ch] pb-7 text-[17px] leading-relaxed text-pretty text-z-muted">
                            {answer}
                        </p>
                    </details>
                ))}
            </div>
        </section>
    );
}

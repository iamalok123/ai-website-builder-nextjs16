"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { FAQS } from "@/lib/data";

export function FaqSection() {
    const [openFaq, setOpenFaq] = useState<number | null>(0);

    return (
        <section id="faq" className="relative mx-auto mb-20 sm:mb-32 max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col items-start text-left mb-8 sm:mb-12">
                <div className="inline-flex items-center gap-2 mb-3">
                    <span className="h-px w-5 bg-linear-to-r from-transparent to-orange-500" />
                    <span className="text-xs font-semibold uppercase tracking-widest text-orange-400">
                        FAQ
                    </span>
                    <span className="h-px w-5 bg-linear-to-l from-transparent to-orange-500" />
                </div>

                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white mb-3">
                    Frequently Asked Questions
                </h2>

                <p className="text-xs sm:text-sm text-zinc-400 max-w-xl">
                    Everything you need to know before building your website with AI.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 items-start">
                {FAQS.map((faq, index) => {
                    const isOpen = openFaq === index;
                    return (
                        <div
                            key={index}
                            onClick={() => setOpenFaq(isOpen ? null : index)}
                            className={cn(
                                "relative rounded-2xl border p-5 sm:p-6 transition-all duration-300 cursor-pointer select-none",
                                isOpen
                                    ? "border-orange-500/35 bg-surface-panel shadow-[0_0_35px_rgba(249,115,22,0.1)]"
                                    : "border-zinc-800/80 bg-surface-canvas/90 hover:border-zinc-700/80 hover:bg-[#0c0d14]"
                            )}
                        >
                            <div className="flex items-center justify-between gap-4">
                                <h3
                                    className={cn(
                                        "text-sm sm:text-base font-bold transition-colors leading-snug",
                                        isOpen ? "text-white" : "text-zinc-200"
                                    )}
                                >
                                    {faq.question}
                                </h3>
                                <div
                                    className={cn(
                                        "h-7 w-7 rounded-lg shrink-0 flex items-center justify-center transition-all",
                                        isOpen
                                            ? "bg-orange-500/10 text-orange-400 border border-orange-500/30"
                                            : "bg-zinc-800/60 text-zinc-400 border border-zinc-700/50"
                                    )}
                                >
                                    {isOpen ? (
                                        <Minus className="h-4 w-4 text-orange-400" />
                                    ) : (
                                        <Plus className="h-4 w-4" />
                                    )}
                                </div>
                            </div>

                            {isOpen && (
                                <p className="mt-3 text-xs sm:text-sm text-zinc-400 leading-relaxed pt-2.5 border-t border-zinc-800/40">
                                    {faq.answer}
                                </p>
                            )}
                        </div>
                    );
                })}
            </div>
        </section>
    );
}

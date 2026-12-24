import { STEPS } from "@/lib/data";

export function HowItWorksSection() {
    return (
        <section
            id="how-it-works"
            className="mx-auto grid max-w-330 gap-12 px-5 pb-24 text-z-ink sm:px-8 sm:pb-36 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20"
        >
            <div className="self-start lg:sticky lg:top-32">
                <h2 className="z-h2">From prompt to project in four steps</h2>
                <a
                    href="#hero"
                    className="mt-7 inline-flex h-12 items-center rounded-lg bg-z-ink px-5 text-base font-medium text-z-canvas transition-colors hover:bg-z-ink/85"
                >
                    Write a prompt
                </a>
            </div>

            <ol className="relative">
                {/* The line fills as you scroll, in browsers that support scroll timelines. */}
                <span aria-hidden="true" className="absolute top-3 bottom-8 left-3.25 w-1 rounded-full bg-z-line" />
                <span aria-hidden="true" className="z-progress absolute top-3 bottom-8 left-3.25 w-1 rounded-full" />
                {STEPS.map((step, index) => (
                    <li key={step.label} className="relative pb-14 pl-14 last:pb-0 sm:pl-18">
                        <span className="absolute top-0.5 left-0 grid size-7.5 place-items-center rounded-full bg-z-ink text-[15px] font-medium text-z-canvas tabular-nums">
                            {index + 1}
                        </span>
                        <h3 className="font-display text-2xl leading-tight font-medium tracking-[-0.02em] sm:text-3xl">
                            {step.label}
                        </h3>
                        <p className="mt-3 max-w-[54ch] text-[17px] leading-relaxed text-pretty text-z-muted">
                            {step.desc}
                        </p>
                    </li>
                ))}
            </ol>
        </section>
    );
}

"use client";

import { useRef } from "react";
import { Check, FileArchive, FileCode, Folder } from "lucide-react";
import { cn } from "@/lib/utils";
import { useInView } from "./useInView";

const DIFF = [
    { kind: "same", text: 'const isOverdue = task.dueDate && task.status !== "done"' },
    { kind: "same", text: "  && new Date(task.dueDate) < today;" },
    { kind: "remove", text: '<span className="text-muted-foreground">' },
    { kind: "add", text: '<span className={isOverdue ? "text-rose-600"' },
    { kind: "add", text: '  : "text-muted-foreground"}>' },
] as const;

const CHECKS = [
    { name: "Icons", detail: "Every icon name exists in the library" },
    { name: "Imports", detail: "Every import points to a real file" },
    { name: "Packages", detail: "Looked up on npm before they are installed" },
];

const TREE = [
    { name: "src", depth: 0, folder: true },
    { name: "components", depth: 1, folder: true },
    { name: "TaskCard.jsx", depth: 2 },
    { name: "TaskModal.jsx", depth: 2 },
    { name: "App.jsx", depth: 1 },
    { name: "package.json", depth: 0 },
];

/** Plays a panel's animation once it has been scrolled to. */
function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const inView = useInView(ref, 0.4);
    return (
        <article ref={ref} data-play={inView} className={cn("z-panel overflow-hidden rounded-2xl", className)}>
            {children}
        </article>
    );
}

function PanelText({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div>
            <h3 className="font-display text-2xl leading-tight font-medium tracking-[-0.02em] text-balance sm:text-3xl">
                {title}
            </h3>
            <p className="mt-3 max-w-[46ch] text-[17px] leading-relaxed text-pretty text-z-ink/80">{children}</p>
        </div>
    );
}

export function FeaturesSection() {
    return (
        <section id="features" className="mx-auto max-w-330 px-4 pb-24 text-z-ink sm:px-8 sm:pb-36">
            <div className="mb-10 grid gap-5 sm:mb-14 lg:grid-cols-2 lg:items-end">
                <h2 className="z-h2">The first version is only the start</h2>
                <p className="max-w-[52ch] text-lg leading-relaxed text-z-muted lg:justify-self-end">
                    Keep talking to it, open the code, or do both. Your project stays one ordinary codebase the
                    whole way through.
                </p>
            </div>

            <div className="grid gap-4 sm:gap-5 lg:grid-cols-12">
                <Panel className="grid gap-8 bg-z-sky p-6 sm:p-10 lg:col-span-12 lg:grid-cols-2 lg:items-center lg:gap-14 lg:p-14">
                    <PanelText title="Change it by asking">
                        Say what should be different and Zephyre edits the files that need it. Every change becomes
                        a version you can go back to.
                    </PanelText>
                    <div className="min-w-0">
                        <p className="z-rise ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-z-ink px-4 py-3 text-base text-z-canvas">
                            Show overdue dates in red
                        </p>
                        <div className="z-rise mt-4 overflow-hidden rounded-xl bg-z-surface [--d:250ms]">
                            <p className="flex items-center gap-2 border-b border-z-line px-4 py-3 text-sm text-z-muted">
                                <FileCode className="size-4" /> components/TaskCard.jsx
                            </p>
                            <pre className="overflow-x-auto py-3 font-mono text-[13px] leading-7 [font-variant-ligatures:none]">
                                {DIFF.map((line, index) => (
                                    <code
                                        key={line.text}
                                        className={cn(
                                            "block w-max min-w-full px-4",
                                            line.kind === "add" && "z-diff-add bg-z-good/14",
                                            line.kind === "remove" && "bg-z-accent/14 text-z-muted line-through"
                                        )}
                                        style={{ "--d": `${500 + index * 160}ms` } as React.CSSProperties}
                                    >
                                        <span aria-hidden="true" className="mr-3 inline-block w-2 no-underline">
                                            {line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}
                                        </span>
                                        {line.text}
                                    </code>
                                ))}
                            </pre>
                        </div>
                    </div>
                </Panel>

                <Panel className="flex flex-col justify-between gap-10 border border-z-line bg-z-surface p-6 sm:p-10 lg:col-span-7">
                    <PanelText title="Checked before you see it">
                        AI sometimes invents things that do not exist. Zephyre looks for the usual mistakes in the
                        code itself and repairs them before the preview starts.
                    </PanelText>
                    <ul className="divide-y divide-z-line border-y border-z-line">
                        {CHECKS.map((check, index) => (
                            <li
                                key={check.name}
                                className="flex items-center gap-4 py-4"
                                style={{ "--d": `${200 + index * 320}ms` } as React.CSSProperties}
                            >
                                <span className="z-check grid size-6 shrink-0 place-items-center rounded-full bg-z-good text-z-surface">
                                    <Check className="size-3.5" strokeWidth={3} />
                                </span>
                                <span className="flex min-w-0 flex-col sm:flex-row sm:gap-4">
                                    <span className="w-24 shrink-0 text-[17px] font-medium">{check.name}</span>
                                    <span className="text-base text-z-muted">{check.detail}</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </Panel>

                <Panel className="flex flex-col justify-between gap-10 bg-z-butter p-6 text-z-ink [--z-canvas:#edf3f9] [--z-ink:#0d1b2e] dark:[--z-canvas:#ffffff] dark:[--z-ink:#000000] sm:p-10 lg:col-span-5">
                    <PanelText title="The code is yours">
                        Read and edit every file in the browser, then download the project and run it anywhere.
                    </PanelText>
                    <div>
                        <ul className="flex flex-col gap-2.5 text-base">
                            {TREE.map((item, index) => (
                                <li
                                    key={item.name}
                                    className="z-rise flex items-center gap-2.5"
                                    style={
                                        {
                                            paddingLeft: item.depth * 22,
                                            "--d": `${index * 70}ms`,
                                        } as React.CSSProperties
                                    }
                                >
                                    {item.folder ? <Folder className="size-4" /> : <FileCode className="size-4" />}
                                    {item.name}
                                </li>
                            ))}
                        </ul>
                        <p className="z-rise mt-6 flex items-center gap-3 rounded-xl bg-z-ink px-4 py-3.5 text-base text-z-canvas [--d:520ms]">
                            <FileArchive className="size-5" /> taskflow-board.zip
                        </p>
                    </div>
                </Panel>
            </div>

            <p className="mt-8 max-w-[70ch] text-[17px] leading-relaxed text-z-muted">
                You can also attach screenshots and mockups for it to follow, let it research a topic on the web
                first, or ask for a Python app instead of React.
            </p>
        </section>
    );
}

import Image from "next/image";
import Link from "next/link";
import { NAV_LINKS } from "@/lib/data";
import { PromptComposer } from "./PromptComposer";
import { WindRibbon } from "./WindRibbon";

const FOOTER_LINKS = [
    { title: "Product", links: NAV_LINKS.map(({ id, label }) => ({ href: `#${id}`, label })) },
    {
        title: "Workspace",
        links: [
            { href: "/workspace", label: "New project" },
            { href: "/projects", label: "Your projects" },
            { href: "/sign-in", label: "Log in" },
            { href: "/sign-up", label: "Create an account" },
        ],
    },
    {
        title: "Connect",
        links: [
            { href: "https://github.com/iamalok123", label: "GitHub" },
            { href: "https://x.com/_alok_h", label: "X" },
        ],
    },
];

export function CtaAndFooterSection() {
    return (
        <>
            <section id="cta" className="relative isolate overflow-hidden py-24 text-z-ink sm:py-36">
                <WindRibbon path="close" className="-z-10" />
                <div className="mx-auto max-w-2xl px-4 text-center sm:px-8">
                    <h2 className="z-h2">What do you want to build?</h2>
                    <div className="mt-10">
                        <PromptComposer />
                    </div>
                </div>
            </section>

            <footer className="border-t border-z-line text-z-ink">
                <div className="mx-auto grid max-w-330 gap-12 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_2fr]">
                    <div>
                        <Image src="/logo.svg" alt="Zephyre" width={68} height={26} className="h-8 w-auto" />
                        <p className="mt-5 max-w-[34ch] text-base leading-relaxed text-balance text-z-muted">
                            Describe an app, see it running, keep the code.
                        </p>
                    </div>
                    <div className="grid grid-cols-2 gap-10 sm:grid-cols-3">
                        {FOOTER_LINKS.map(({ title, links }) => (
                            <div key={title}>
                                <h3 className="text-base font-medium">{title}</h3>
                                <ul className="mt-3">
                                    {links.map(({ href, label }) => {
                                        const external = href.startsWith("https:");
                                        return (
                                            <li key={label}>
                                                <Link
                                                    href={href}
                                                    {...(external
                                                        ? { target: "_blank", rel: "noopener noreferrer" }
                                                        : {})}
                                                    className="inline-block py-1.5 text-base text-z-muted transition-colors hover:text-z-ink"
                                                >
                                                    {label}
                                                </Link>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))}
                    </div>
                </div>
                <p className="mx-auto max-w-330 px-5 pb-28 text-[15px] text-z-muted sm:px-8 sm:pb-10">
                    © 2026 Zephyre AI. All rights reserved. Made by Alok Hotta.{" "}
                    <Link href="/privacy" className="inline-block py-1.5 text-z-ink underline underline-offset-4">
                        Privacy policy
                    </Link>
                </p>
            </footer>
        </>
    );
}

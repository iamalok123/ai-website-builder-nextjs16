import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
    title: "Privacy policy - Zephyre",
    description: "What Zephyre stores, who processes it, and how to have it deleted.",
};

const SERVICES: Array<{ name: string; use: string }> = [
    { name: "Google Gemini", use: "Reads your prompts, attachments and project code to write and check your app" },
    { name: "E2B", use: "Runs your app in a cloud sandbox so you can preview it" },
    { name: "Tavily", use: "Searches the web when you turn on Search or start research" },
    { name: "Supabase", use: "Stores accounts, projects and uploaded images" },
    { name: "Render", use: "Hosts this website" },
    { name: "Clerk", use: "Signs people in, and is being replaced by our own sign-in" },
    { name: "Google and GitHub", use: "Confirm who you are when you choose to continue with them" },
    { name: "Gmail", use: "Sends confirmation and password emails if you sign up with an email address" },
    { name: "Stripe", use: "Handles payments and card details" },
    { name: "Arcjet", use: "Checks requests, including your IP address, for bots and abuse" },
    { name: "Inngest", use: "Runs background tasks and records how long builds take" },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="mt-12 space-y-4">
            <h2 className="font-display text-2xl font-medium tracking-[-0.02em] text-z-ink">{title}</h2>
            {children}
        </section>
    );
}

function Outside({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-z-ink underline underline-offset-4">
            {children}
        </a>
    );
}

export default function PrivacyPage() {
    return (
        <div className="z-page min-h-dvh bg-z-canvas px-5 pt-32 pb-24 text-z-ink sm:px-8 sm:pt-40">
            <article className="mx-auto max-w-[68ch] text-[17px] leading-relaxed text-pretty text-z-muted">
                <h1 className="font-display text-4xl font-medium tracking-[-0.03em] text-z-ink sm:text-5xl">Privacy policy</h1>
                <p className="mt-4">Last updated 25 December 2026</p>
                <p className="mt-8">
                    Zephyre turns a written description into a working app. This page explains what we store to do that, who
                    helps us process it, and how to have it deleted. We don&apos;t sell your data or show ads.
                </p>

                <Section title="What we store">
                    <ul className="list-disc space-y-2 pl-5">
                        <li>
                            <strong className="font-medium text-z-ink">Your account:</strong> name, email address and profile
                            picture. If you choose a password, we store only a scrambled version of it.
                        </li>
                        <li>
                            <strong className="font-medium text-z-ink">Your projects:</strong> prompts, chat messages,
                            instructions, attached files, generated code and saved versions.
                        </li>
                        <li>
                            <strong className="font-medium text-z-ink">Your plan:</strong> credits, how they were used, and
                            payment records. Card details go straight to Stripe and never reach us.
                        </li>
                        <li>
                            <strong className="font-medium text-z-ink">Security and performance:</strong> the IP address and
                            browser type of your sign-ins, how much AI each build used, and how long it took.
                        </li>
                    </ul>
                </Section>

                <Section title="When you continue with Google or GitHub">
                    <p>
                        We receive your name, email address, profile picture and an ID that identifies your account. We use
                        them only to create your account and sign you in. We can&apos;t read your email, files, contacts or
                        repositories, and we never see your password.
                    </p>
                </Section>

                <Section title="What to keep out of a prompt">
                    <p>
                        Prompts, attachments and code are sent to Google Gemini. We use its free service, so Google may use
                        that content to improve its products, and people at Google may review it. Don&apos;t include
                        passwords, personal details about other people, or anything confidential. Google explains this in the{" "}
                        <Outside href="https://ai.google.dev/gemini-api/terms">Gemini API terms</Outside>.
                    </p>
                    <p>
                        Uploaded images and live previews have long, hard-to-guess web addresses. Anyone who has the address
                        can open them.
                    </p>
                </Section>

                <Section title="Services that process data for us">
                    <dl className="divide-y divide-z-line border-y border-z-line">
                        {SERVICES.map(({ name, use }) => (
                            <div key={name} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
                                <dt className="font-medium text-z-ink">{name}</dt>
                                <dd>{use}</dd>
                            </div>
                        ))}
                    </dl>
                    <p>These companies may process data in countries other than yours.</p>
                </Section>

                <Section title="Cookies and browser storage">
                    <p>
                        We use cookies to keep you signed in and to protect sign-in. Your browser also remembers small things
                        such as your theme, panel size and an unsent prompt. We don&apos;t use advertising cookies.
                    </p>
                </Section>

                <Section title="How long we keep it, and deleting it">
                    <p>
                        We keep your data while you have an account. Deleting a project removes its chat, code and saved
                        versions. Images go too, unless a copy of the project still uses them.
                    </p>
                    <p>
                        You can ask for a copy of your data, a correction, or the deletion of your account. We may need to keep
                        payment and credit records where the law requires it, or to resolve a dispute.
                    </p>
                </Section>

                <Section title="Contact">
                    <p>
                        Zephyre is made by Alok Hotta. For anything about your data, send a direct message on{" "}
                        <Outside href="https://x.com/_alok_h">X</Outside>. Please don&apos;t post personal details publicly.
                    </p>
                </Section>

                <Section title="Changes">
                    <p>If this policy changes, we&apos;ll update this page and the date at the top.</p>
                </Section>
            </article>
        </div>
    );
}

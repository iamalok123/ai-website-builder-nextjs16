"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** Shown inside the normal page frame when any page fails, for example while the database is away. */
export default function PageError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
    useEffect(() => {
        console.error("Page error:", error);
    }, [error]);

    return (
        <div className="z-page flex min-h-dvh flex-col items-center justify-center bg-z-canvas px-5 text-center text-z-ink">
            <h1 className="z-h2">This page could not load</h1>
            <p className="mt-4 max-w-md text-lg leading-relaxed text-z-muted">
                Something went wrong on our side. Your projects and credits are safe. Please try again in a moment.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-2">
                <Button onClick={() => retry()} className="h-12 cursor-pointer rounded-lg px-5 text-base">
                    Try again
                </Button>
                {/* A full load, because the running page may be what broke. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a
                    href="/"
                    className="inline-flex h-12 items-center rounded-lg border border-z-line px-5 text-base font-medium transition-colors hover:border-z-ink/50 hover:bg-z-sunken"
                >
                    Go to the home page
                </a>
            </div>
            {error?.digest ? <p className="mt-6 font-mono text-xs text-z-muted">Reference: {error.digest}</p> : null}
        </div>
    );
}

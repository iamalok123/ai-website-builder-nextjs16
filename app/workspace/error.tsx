"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

interface WorkspaceErrorProps {
    error: Error & { digest?: string };
    retry: () => void;
}

export default function WorkspaceError({ error, retry }: WorkspaceErrorProps) {
    useEffect(() => {
        console.error("Workspace error caught by boundary:", error);
    }, [error]);

    return (
        <div className="z-page grid min-h-dvh place-items-center bg-z-canvas p-5 text-z-ink">
            <div className="w-full max-w-lg">
                <h1 className="font-display text-3xl font-medium tracking-[-0.03em] text-balance sm:text-4xl">
                    This workspace could not open
                </h1>
                <p className="mt-3 text-lg leading-relaxed text-z-muted">
                    Your project files and messages are saved. Try again, or open it from your projects.
                </p>

                <div className="mt-6 rounded-xl border border-z-line bg-z-surface p-4 font-mono text-xs leading-relaxed text-z-muted">
                    <p className="wrap-anywhere">{error?.message || "An unexpected error occurred."}</p>
                    {error?.digest && <p className="mt-2 text-z-ink">Reference: {error.digest}</p>}
                </div>

                <div className="mt-6 flex flex-wrap gap-2">
                    <Button
                        onClick={() => retry()}
                        className="h-11 cursor-pointer rounded-lg px-5 text-base"
                    >
                        Try again
                    </Button>
                    <Link
                        href="/projects"
                        className="inline-flex h-11 items-center rounded-lg border border-z-line px-5 text-base font-medium transition-colors hover:border-z-ink/50 hover:bg-z-sunken"
                    >
                        Your projects
                    </Link>
                </div>
            </div>
        </div>
    );
}

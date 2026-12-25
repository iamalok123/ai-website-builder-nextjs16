"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { inAppBrowser } from "@/lib/auth/in-app-browser";

const never = () => () => {};

/** Shown inside apps such as LinkedIn and Instagram, where Google refuses to sign people in. */
export function InAppNotice({ path, emailWorks }: { path: string; emailWorks: boolean }) {
    const app = useSyncExternalStore(never, () => inAppBrowser(navigator.userAgent), () => null);
    const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
    if (!app) return null;

    const link = new URL(path, window.location.origin).toString();
    const copy = () =>
        Promise.resolve()
            .then(() => navigator.clipboard.writeText(link))
            .then(
                () => setCopied("yes"),
                () => setCopied("failed")
            );

    return (
        <div role="note" className="flex flex-col items-start gap-3 rounded-lg bg-z-sunken px-4 py-3 text-[15px]">
            <p>
                <strong className="font-medium">Open this page in your browser.</strong> You&apos;re inside {app === "another" ? "another app" : `the ${app} app`},
                where Google often blocks its login. Use the app&apos;s menu and choose to open it in Chrome or Safari
                {emailWorks ? ", or use your email and password below" : ""}.
            </p>
            <Button variant="outline" onClick={() => void copy()} className="h-9 rounded-lg bg-z-surface">
                {copied === "yes" ? "Link copied" : "Copy link"}
            </Button>
            {copied === "failed" ? <p className="break-all select-all">{link}</p> : null}
        </div>
    );
}

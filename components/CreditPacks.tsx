"use client";

import { useState } from "react";
import { useSession } from "@/components/auth/session-context";
import { Spinner } from "@/components/ui/spinner";
import { startCheckout } from "@/lib/billing/client";
import { CREDIT_PACKS, PACK_KEYS, type PackKey } from "@/lib/plans/catalog";

/** One-off credits. The server sets the price; this only names the pack. */
export function CreditPacks() {
    const { status, openSignIn } = useSession();
    const [busy, setBusy] = useState<PackKey | null>(null);

    const buy = async (pack: PackKey) => {
        if (status !== "signed-in") {
            openSignIn();
            return;
        }
        setBusy(pack);
        await startCheckout(pack);
        setBusy(null);
    };

    return (
        <section aria-labelledby="credit-packs">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
                <h3 id="credit-packs" className="font-display text-xl font-medium tracking-[-0.02em]">
                    Add credits
                </h3>
                <p className="text-[15px] text-z-muted">They never expire and are used after your monthly credits.</p>
            </div>
            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {PACK_KEYS.map((pack) => {
                    const { price, credits } = CREDIT_PACKS[pack];
                    return (
                        <li key={pack}>
                            <button
                                type="button"
                                onClick={() => buy(pack)}
                                disabled={busy !== null || status === "loading"}
                                aria-busy={busy === pack}
                                aria-label={`Buy ${credits} credits for $${price}`}
                                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-z-line bg-z-surface px-4 py-3 text-left transition-colors hover:border-z-ink/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-z-accent-text disabled:cursor-default disabled:opacity-60"
                            >
                                <span>
                                    <span className="block text-lg font-medium tabular-nums">{credits}</span>
                                    <span className="block text-sm text-z-muted">credits</span>
                                </span>
                                {busy === pack ? (
                                    <Spinner />
                                ) : (
                                    <span className="font-display text-xl tabular-nums">${price}</span>
                                )}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

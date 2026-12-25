"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const TRIES = 10;

/** Checks again every 3 seconds while a payment is being confirmed. */
export function BillingRefresher() {
    const router = useRouter();
    useEffect(() => {
        let tries = 0;
        const timer = setInterval(() => {
            router.refresh();
            if (++tries >= TRIES) clearInterval(timer);
        }, 3000);
        return () => clearInterval(timer);
    }, [router]);
    return null;
}

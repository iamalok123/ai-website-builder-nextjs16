'use client';

import React, { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import { PricingModal } from './PricingModal';
import { PLANS } from '@/lib/constants';
import { Plan } from '@/types/plans';
import { getUserCreditInfo, type UserCreditInfo } from '@/actions/user';
import { SUBSCRIPTION_UPDATED_EVENT } from '@/lib/subscription-sync';

export function UserCreditBadge() {
    const [user, setUser] = useState<UserCreditInfo | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let isMounted = true;
        getUserCreditInfo()
            .then((data) => {
                if (isMounted && data) {
                    setUser(data);
                }
            })
            .catch(() => {})
            .finally(() => {
                if (isMounted) setLoading(false);
            });

        const handleSubscriptionUpdated = (event: Event) => {
            const detail = (event as CustomEvent<UserCreditInfo | undefined>).detail;
            if (isMounted && detail) {
                setUser((prev) => ({ ...(prev ?? {}), ...detail }));
            }
        };

        window.addEventListener(SUBSCRIPTION_UPDATED_EVENT, handleSubscriptionUpdated);
        return () => {
            isMounted = false;
            window.removeEventListener(SUBSCRIPTION_UPDATED_EVENT, handleSubscriptionUpdated);
        };
    }, []);

    if (loading) {
        return (
            <span
                aria-hidden="true"
                className="inline-flex h-8 w-28 items-center rounded-lg bg-z-sunken px-3.5 animate-pulse"
            />
        );
    }

    if (!user) return null;

    return (
        <PricingModal>
            <span
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-z-sunken px-3 text-sm tabular-nums text-z-ink transition-colors hover:bg-z-line cursor-pointer"
            >
                <Zap className="h-3.5 w-3.5 text-z-accent-text" />
                <span>{user.credits}</span>
                <span>/ {PLANS[user.plan as Plan]?.credits || 10} Credits</span>
            </span>
        </PricingModal>
    );
}

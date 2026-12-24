'use client'

import React, { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { Menu, X, Zap } from 'lucide-react'
import { Show, SignInButton, SignUpButton, UserButton, useUser } from '@clerk/nextjs'
import { Button } from './ui/button'
import { PricingModal } from './PricingModal'
import { PLANS } from '@/lib/constants'
import { NAV_LINKS } from '@/lib/data'
import { Plan } from '@/types/plans'
import { getUserCreditInfo, type UserCreditInfo } from '@/actions/user'
import { SUBSCRIPTION_UPDATED_EVENT } from '@/lib/subscription-sync'

interface MobileHeaderMenuProps {
    user?: {
        name?: string | null
        email?: string | null
        credits: number
        plan: string
    } | null
}

export const MobileHeaderMenu = ({ user: initialUser }: MobileHeaderMenuProps) => {
    const [isOpen, setIsOpen] = useState(false)
    const triggerRef = useRef<HTMLButtonElement>(null)
    const { user: clerkUser, isSignedIn } = useUser()
    const [syncedUser, setSyncedUser] = useState<UserCreditInfo | null>(null)

    const user = syncedUser ?? initialUser ?? null;

    useEffect(() => {
        if (!isOpen || !isSignedIn || user) return;
        getUserCreditInfo()
            .then((data) => {
                if (data) setSyncedUser(data);
            })
            .catch(() => {});
    }, [isOpen, isSignedIn, user]);

    useEffect(() => {
        const handleSubscriptionUpdated = (event: Event) => {
            const detail = (event as CustomEvent<UserCreditInfo | undefined>).detail;
            if (detail) {
                setSyncedUser((prev) => ({ ...(prev ?? {}), ...detail }));
            }
        };
        window.addEventListener(SUBSCRIPTION_UPDATED_EVENT, handleSubscriptionUpdated);
        return () => {
            window.removeEventListener(SUBSCRIPTION_UPDATED_EVENT, handleSubscriptionUpdated);
        };
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setIsOpen(false);
            triggerRef.current?.focus();
        };
        // The panel only exists below this width, so close it when the window grows past it.
        const desktop = window.matchMedia('(min-width: 1024px)');
        const onResize = () => desktop.matches && setIsOpen(false);
        document.addEventListener('keydown', onKeyDown);
        desktop.addEventListener('change', onResize);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            desktop.removeEventListener('change', onResize);
        };
    }, [isOpen]);

    const displayName = user?.name || clerkUser?.fullName || clerkUser?.firstName || 'My Account'
    const displayEmail = user?.email || clerkUser?.primaryEmailAddress?.emailAddress || ''

    return (
        <div className="flex items-center lg:hidden">
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                aria-label={isOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={isOpen}
                aria-controls="mobile-menu"
                className="grid size-10 cursor-pointer place-items-center rounded-lg text-z-ink transition-colors hover:bg-z-sunken"
            >
                {isOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>

            {isOpen && (
                <>
                    <div
                        className="fixed inset-0 top-16 z-40 bg-black/45 animate-in fade-in duration-200"
                        onClick={() => setIsOpen(false)}
                        aria-hidden="true"
                    />

                    <div
                        id="mobile-menu"
                        className="fixed inset-x-0 top-16 z-50 max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-z-line bg-z-canvas px-5 pt-3 pb-6 text-z-ink animate-in fade-in slide-in-from-top-2 duration-300 sm:px-8"
                    >
                        <ul className="flex flex-col">
                            {NAV_LINKS.map(({ id, label }) => (
                                <li key={id} className="border-b border-z-line">
                                    <Link
                                        href={`/#${id}`}
                                        onClick={() => setIsOpen(false)}
                                        className="block py-3.5 font-display text-xl"
                                    >
                                        {label}
                                    </Link>
                                </li>
                            ))}
                        </ul>

                        <div className="mt-6 flex flex-col gap-3">
                            <Show when="signed-in">
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        <UserButton />
                                        <div className="flex min-w-0 flex-col">
                                            <span className="truncate text-sm font-medium">{displayName}</span>
                                            {displayEmail && (
                                                <span className="truncate text-xs text-z-muted">
                                                    {displayEmail}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {user && (
                                        <PricingModal>
                                            <span className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-z-sunken px-3 text-sm tabular-nums">
                                                <Zap className="size-3.5 text-z-accent-text" />
                                                {user.credits} / {PLANS[user?.plan as Plan]?.credits || 10} credits
                                            </span>
                                        </PricingModal>
                                    )}
                                </div>

                                <Link
                                    href="/projects"
                                    onClick={() => setIsOpen(false)}
                                    className="flex h-12 items-center justify-center rounded-lg bg-z-ink text-base font-medium text-z-canvas"
                                >
                                    Projects
                                </Link>
                            </Show>

                            <Show when="signed-out">
                                <SignUpButton mode="modal">
                                    <Button className="h-12 w-full rounded-lg bg-z-ink text-base text-z-canvas hover:bg-z-ink/85">
                                        Start free
                                    </Button>
                                </SignUpButton>
                                <SignInButton mode="modal">
                                    <Button
                                        variant="ghost"
                                        className="h-12 w-full rounded-lg border border-z-line text-base text-z-ink hover:bg-z-sunken hover:text-z-ink"
                                    >
                                        Log in
                                    </Button>
                                </SignInButton>
                            </Show>
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}

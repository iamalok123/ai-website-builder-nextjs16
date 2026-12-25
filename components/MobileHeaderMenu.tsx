'use client'

import React, { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { Menu, X } from 'lucide-react'
import { NAV_LINKS } from '@/lib/data'
import { useSession, type AuthMode } from './auth/session-context'
import { UserMenu } from './auth/UserMenu'
import { Button } from './ui/button'
import { UserCreditBadge } from './UserCreditBadge'

export const MobileHeaderMenu = () => {
    const [isOpen, setIsOpen] = useState(false)
    const triggerRef = useRef<HTMLButtonElement>(null)
    const { status, name, email, openSignIn } = useSession()

    const signIn = (mode: AuthMode) => {
        setIsOpen(false);
        openSignIn({ mode });
    };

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

    return (
        <div className="flex items-center lg:hidden">
            <Button
                ref={triggerRef}
                variant="ghost"
                size="icon-lg"
                onClick={() => setIsOpen(!isOpen)}
                aria-label={isOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={isOpen}
                aria-controls="mobile-menu"
            >
                {isOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </Button>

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
                            {status === 'signed-in' ? (
                                <>
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex min-w-0 items-center gap-2.5">
                                            <UserMenu />
                                            <div className="flex min-w-0 flex-col">
                                                <span className="truncate text-sm font-medium">{name || 'My account'}</span>
                                                <span className="truncate text-xs text-z-muted">{email}</span>
                                            </div>
                                        </div>
                                        <UserCreditBadge />
                                    </div>

                                    <Link
                                        href="/projects"
                                        onClick={() => setIsOpen(false)}
                                        className="flex h-12 items-center justify-center rounded-lg bg-z-ink text-base font-medium text-z-canvas"
                                    >
                                        Projects
                                    </Link>
                                </>
                            ) : null}

                            {status === 'signed-out' ? (
                                <>
                                    <Button
                                        onClick={() => signIn('sign-up')}
                                        className="h-12 w-full rounded-lg bg-z-ink text-base text-z-canvas hover:bg-z-ink/85"
                                    >
                                        Start free
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        onClick={() => signIn('sign-in')}
                                        className="h-12 w-full rounded-lg border border-z-line text-base text-z-ink hover:bg-z-sunken hover:text-z-ink"
                                    >
                                        Log in
                                    </Button>
                                </>
                            ) : null}
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}

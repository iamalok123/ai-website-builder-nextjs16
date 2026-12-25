'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import React, { useEffect, useState } from 'react'
import { NAV_LINKS } from '@/lib/data'
import { cn } from '@/lib/utils'
import { useSession } from './auth/session-context'
import { UserMenu } from './auth/UserMenu'
import { Button } from './ui/button'
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList } from './ui/navigation-menu'
import { UserCreditBadge } from './UserCreditBadge'
import { MobileHeaderMenu } from './MobileHeaderMenu'
import { ThemeToggle } from './ThemeToggle'

/** Tracks whether the page has scrolled and which landing section is being read. */
function useScrollState(isLanding: boolean) {
    const [scrolled, setScrolled] = useState(false)
    const [activeId, setActiveId] = useState<string | null>(null)

    useEffect(() => {
        let frame = 0
        const read = () => {
            frame = 0
            setScrolled(window.scrollY > 12)
            if (!isLanding) return
            const line = window.innerHeight * 0.4
            const current = NAV_LINKS.map(({ id }) => document.getElementById(id)).filter((el) => {
                if (!el) return false
                const rect = el.getBoundingClientRect()
                return rect.top <= line && rect.bottom > line
            })
            setActiveId(current[0]?.id ?? null)
        }
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(read)
        }
        onScroll()
        window.addEventListener('scroll', onScroll, { passive: true })
        return () => {
            cancelAnimationFrame(frame)
            window.removeEventListener('scroll', onScroll)
        }
    }, [isLanding])

    return { scrolled, activeId: isLanding ? activeId : null }
}

const Header = () => {
    const pathname = usePathname()
    const { status, openSignIn } = useSession()
    const { scrolled, activeId } = useScrollState(pathname === '/')

    if (pathname?.startsWith('/workspace')) {
        return null
    }

    return (
        <header
            className={cn(
                'fixed inset-x-0 top-0 z-50 border-b font-text transition-colors duration-300',
                scrolled ? 'border-z-line bg-z-canvas' : 'border-transparent bg-transparent'
            )}
        >
            <nav
                aria-label="Main"
                className="mx-auto flex h-16 max-w-330 items-center justify-between gap-6 px-5 sm:px-8"
            >
                <Link href="/" aria-label="Zephyre home" className="shrink-0 rounded-md">
                    <Image
                        src="/logo.svg"
                        alt="Zephyre"
                        width={68}
                        height={26}
                        className="h-7 w-auto"
                        loading="eager"
                    />
                </Link>

                <NavigationMenu render={<div />} className="hidden lg:flex">
                    <NavigationMenuList className="gap-1">
                        {NAV_LINKS.map(({ id, label }) => (
                            <NavigationMenuItem key={id}>
                                <NavigationMenuLink
                                    active={activeId === id}
                                    render={<Link href={`/#${id}`} />}
                                    className="z-nav-link relative px-3 py-2 text-[15px] text-muted-foreground hover:bg-transparent hover:text-foreground focus:bg-transparent data-active:text-foreground data-[active=true]:bg-transparent data-[active=true]:hover:bg-transparent"
                                >
                                    {label}
                                </NavigationMenuLink>
                            </NavigationMenuItem>
                        ))}
                    </NavigationMenuList>
                </NavigationMenu>

                <div className="flex items-center gap-2">
                    <ThemeToggle />
                    <div className="hidden items-center gap-2 lg:flex" suppressHydrationWarning>
                        {status === 'signed-in' ? (
                            <>
                                <Button
                                    variant="ghost"
                                    nativeButton={false}
                                    render={<Link href="/projects" />}
                                    className="px-3 text-[15px] font-normal"
                                >
                                    Projects
                                </Button>
                                <UserCreditBadge />
                                <UserMenu />
                            </>
                        ) : null}

                        {status === 'signed-out' ? (
                            <>
                                <Button
                                    variant="ghost"
                                    onClick={() => openSignIn()}
                                    className="h-10 rounded-lg px-4 text-[15px] font-normal text-z-ink hover:bg-z-sunken hover:text-z-ink dark:hover:bg-z-sunken"
                                >
                                    Log in
                                </Button>
                                <Button
                                    onClick={() => openSignIn({ mode: 'sign-up' })}
                                    className="h-10 rounded-lg bg-z-ink px-4 text-[15px] text-z-canvas hover:bg-z-ink/85"
                                >
                                    Start free
                                </Button>
                            </>
                        ) : null}
                    </div>
                    <MobileHeaderMenu />
                </div>
            </nav>
        </header>
    )
}

export default Header

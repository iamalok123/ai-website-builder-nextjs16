"use client";

import { usePathname } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

/**
 * Light/dark switch for the landing page. Both icons are always rendered and CSS shows the right
 * one, so the server markup never depends on the visitor's saved theme.
 */
export function ThemeToggle({ className }: { className?: string }) {
    const pathname = usePathname();
    const { resolvedTheme, setTheme } = useTheme();

    if (pathname !== "/") return null;

    const toggle = () => {
        const next = resolvedTheme === "dark" ? "light" : "dark";
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduced || !document.startViewTransition) {
            setTheme(next);
            return;
        }
        document.startViewTransition(async () => {
            setTheme(next);
            // next-themes swaps the class in an effect; let it land before the new snapshot is taken.
            await new Promise((resolve) => setTimeout(resolve, 40));
        });
    };

    return (
        <button
            type="button"
            onClick={toggle}
            aria-label="Switch between light and dark theme"
            className={cn(
                "group grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-z-muted transition-colors hover:bg-z-sunken hover:text-z-ink",
                className
            )}
        >
            <Sun className="col-start-1 row-start-1 size-4.5 rotate-90 scale-0 transition-transform duration-500 ease-out-expo dark:rotate-0 dark:scale-100" />
            <Moon className="col-start-1 row-start-1 size-4.5 transition-transform duration-500 ease-out-expo dark:-rotate-90 dark:scale-0" />
        </button>
    );
}

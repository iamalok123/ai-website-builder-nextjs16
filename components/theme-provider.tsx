"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider as NextThemesProvider } from "next-themes";

// Suppress React 19 false-positive warning for next-themes' theme flash prevention script in dev only
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
        if (
            typeof args[0] === "string" &&
            args[0].includes("Encountered a script tag while rendering React component")
        ) {
            return;
        }
        originalError.apply(console, args);
    };
}

/** Only the landing page has a light theme. The workspace, projects and auth screens are dark by design. */
export function ThemeProvider({
    children,
    ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
    const pathname = usePathname();
    return (
        <NextThemesProvider {...props} forcedTheme={pathname === "/" ? undefined : "dark"}>
            {children}
        </NextThemesProvider>
    );
}

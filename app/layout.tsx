import type { Metadata, Viewport } from "next";
import { Funnel_Display, Funnel_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider"
import Header from "@/components/Header";
import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PwaRegister } from "@/components/PwaRegister";

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});

const funnelDisplay = Funnel_Display({
  subsets: ["latin"],
  variable: "--font-funnel-display",
});

const funnelSans = Funnel_Sans({
  subsets: ["latin"],
  variable: "--font-funnel-sans",
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#edf3f9" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

/** Clerk's own screens (sign-in, account, checkout) read the same tokens, so they follow the theme. */
const clerkAppearance = {
  variables: {
    colorPrimary: "var(--z-ink)",
    colorPrimaryForeground: "var(--z-canvas)",
    colorBackground: "var(--z-surface)",
    colorForeground: "var(--z-ink)",
    colorMuted: "var(--z-canvas)",
    colorMutedForeground: "var(--z-muted)",
    colorInput: "var(--z-surface)",
    colorInputForeground: "var(--z-ink)",
    colorNeutral: "var(--z-ink)",
    colorDanger: "var(--z-bad)",
    colorSuccess: "var(--z-good)",
    fontFamily: "var(--font-funnel-sans)",
    borderRadius: "0.5rem",
  },
};

export const metadata: Metadata = {
  title: "Zephyre - AI App Builder",
  description: "Generate any app instantly with AI",
  appleWebApp: {
    capable: true,
    title: "Zephyre",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/favicon.svg",
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${jetbrainsMono.variable} ${funnelDisplay.variable} ${funnelSans.variable}`} suppressHydrationWarning>
      <body className="font-sans antialiased" suppressHydrationWarning>
        <ClerkProvider appearance={clerkAppearance}>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            <TooltipProvider delay={350}>
              <Header />
              <main>
                {children}
              </main>
            </TooltipProvider>

            <Toaster />
            <PwaRegister />
          </ThemeProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}

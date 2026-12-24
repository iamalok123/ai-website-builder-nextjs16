export default function MainLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    return <div className="z-page min-h-dvh overflow-x-clip bg-z-canvas text-z-ink">{children}</div>;
}

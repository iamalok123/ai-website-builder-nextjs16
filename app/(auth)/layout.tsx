export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    return (
        <div className="z-page grid min-h-dvh place-items-center bg-z-canvas px-4 pt-24 pb-12 text-z-ink">
            {children}
        </div>
    );
}

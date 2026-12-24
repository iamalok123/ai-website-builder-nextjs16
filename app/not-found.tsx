import Link from "next/link";

export default function NotFound() {
    return (
        <div className="z-page flex min-h-dvh flex-col items-center justify-center bg-z-canvas px-5 text-center text-z-ink">
            <h1 className="z-h2">This page does not exist</h1>
            <p className="mt-4 max-w-md text-lg leading-relaxed text-z-muted">
                The link may be old, or the page may have moved.
            </p>
            <Link
                href="/"
                className="mt-8 inline-flex h-12 items-center rounded-lg bg-z-ink px-5 text-base font-medium text-z-canvas transition-colors hover:bg-z-ink/85"
            >
                Go to the home page
            </Link>
        </div>
    );
}

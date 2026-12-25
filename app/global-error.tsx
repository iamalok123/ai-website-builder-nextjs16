"use client";

/** The last safety net: replaces the whole document when even the page frame fails, so it brings its own style. */
const STYLE = `
:root { color-scheme: light dark; --bg: #edf3f9; --ink: #101418; --muted: #4c5864; }
@media (prefers-color-scheme: dark) { :root { --bg: #000; --ink: #f4f6f8; --muted: #a3adb8; } }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--ink); font-family: system-ui, sans-serif; text-align: center; }
main { padding: 24px; max-width: 28rem; }
h1 { font-size: 1.9rem; font-weight: 500; letter-spacing: -0.02em; margin: 0; }
p { color: var(--muted); font-size: 1.1rem; line-height: 1.6; }
button { margin-top: 12px; height: 48px; padding: 0 20px; border: 0; border-radius: 8px; background: var(--ink); color: var(--bg); font: inherit; font-weight: 500; cursor: pointer; }
`;

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
    return (
        <html lang="en">
            <body>
                <title>Zephyre could not load</title>
                <style>{STYLE}</style>
                <main>
                    <h1>Zephyre could not load</h1>
                    <p>Something went wrong on our side. Your projects and credits are safe. Please try again in a moment.</p>
                    <button type="button" onClick={() => window.location.reload()}>
                        Try again
                    </button>
                    {error?.digest ? <p style={{ fontSize: ".8rem" }}>Reference: {error.digest}</p> : null}
                </main>
            </body>
        </html>
    );
}

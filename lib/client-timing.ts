/**
 * Tiny browser-side run timer. Marks are milliseconds since `start` and are
 * flushed once to /api/telemetry (which forwards them to Inngest when configured).
 */
export interface RunTimer {
    mark: (name: string) => void;
    /** Records `name` only the first time it is called. */
    markOnce: (name: string) => void;
    flush: (context: { workspaceId?: string | null; requestId?: string | null }) => void;
}

const MAX_MARKS = 20;

export function createRunTimer(): RunTimer {
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    const marks: Record<string, number> = {};
    let flushed = false;

    const mark = (name: string) => {
        if (Object.keys(marks).length >= MAX_MARKS && !(name in marks)) return;
        marks[name] = Math.round(now() - startedAt);
    };

    return {
        mark,
        markOnce: (name) => {
            if (!(name in marks)) mark(name);
        },
        flush: (context) => {
            if (flushed || Object.keys(marks).length === 0) return;
            flushed = true;
            sendClientTiming(marks, context);
        },
    };
}

export function sendClientTiming(
    marks: Record<string, number>,
    context: { workspaceId?: string | null; requestId?: string | null }
): void {
    try {
        const body = JSON.stringify({ marks, ...context });
        // keepalive lets the request finish even if the user navigates away
        void fetch("/api/telemetry", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true,
        }).catch(() => {});
    } catch {
        // Telemetry must never affect the user flow
    }
}
